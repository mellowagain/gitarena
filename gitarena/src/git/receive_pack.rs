use crate::contributions::{WalkCommit, record_commit_contributions, walk_new_commits};
use crate::events::Event;
use crate::git::hooks::index_zoekt::schedule_repo_indexing;
use crate::git::hooks::post_update::PostUpdateTask;
use crate::git::hooks::secret_scanning::scan_push;
use crate::git::io::band::Band;
use crate::git::io::reader::read_data_lines;
use crate::git::io::writer::GitWriter;
use crate::git::ref_update;
use crate::git::ref_update::{RefUpdate, RefUpdateType};
use crate::prelude::*;
use crate::queue::GLOBAL_QUEUE;
use crate::repository::Repository;
use crate::utils::oid;
use crate::{die, err};

use std::convert::TryInto;
use std::io::Write;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use crate::config::get_setting;
use crate::database::Pool;
use actix_web::HttpRequest;
use anyhow::{Result, anyhow};
use bstr::BString;
use either::Either;
use fang::{AsyncQueueable, AsyncRunnable};
use git2::Repository as Git2Repository;
use gitarena_issues::author::IDENTITIES_REF_PREFIX;
use gitarena_issues::bug::BUGS_REF_PREFIX;
use gix::actor::Signature;
use gix::date::parse::TimeBuf;
use gix::lock::acquire::Fail;
use gix::objs::{CommitRef, Kind, TagRef};
use gix::odb::Store;
use gix::odb::pack::FindExt;
use gix::protocol::transport::packetline::PacketLineRef;
use gix::protocol::transport::packetline::async_io::StreamingPeekableIter;
use gix::refs::Target;
use gix::refs::transaction::{Change, LogChange, PreviousValue, RefEdit, RefLog};
use memmem::{Searcher, TwoWaySearcher};
use serde_json::{Value, json};
use tokio::task::spawn_blocking;
use tracing::{Span, debug, instrument, warn};
use uuid::Uuid;

const REF_LOCK_FAIL_MODE: Fail = Fail::AfterDurationWithBackoff(Duration::from_secs(5));

#[instrument(err, skip(gitoxide_repo, writer, store))]
pub(crate) async fn process_create_update(ref_update: &RefUpdate, gitoxide_repo: &gix::Repository, store: Arc<Store>, writer: &mut GitWriter) -> Result<()> {
    assert!(ref_update.new.is_some());

    let new_oid = oid::from_hex_str(ref_update.new.as_deref(), gitoxide_repo.object_hash())?;

    // # Gitoxide zone
    // The pack file was written by libgit2 before so we can now just search for the entries
    // and then create a Gitoxide commit and write it to the reflog using a transaction
    {
        let mut buffer = Vec::<u8>::new();

        let (committer, message) = {
            let (data, _) = store
                .to_cache_arc()
                .find(new_oid.as_ref(), &mut buffer)
                .map_err(|_| anyhow!("Failed to find object {new_oid} in ODB after pack write"))?;

            match data.kind {
                Kind::Commit => {
                    let commit = CommitRef::from_bytes(data.data, store.object_hash())?;
                    (commit.committer()?, BString::from(commit.message))
                }
                Kind::Tag => {
                    let tag = TagRef::from_bytes(data.data, store.object_hash())?;
                    let tagger = tag.tagger()?.ok_or_else(|| anyhow!("Pushed tag object has no tagger field"))?;

                    (tagger, BString::from(tag.message))
                }
                _ => die!(BAD_REQUEST, "Unexpected payload data type"),
            }
        };

        let previous_value = if let Some(previous_oid_str) = &ref_update.old {
            let previous_oid = oid::from_hex_str(Some(previous_oid_str.as_str()), gitoxide_repo.object_hash())?;
            let previous_target = Target::Object(previous_oid);

            PreviousValue::ExistingMustMatch(previous_target)
        } else {
            PreviousValue::Any
        };

        let edits = vec![RefEdit {
            change: Change::Update {
                log: LogChange {
                    mode: RefLog::AndReference,
                    force_create_reflog: true,
                    message,
                },
                expected: previous_value,
                new: Target::Object(new_oid),
            },
            name: ref_update.target_ref.as_str().try_into()?,
            deref: true,
        }];

        gitoxide_repo
            .refs
            .transaction()
            .prepare(edits, REF_LOCK_FAIL_MODE, REF_LOCK_FAIL_MODE)
            .map_err(|err| anyhow!("Failed to commit transaction: {err}"))?
            .commit(committer)?;
    }

    if ref_update.report_status || ref_update.report_status_v2 {
        write_report_line(ref_update.side_band_64k, writer, format!("ok {}", ref_update.target_ref)).await?;
    }

    Ok(())
}

#[instrument(err, skip(gitoxide_repo, writer))]
pub(crate) async fn process_delete(ref_update: &RefUpdate, gitoxide_repo: &gix::Repository, writer: &mut GitWriter) -> Result<()> {
    assert!(ref_update.old.is_some());
    assert!(ref_update.new.is_none());

    let object_id = oid::from_hex_str(ref_update.old.as_deref(), gitoxide_repo.object_hash()).map_err(|_| err!(NOT_FOUND, "Ref does not exist"))?;

    let edits = vec![RefEdit {
        change: Change::Delete {
            expected: PreviousValue::MustExistAndMatch(Target::Object(object_id)),
            log: RefLog::AndReference,
        },
        name: ref_update.target_ref.as_str().try_into()?,
        deref: true,
    }];

    gitoxide_repo
        .refs
        .transaction()
        .prepare(edits, REF_LOCK_FAIL_MODE, REF_LOCK_FAIL_MODE)
        .map_err(|err| err!(INTERNAL_SERVER_ERROR, "Failed to commit transaction: {}", err))?
        .commit(Signature::gitarena_default().to_ref(&mut TimeBuf::default()))?;

    if ref_update.report_status || ref_update.report_status_v2 {
        write_report_line(ref_update.side_band_64k, writer, format!("ok {}", ref_update.target_ref)).await?;
    }

    Ok(())
}

#[instrument(err, skip(db_pool, data, request))]
pub(crate) async fn execute_receive_pack(
    db_pool: &Pool,
    repo: &Repository,
    data: &[u8],
    actor_id: Uuid,
    request: Either<&HttpRequest, (Option<SocketAddr>, &str)>,
) -> Result<GitWriter> {
    let mut readable_iter = StreamingPeekableIter::new(data, &[PacketLineRef::Flush], false);
    readable_iter.fail_on_err_lines(true);

    let git_body = read_data_lines(&mut readable_iter).await?;
    let mut updates = Vec::<RefUpdate>::new();

    for line in git_body {
        updates.push(ref_update::parse_line(line).await?);
    }

    if updates.is_empty() {
        warn!("Receive-pack ref update list provided by client is empty");
        return Ok(GitWriter::new());
    }

    ref_update::propagate_capabilities(&mut updates);

    if updates[0].push_options.is_some() {
        readable_iter.reset();

        let push_options: Vec<String> = read_data_lines(&mut readable_iter)
            .await?
            .into_iter()
            .map(String::from_utf8)
            .collect::<Result<_, _>>()?;

        for update in &mut updates {
            update.push_options = Some(push_options.clone());
        }
    }

    let report_status = updates[0].report_status || updates[0].report_status_v2;
    let side_band = updates[0].side_band_64k;

    for update in &updates {
        if update.target_ref.starts_with(BUGS_REF_PREFIX) || update.target_ref.starts_with(IDENTITIES_REF_PREFIX) {
            die!(
                FORBIDDEN,
                "Issues and identities are managed through the GitArena web interface and cannot be pushed directly"
            );
        }
    }

    let repo_dir = {
        let mut tx = db_pool.begin().await?;

        let repo_dir = repo.get_fs_path(&mut tx).await?;
        tx.commit().await?;

        repo_dir
    };

    let gitoxide_repo = gix::open(&repo_dir)?;
    let store = gitoxide_repo.objects.store().clone();

    let mut output_writer = GitWriter::new();
    let searcher = TwoWaySearcher::new(b"PACK");

    if let Some(pos) = searcher.search_in(data) {
        {
            let git2_repo = Git2Repository::open(&repo_dir)?;
            let odb = git2_repo.odb()?;
            let mut pack_writer = odb.packwriter()?;
            pack_writer.write_all(&data[pos..])?;
            pack_writer.commit()?;
        }

        if report_status {
            write_report_line(side_band, &mut output_writer, "unpack ok").await?;
        }

        let tips = updates
            .iter()
            .filter(|update| update.new.is_some())
            .map(|update| oid::from_hex_str(update.new.as_deref(), gitoxide_repo.object_hash()))
            .collect::<Result<Vec<_>>>()?;

        let should_scan: bool = {
            let mut tx = db_pool.begin().await?;

            let should_scan = get_setting("secret_scanning.enabled", &mut tx).await?;

            tx.commit().await?;
            should_scan
        };

        if should_scan {
            let span = Span::current();
            let scan_repo = gitoxide_repo.clone();

            let (should_block, writer) = spawn_blocking(move || -> Result<(bool, GitWriter)> {
                let _guard = span.entered();

                let should_block = scan_push(&scan_repo, &tips, side_band, &mut output_writer)?;
                Ok((should_block, output_writer))
            })
            .await??;

            output_writer = writer;

            if should_block {
                debug!("rejecting push because secrets were detected");

                if report_status {
                    for update in &updates {
                        output_writer.write_no_good(side_band, &update.target_ref, "push contains secrets").await?;
                    }

                    if side_band {
                        output_writer.flush_sideband(Band::Data).await?;
                    } else {
                        output_writer.flush().await?;
                    }
                }

                if side_band {
                    output_writer.flush().await?;
                }

                return Ok(output_writer);
            }
        }

        for update in &updates {
            match RefUpdateType::determinate(&update.old, &update.new)? {
                RefUpdateType::Create | RefUpdateType::Update => process_create_update(update, &gitoxide_repo, store.clone(), &mut output_writer).await?,
                RefUpdateType::Delete => process_delete(update, &gitoxide_repo, &mut output_writer).await?,
            }
        }
    } else {
        if !ref_update::is_only_deletions(updates.as_slice())? {
            die!(BAD_REQUEST, "No PACK payload was sent");
        }

        if report_status {
            write_report_line(side_band, &mut output_writer, "unpack ok").await?;
        }

        for update in &updates {
            process_delete(update, &gitoxide_repo, &mut output_writer).await?;
        }
    }

    if report_status {
        if side_band {
            output_writer.flush_sideband(Band::Data).await?;
        } else {
            output_writer.flush().await?;
        }
    }

    if side_band {
        output_writer.flush().await?;
    }

    let head_name = gitoxide_repo.head_name()?;
    let head_updated = head_name.is_some_and(|name| updates.iter().any(|update| name.as_bstr() == update.target_ref.as_str()));

    let mut tx = db_pool.begin().await?;
    let mut pushed_commits = Vec::<WalkCommit>::new();

    for update in &updates {
        let events: Vec<(&'static str, Value)> = match RefUpdateType::determinate(&update.old, &update.new)? {
            RefUpdateType::Create if update.target_ref.starts_with("refs/heads/") => {
                let after = update.new.as_deref().unwrap_or_default();
                let (_, commits) = classify_push(&store, None, after)?;
                let count = commits.len();

                pushed_commits.extend(commits);

                vec![
                    ("git.branch_created", json!({ "ref": update.target_ref })),
                    (
                        "git.push",
                        json!({ "ref": update.target_ref, "before": null, "after": after, "commits": count }),
                    ),
                ]
            }
            RefUpdateType::Create if update.target_ref.starts_with("refs/tags/") => {
                let sha = update.new.as_deref().unwrap_or_default();
                vec![("git.tag_created", json!({ "ref": update.target_ref, "sha": sha }))]
            }
            RefUpdateType::Delete if update.target_ref.starts_with("refs/heads/") => {
                let was = update.old.as_deref().unwrap_or_default();
                vec![("git.branch_deleted", json!({ "ref": update.target_ref, "was": was }))]
            }
            RefUpdateType::Delete if update.target_ref.starts_with("refs/tags/") => vec![("git.tag_deleted", json!({ "ref": update.target_ref }))],
            RefUpdateType::Update if update.target_ref.starts_with("refs/heads/") => {
                let before = update.old.as_deref().unwrap_or_default();
                let after = update.new.as_deref().unwrap_or_default();

                let (force, commits) = classify_push(&store, Some(before), after)?;
                let count = commits.len();

                pushed_commits.extend(commits);

                if force {
                    vec![("git.force_push", json!({ "ref": update.target_ref, "before": before, "after": after }))]
                } else {
                    vec![(
                        "git.push",
                        json!({ "ref": update.target_ref, "before": before, "after": after, "commits": count }),
                    )]
                }
            }
            _ => vec![],
        };

        for (event_type, mut payload) in events {
            let event = match request {
                Either::Left(request) => {
                    payload["transport"] = Value::String("http".to_string());
                    Event::new(event_type, actor_id, request, repo.into(), Some(payload))
                }
                Either::Right((ip, user_agent)) => {
                    payload["transport"] = Value::String("ssh".to_string());
                    Event::new_with_explicit_ip_and_ua(event_type, actor_id, ip, user_agent.to_string(), repo.into(), Some(payload))
                }
            };

            event.save(&mut tx).await?;
        }
    }

    record_commit_contributions(pushed_commits, repo.id, &mut tx).await?;

    if let Err(err) = schedule_repo_indexing(repo.clone(), &mut tx).await {
        warn!(repo.id = %repo.id, ?err, "Failed to schedule zoekt repo indexing");
    }

    tx.commit().await?;

    let task = PostUpdateTask {
        repo_id: repo.id,
        head_updated,
    };

    let queue = GLOBAL_QUEUE
        .get()
        .ok_or_else(|| anyhow!("post update task should only be scheduled after queue has been initialized"))?;

    if let Err(err) = queue.insert_task(&task as &dyn AsyncRunnable).await {
        warn!(repo.id = %repo.id, ?err, "Failed to schedule post update task");
    }

    Ok(output_writer)
}

async fn write_report_line<S: AsRef<str>>(side_band: bool, writer: &mut GitWriter, text: S) -> Result<()> {
    if side_band {
        writer.write_text_sideband_pktline(Band::Data, text).await?;
    } else {
        writer.write_text(text).await?;
    }

    Ok(())
}

/// returns whether the commit was a force push and the new commits
#[instrument(err, skip(store))]
fn classify_push(store: &Arc<Store>, old_hex: Option<&str>, new_hex: &str) -> Result<(bool, Vec<WalkCommit>)> {
    let old_oid = old_hex.map(|h| oid::from_hex_str(Some(h), store.object_hash())).transpose()?;
    let new_oid = oid::from_hex_str(Some(new_hex), store.object_hash())?;

    let (found_base, commits) = walk_new_commits(store, old_oid, new_oid);

    Ok((!found_base && old_oid.is_some(), commits))
}
