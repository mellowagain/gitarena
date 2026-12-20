use crate::git::io::writer::GitWriter;

use crate::repository::Repository;
use actix_web::web::Bytes;
use anyhow::Result;
use tracing::instrument;

// https://git-scm.com/docs/protocol-v2#_capabilities
#[instrument(err, skip(repo))]
pub(crate) async fn capabilities(service_header: Option<&str>, repo: &Repository) -> Result<Bytes> {
    let mut writer = GitWriter::new();

    if let Some(service) = service_header {
        writer.write_text(format!("# service={service}")).await?;
        writer.flush().await?;
    }

    writer.write_text("version 2").await?;

    writer.write_text(concat!("agent=git/gitarena-", env!("CARGO_PKG_VERSION"))).await?;
    writer.write_text("ls-refs=unborn").await?;
    writer.write_text("fetch").await?;
    writer.write_text("server-option").await?;
    writer.write_text(format!("object-format={}", repo.format)).await?;

    writer.flush().await?;

    writer.serialize().await
}
