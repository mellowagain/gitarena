use crate::database::Database;
use crate::user::User;
use anyhow::Result;
use anyhow::{Error, bail};
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use chrono::{DateTime, Utc};
use derive_more::Display;
use russh::keys::Algorithm;
use russh::keys::ssh_key::Fingerprint;
use russh::keys::{EcdsaCurve, HashAlg};
use serde::Deserialize;
use serde::{Serialize, Serializer};
use sqlx::Type;
use sqlx::{FromRow, Transaction};
use tracing::instrument;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(FromRow, Display, derive_more::Debug, Serialize, Clone, ToSchema)]
#[serde(rename_all = "camelCase")]
#[display("{title}")]
pub(crate) struct SshKey {
    pub(crate) id: Uuid,
    pub(crate) owner: Uuid,
    pub(crate) title: String,
    pub(crate) fingerprint: String,
    pub(crate) algorithm: KeyType,
    #[serde(rename = "pubkey", serialize_with = "serialize_key_as_base64")]
    #[schema(value_type = String)]
    #[debug(skip)]
    key: Vec<u8>,
    pub(crate) expires_at: Option<DateTime<Utc>>,
}

impl SshKey {
    #[instrument(skip(tx))]
    pub(crate) async fn all_from_user(user: &User, tx: &mut Transaction<'_, Database>) -> Option<Vec<SshKey>> {
        sqlx::query_as::<_, SshKey>("select * from ssh_keys where owner = $1")
            .bind(user.id)
            .fetch_all(&mut **tx)
            .await
            .ok()
    }

    #[instrument(skip(tx))]
    pub(crate) async fn find(algorithm: &Algorithm, fingerprint: &Fingerprint, tx: &mut Transaction<'_, Database>) -> Result<Option<SshKey>> {
        let algorithm = KeyType::try_from(algorithm)?;

        let fingerprint_str = fingerprint.to_string();
        let fingerprint = fingerprint_str.strip_prefix("SHA256:").unwrap_or(&fingerprint_str);

        Ok(sqlx::query_as::<_, SshKey>("select * from ssh_keys where algorithm = $1 and fingerprint = $2")
            .bind(algorithm)
            .bind(fingerprint)
            .fetch_optional(&mut **tx)
            .await?)
    }

    pub(crate) fn as_string(&self) -> String {
        format!("{} {}", &self.algorithm, BASE64_STANDARD.encode(&self.key))
    }
}

fn serialize_key_as_base64<S: Serializer>(key: &Vec<u8>, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.serialize_str(&BASE64_STANDARD.encode(key))
}

#[derive(Type, Debug, Display, Deserialize, Serialize, Copy, Clone, ToSchema)]
#[sqlx(type_name = "ssh_key_type", rename_all = "kebab-case")]
#[serde(rename_all = "kebab-case")]
#[display(rename_all = "kebab-case")]
pub enum KeyType {
    SshRsa,
    #[display("ecdsa-sha2-nistp256")]
    EcdsaSha2Nistp256,
    #[display("ecdsa-sha2-nistp384")]
    EcdsaSha2Nistp384,
    #[display("ecdsa-sha2-nistp521")]
    EcdsaSha2Nistp521,
    #[display("ssh-ed25519")]
    SshEd25519,
    #[sqlx(rename = "sk-ssh-ed25519@openssh.com")]
    #[serde(rename = "sk-ssh-ed25519@openssh.com")]
    #[display("sk-ssh-ed25519@openssh.com")]
    SkSshEd25519,
    #[sqlx(rename = "sk-ecdsa-sha2-nistp256@openssh.com")]
    #[serde(rename = "sk-ecdsa-sha2-nistp256@openssh.com")]
    #[display("sk-ecdsa-sha2-nistp256@openssh.com")]
    SkEcdsaSha2Nistp256,
    #[sqlx(rename = "rsa-sha2-256")]
    #[display("rsa-sha2-256")]
    RsaSha2_256,
    #[sqlx(rename = "rsa-sha2-512")]
    #[display("rsa-sha2-512")]
    RsaSha2_512,
    #[sqlx(rename = "ssh-mldsa44-ed25519")]
    #[serde(rename = "ssh-mldsa44-ed25519")]
    #[display("ssh-mldsa44-ed25519")]
    SshMldsa44Ed25519,
    #[sqlx(rename = "ssh-mldsa87-p384")]
    #[serde(rename = "ssh-mldsa87-p384")]
    #[display("ssh-mldsa87-p384")]
    SshMldsa87P384,
}

impl TryFrom<&str> for KeyType {
    type Error = Error;

    fn try_from(value: &str) -> Result<Self, Self::Error> {
        Ok(match value {
            "ssh-rsa" => KeyType::SshRsa,
            "ecdsa-sha2-nistp256" => KeyType::EcdsaSha2Nistp256,
            "ecdsa-sha2-nistp384" => KeyType::EcdsaSha2Nistp384,
            "ecdsa-sha2-nistp521" => KeyType::EcdsaSha2Nistp521,
            "ssh-ed25519" => KeyType::SshEd25519,
            "sk-ssh-ed25519@openssh.com" => KeyType::SkSshEd25519,
            "sk-ecdsa-sha2-nistp256@openssh.com" => KeyType::SkEcdsaSha2Nistp256,
            "rsa-sha2-256" => KeyType::RsaSha2_256,
            "rsa-sha2-512" => KeyType::RsaSha2_512,
            "ssh-mldsa44-ed25519" => KeyType::SshMldsa44Ed25519,
            "ssh-mldsa87-p384" => KeyType::SshMldsa87P384,
            _ => bail!("Unknown algorithm: {value}"),
        })
    }
}

impl TryFrom<&Algorithm> for KeyType {
    type Error = Error;

    fn try_from(value: &Algorithm) -> Result<Self, Self::Error> {
        Ok(match value {
            Algorithm::Dsa => bail!("DSA keys are unsupported"),
            Algorithm::Ecdsa { curve } => match curve {
                EcdsaCurve::NistP256 => KeyType::EcdsaSha2Nistp256,
                EcdsaCurve::NistP384 => KeyType::EcdsaSha2Nistp384,
                EcdsaCurve::NistP521 => KeyType::EcdsaSha2Nistp521,
            },
            Algorithm::Rsa { hash: Some(HashAlg::Sha256) } => KeyType::RsaSha2_256,
            Algorithm::Rsa { hash: Some(HashAlg::Sha512) } => KeyType::RsaSha2_512,
            Algorithm::Rsa { hash: None } | Algorithm::Rsa { .. } => KeyType::SshRsa,
            Algorithm::SkEcdsaSha2NistP256 => KeyType::SkEcdsaSha2Nistp256,
            Algorithm::Ed25519 => KeyType::SshEd25519,
            Algorithm::SkEd25519 => KeyType::SkSshEd25519,
            Algorithm::MlDsa44Ed25519 => KeyType::SshMldsa44Ed25519,
            Algorithm::MlDsa87P384 => KeyType::SshMldsa87P384,
            Algorithm::Other(name) => bail!("Unknown algorithm: {}", name.as_str()),
            name => unimplemented!("russh supports {name} but gitarena doesn't?!"),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;
    use russh::keys::PrivateKey;
    use russh::keys::ssh_encoding::Encode;
    use uuid::Uuid;

    const KEY_TYPES: [&str; 9] = [
        "ssh-rsa",
        "ecdsa-sha2-nistp256",
        "ecdsa-sha2-nistp384",
        "ecdsa-sha2-nistp521",
        "ssh-ed25519",
        "sk-ssh-ed25519@openssh.com",
        "sk-ecdsa-sha2-nistp256@openssh.com",
        "rsa-sha2-256",
        "rsa-sha2-512",
    ];

    #[test]
    fn key_type_round_trips_through_display() -> Result<()> {
        for name in KEY_TYPES {
            assert_eq!(KeyType::try_from(name)?.to_string(), name);
        }

        Ok(())
    }

    #[test]
    fn key_type_rejects_unknown_names() {
        assert!(KeyType::try_from("ssh-dss").is_err());
        assert!(KeyType::try_from("").is_err());
        assert!(KeyType::try_from("SSH-ED25519").is_err());
    }

    #[test]
    fn key_type_from_algorithm() -> Result<()> {
        assert_eq!(KeyType::try_from(&Algorithm::Ed25519)?.to_string(), "ssh-ed25519");
        assert_eq!(KeyType::try_from(&Algorithm::SkEd25519)?.to_string(), "sk-ssh-ed25519@openssh.com");
        assert_eq!(KeyType::try_from(&Algorithm::Rsa { hash: None })?.to_string(), "ssh-rsa");
        assert_eq!(KeyType::try_from(&Algorithm::Rsa { hash: Some(HashAlg::Sha512) })?.to_string(), "rsa-sha2-512");
        assert_eq!(
            KeyType::try_from(&Algorithm::Ecdsa { curve: EcdsaCurve::NistP384 })?.to_string(),
            "ecdsa-sha2-nistp384"
        );
        assert!(KeyType::try_from(&Algorithm::Dsa).is_err());
        Ok(())
    }

    #[test]
    fn as_string_matches_openssh_public_key_format() -> Result<()> {
        let private_key = PrivateKey::random(&mut rand::rng(), Algorithm::Ed25519)?;
        let public_key = private_key.public_key();

        let mut encoded = Vec::new();
        public_key.key_data().encode(&mut encoded)?;

        let key = SshKey {
            id: Uuid::now_v7(),
            owner: Uuid::now_v7(),
            title: "laptop".to_owned(),
            fingerprint: String::new(),
            algorithm: KeyType::try_from(&public_key.algorithm())?,
            key: encoded,
            expires_at: None,
        };

        assert_eq!(key.as_string(), public_key.to_openssh()?);
        Ok(())
    }
}
