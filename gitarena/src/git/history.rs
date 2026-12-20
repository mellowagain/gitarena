use anyhow::Result;
use async_recursion::async_recursion;
use git2::{DiffOptions, Oid, Repository as Git2Repository, Sort};
use std::collections::{HashMap, HashSet};
use tracing::instrument;

#[instrument(err, skip(repo))]
pub(crate) async fn last_commit_for_blob(repo: &Git2Repository, reference_name: &str, file_name: &str) -> Result<Option<Oid>> {
    let commits = commits_for_blob(repo, reference_name, file_name, Some(1)).await?;

    Ok(commits.first().copied())
}

#[instrument(err, skip(repo, paths))]
pub(crate) async fn batch_last_commits(repo: &Git2Repository, reference: &str, paths: HashSet<String>) -> Result<HashMap<String, Oid>> {
    let mut pending = paths;
    let mut results = HashMap::<String, Oid>::with_capacity(pending.len());

    let mut rev_walk = repo.revwalk()?;
    rev_walk.set_sorting(Sort::TIME)?;
    rev_walk.push_ref(reference)?;

    let mut diff_options = DiffOptions::new();
    diff_options.enable_fast_untracked_dirs(true);
    diff_options.skip_binary_check(true);

    for result in rev_walk {
        if pending.is_empty() {
            break;
        }

        let commit_oid = result?;
        let commit = repo.find_commit(commit_oid)?;
        let tree = commit.tree()?;

        let previous_tree = if commit.parent_count() > 0 {
            let previous_commit = commit.parent(0)?;
            Some(previous_commit.tree()?)
        } else {
            None
        };

        let diff = repo.diff_tree_to_tree(previous_tree.as_ref(), Some(&tree), Some(&mut diff_options))?;

        for delta in diff.deltas() {
            let Some(path) = delta.new_file().path() else { continue };

            let mut path_str = path.to_string_lossy().into_owned();

            loop {
                if pending.remove(&path_str) {
                    results.insert(path_str.clone(), commit_oid);
                }

                match path_str.rfind('/') {
                    Some(pos) => path_str = path_str[..pos].to_owned(),
                    None => break,
                }
            }
        }
    }

    Ok(results)
}

#[instrument(err, skip(repo))]
#[async_recursion(?Send)]
pub(crate) async fn last_commit_for_ref(repo: &Git2Repository, reference_name: &str) -> Result<Option<Oid>> {
    let reference = repo.find_reference(reference_name)?;

    if let Some(target) = reference.symbolic_target()? {
        return last_commit_for_ref(repo, target).await;
    }

    Ok(reference.target())
}

#[instrument(err, skip(repo))]
pub(crate) async fn commits_for_blob(repo: &Git2Repository, reference: &str, file_name: &str, max_results: Option<usize>) -> Result<Vec<Oid>> {
    let mut results = Vec::<Oid>::new();

    if let Some(max) = max_results {
        results.reserve(max);
    }

    let mut rev_walk = repo.revwalk()?;
    rev_walk.set_sorting(Sort::TIME)?;
    rev_walk.push_ref(reference)?;

    'outer: for result in rev_walk {
        let commit_oid = result?;
        let commit = repo.find_commit(commit_oid)?;
        let tree = commit.tree()?;

        let previous_tree = if commit.parent_count() > 0 {
            let previous_commit = commit.parent(0)?;
            let previous_tree = previous_commit.tree()?;

            Some(previous_tree)
        } else {
            None
        };

        let mut diff_options = DiffOptions::new();
        diff_options.enable_fast_untracked_dirs(true);
        diff_options.skip_binary_check(true);
        diff_options.pathspec(file_name);

        let diff = repo.diff_tree_to_tree(previous_tree.as_ref(), Some(&tree), Some(&mut diff_options))?;

        for _ in diff.deltas() {
            results.push(commit_oid);

            if let Some(max) = max_results
                && results.len() >= max
            {
                break 'outer;
            }
        }
    }

    Ok(results)
}

/// `reference` can be either a full ref name or a OID string (ascii-hex-numeric, 40 digits)
/// Returns a page of commits that touched `path`, starting at `offset`, returning at most `limit` entries
#[instrument(err, skip(repo))]
pub(crate) async fn paged_commits_for_path(repo: &Git2Repository, reference: &str, path: &str, offset: usize, limit: usize) -> Result<Vec<Oid>> {
    let mut results = Vec::<Oid>::with_capacity(limit);
    let mut skipped = 0usize;

    let mut rev_walk = repo.revwalk()?;
    rev_walk.set_sorting(Sort::TIME)?;

    match Oid::from_str_ext(reference, repo.object_format()) {
        Ok(oid) => rev_walk.push(oid)?,
        Err(_) => rev_walk.push_ref(reference)?,
    }

    let mut diff_options = DiffOptions::new();
    diff_options.enable_fast_untracked_dirs(true);
    diff_options.skip_binary_check(true);
    diff_options.pathspec(path);

    for result in rev_walk {
        let commit_oid = result?;
        let commit = repo.find_commit(commit_oid)?;
        let tree = commit.tree()?;

        let previous_tree = if commit.parent_count() > 0 {
            let previous_commit = commit.parent(0)?;
            Some(previous_commit.tree()?)
        } else {
            None
        };

        let diff = repo.diff_tree_to_tree(previous_tree.as_ref(), Some(&tree), Some(&mut diff_options))?;

        if diff.deltas().next().is_some() {
            if skipped < offset {
                skipped += 1;
                continue;
            }

            results.push(commit_oid);

            if results.len() >= limit {
                return Ok(results);
            }
        }
    }

    Ok(results)
}

/// `reference` can be either a full ref name or a OID string (ascii-hex-numeric, 40 digits)
/// Returns a page of commits starting at `offset`, returning at most `limit` entries
#[instrument(err, skip(repo))]
pub(crate) async fn paged_commits(repo: &Git2Repository, reference: &str, offset: usize, limit: usize, reverse: bool) -> Result<Vec<Oid>> {
    let mut results = Vec::<Oid>::with_capacity(limit);

    let mut rev_walk = repo.revwalk()?;

    let sort = if reverse { Sort::TIME | Sort::REVERSE } else { Sort::TIME };
    rev_walk.set_sorting(sort)?;

    match Oid::from_str_ext(reference, repo.object_format()) {
        Ok(oid) => rev_walk.push(oid)?,
        Err(_) => rev_walk.push_ref(reference)?,
    }

    for result in rev_walk.skip(offset).take(limit) {
        results.push(result?);
    }

    Ok(results)
}

/// `reference` can be either a full ref name or a OID string (ascii-hex-numeric, 40 digits)
/// Returns at most `limit` commits or all commits if `limit == 0`
#[instrument(err, skip(repo))]
pub(crate) async fn all_commits(repo: &Git2Repository, reference: &str, limit: usize) -> Result<Vec<Oid>> {
    let mut results = Vec::<Oid>::with_capacity(limit);

    let mut rev_walk = repo.revwalk()?;
    rev_walk.set_sorting(Sort::TIME)?;

    match Oid::from_str_ext(reference, repo.object_format()) {
        Ok(oid) => rev_walk.push(oid)?,
        Err(_) => rev_walk.push_ref(reference)?,
    }

    for result in rev_walk {
        let commit_oid = result?;

        results.push(commit_oid);

        if limit > 0 && results.len() >= limit {
            break;
        }
    }

    Ok(results)
}

#[instrument(err, skip(repo))]
pub(crate) async fn all_branches(repo: &Git2Repository) -> Result<Vec<String>> {
    let mut results = Vec::<String>::new();

    for reference in repo.references()? {
        let reference = reference?;
        let name = reference.name()?;

        results.push(name.replacen("refs/heads/", "", 1));
    }

    Ok(results)
}

#[instrument(err, skip(repo))]
pub(crate) async fn all_tags(repo: &Git2Repository, prefix: Option<&str>) -> Result<Vec<String>> {
    let tags = repo.tag_names(prefix)?;

    Ok(tags.iter().filter_map(|r| r.ok().flatten().map(ToOwned::to_owned)).collect())
}
