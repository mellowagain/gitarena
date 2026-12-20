use anyhow::{Result, bail};
use derive_more::Display;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use sqlx::Type;
use std::process::Command;
use std::str::FromStr;
use tracing::{error, info, info_span};
use utoipa::ToSchema;

pub(crate) mod basic_auth;
pub(crate) mod capabilities;
pub(crate) mod fetch;
pub(crate) mod history;
pub(crate) mod hooks;
pub(crate) mod io;
pub(crate) mod ls_refs;
pub(crate) mod receive_pack;
pub(crate) mod ref_update;
pub(crate) mod upload_pack;
pub(crate) mod utils;
pub(crate) mod write;

pub(crate) static GIT_CLI_AVAILABLE: Lazy<bool> = Lazy::new(|| {
    let span = info_span!("git_cli");
    let _guard = span.enter();

    match Command::new("git").arg("--version").output().map(|output| String::from_utf8(output.stdout)) {
        Ok(Ok(stdout)) => {
            info!("found {stdout}");
            true
        }
        Ok(Err(err)) => {
            error!(?err, "failed to parse git output");
            false
        }
        Err(err) => {
            error!(?err, "failed to execute git");
            false
        }
    }
});

#[derive(Debug, Copy, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum GitProtocol {
    V0,
    V1,
    V2,
}

impl GitProtocol {
    pub(crate) fn from_parameters(parameters: &str) -> GitProtocol {
        parameters
            .split(':')
            .filter_map(|parameter| parameter.strip_prefix("version="))
            .filter_map(|version| version.parse().ok())
            .max()
            .unwrap_or(GitProtocol::V0)
    }
}

impl FromStr for GitProtocol {
    type Err = anyhow::Error;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Ok(match s {
            "1" => GitProtocol::V1,
            "2" => GitProtocol::V2,
            _ => bail!("unknown git protocol version {s} received"),
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type, ToSchema, Display)]
#[sqlx(type_name = "object_format", rename_all = "lowercase")]
#[serde(rename_all = "lowercase")]
#[display(rename_all = "lowercase")]
pub(crate) enum ObjectFormat {
    Sha1,
    Sha256,
}

impl ObjectFormat {
    pub(crate) fn null_ref(self) -> &'static str {
        match self {
            ObjectFormat::Sha1 => "0000000000000000000000000000000000000000",
            ObjectFormat::Sha256 => "0000000000000000000000000000000000000000000000000000000000000000",
        }
    }
}

impl From<git2::ObjectFormat> for ObjectFormat {
    fn from(value: git2::ObjectFormat) -> Self {
        match value {
            git2::ObjectFormat::Sha1 => ObjectFormat::Sha1,
            git2::ObjectFormat::Sha256 => ObjectFormat::Sha256,
        }
    }
}
