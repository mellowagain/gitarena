use crate::database::Pool;
use crate::git::basic_auth;
use crate::git::receive_pack::execute_receive_pack;
use crate::metrics::git::{OPERATION_COUNT, OPERATION_DURATION};
use crate::prelude::*;
use crate::privileges::privilege;
use crate::repository::Repository;
use crate::routes::repository::GitRequest;
use crate::routes::repository::git::info_refs::resolve_namespace;
use crate::{die, err};

use std::time::Instant;

use crate::config::get_setting;
use actix_web::http::header::CONTENT_TYPE;
use actix_web::{HttpRequest, HttpResponse, Responder, web};
use anyhow::{Context, Result};
use either::Either;
use gitarena_macros::route;
use opentelemetry::KeyValue;

#[route("/{namespace}/{repository}.git/git-receive-pack", method = "POST", err = "git")]
pub(crate) async fn git_receive_pack(uri: web::Path<GitRequest>, body: web::Payload, request: HttpRequest, db_pool: web::Data<Pool>) -> Result<impl Responder> {
    let start = Instant::now();
    let content_type = request.get_header("content-type").unwrap_or_default();
    let accept_header = request.get_header("accept").unwrap_or_default();

    if content_type != "application/x-git-receive-pack-request" || accept_header != "application/x-git-receive-pack-result" {
        die!(BAD_REQUEST);
    }

    let mut tx = db_pool.begin().await?;

    let owner_id = resolve_namespace(&uri.namespace, &mut tx).await?;

    let Some(repo) = Repository::open(owner_id, &uri.repository, &mut tx).await else {
        die!(NOT_FOUND)
    };

    let user = match basic_auth::login_flow(&request, &mut tx, "application/x-git-receive-pack-result").await? {
        Either::Left(user) => user,
        Either::Right(response) => return Ok(response),
    };

    // If the user doesn't have access return 404 Not found to not leak existence of internal/private repositories
    if !privilege::check_access(&repo, Some(&user), &mut tx).await? {
        die!(NOT_FOUND)
    }

    if !privilege::check_push(&repo, Some(&user), &mut tx).await? {
        die!(UNAUTHORIZED, "No permission to push into this repo");
    }

    if repo.archived_at.is_some() {
        die!(UNAUTHORIZED, "Repository is archived and thus read-only");
    }

    let max_push_size_mb: i32 = get_setting("git.max_push_size_mb", &mut tx).await?;
    let max_push_size_mb = usize::try_from(max_push_size_mb).context("git max push size needs to be positive")?;

    tx.commit().await?;

    let data = body
        .to_bytes_limited(max_push_size_mb.saturating_mul(1_000_000))
        .await
        .map_err(|_| err!(PAYLOAD_TOO_LARGE, "operation exceeded maximum size of {max_push_size_mb} MB"))?
        .map_err(|_| err!(INTERNAL_SERVER_ERROR, "failed to read request body"))?;

    let output_writer = execute_receive_pack(&db_pool, &repo, &data, user.id, Either::Left(&request)).await?;
    let output = output_writer.serialize().await?;

    if output.is_empty() {
        return Ok(HttpResponse::NoContent().append_header((CONTENT_TYPE, accept_header)).finish());
    }

    let elapsed = start.elapsed().as_secs_f64();

    OPERATION_COUNT.add(
        1,
        &[
            KeyValue::new("operation", "push"),
            KeyValue::new("transport", "http"),
            KeyValue::new("status", "ok"),
        ],
    );

    OPERATION_DURATION.record(elapsed, &[KeyValue::new("operation", "push"), KeyValue::new("transport", "http")]);

    Ok(HttpResponse::Ok().append_header((CONTENT_TYPE, accept_header)).body(output))
}
