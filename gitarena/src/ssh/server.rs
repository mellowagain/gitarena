use crate::config::get_setting;
use crate::database::Pool;
use crate::git::GitProtocol;
use crate::git::capabilities::capabilities;
use crate::git::ls_refs::{ls_refs_all, ls_refs_all_upload_pack};
use crate::git::receive_pack::execute_receive_pack;
use crate::git::ref_update;
use crate::git::ref_update::RefUpdate;
use crate::git::upload_pack::{UploadPackV1, execute_upload_pack_v2};
use crate::issue::hidden_bug_refs;
use crate::metrics::git::{OPERATION_COUNT, OPERATION_DURATION};
use crate::privileges::privilege;
use crate::repository::{Repository, extract_repo_from_request};
use crate::ssh::key::SshKey;
use crate::user::User;
use anyhow::{Context, Result};
use either::Either;
use gix::protocol::transport::packetline::PacketLineRef;
use gix::protocol::transport::packetline::decode::{Stream, streaming};
use opentelemetry::KeyValue;
use russh::keys::HashAlg;
use russh::server::{Auth, ChannelOpenHandle, Handler, Msg, PublicKeyOffer, Server, Session, VerifiedPublicKey};
use russh::{Channel, ChannelId};
use std::io;
use std::mem;
use std::net::SocketAddr;
use std::time::Instant;
use tokio::runtime::Handle;
use tokio::task::spawn_blocking;
use tracing::{debug, error, instrument, warn};
use uuid::Uuid;

#[derive(Clone, Debug)]
pub(crate) struct SshServer {
    pub(crate) db_pool: Pool,
}

impl Server for SshServer {
    type Handler = SshHandler;

    fn new_client(&mut self, peer_addr: Option<SocketAddr>) -> Self::Handler {
        SshHandler::new(self.db_pool.clone(), peer_addr)
    }

    fn handle_session_error(&mut self, err: <Self::Handler as Handler>::Error) {
        match err.downcast_ref::<russh::Error>() {
            Some(russh::Error::Disconnect) => debug!(?err, "SSH client disconnected from user side"),
            Some(russh::Error::ConnectionTimeout) => debug!(?err, "SSH client connection timed out"),
            Some(russh::Error::KeepaliveTimeout) => debug!(?err, "SSH client connection keep alive timed out"),
            Some(russh::Error::InactivityTimeout) => debug!(?err, "SSH client connection inactivity timed out"),
            Some(russh::Error::IO(io))
                if matches!(
                    io.kind(),
                    io::ErrorKind::UnexpectedEof | io::ErrorKind::ConnectionReset | io::ErrorKind::BrokenPipe
                ) =>
            {
                debug!(?err, "SSH client disconnected early");
            }
            _ => error!(?err, "SSH session error"),
        }
    }
}

#[derive(Debug)]
pub(crate) struct SshHandler {
    db_pool: Pool,

    user: Option<User>,
    key: Option<SshKey>,
    ip: Option<SocketAddr>,

    version: GitProtocol,
    upload_pack_v1: UploadPackV1,

    operation: Option<SshOperation>,
    limit: usize,
    buffer: Vec<u8>,

    cancelled: bool,
}

impl SshHandler {
    fn new(db_pool: Pool, ip: Option<SocketAddr>) -> Self {
        Self {
            db_pool,
            user: None,
            key: None,
            ip,
            version: GitProtocol::V0,
            upload_pack_v1: UploadPackV1::default(),
            operation: None,
            limit: 0,
            buffer: Vec::new(),
            cancelled: false,
        }
    }

    async fn finish_receive_pack(&mut self, repo: Repository, channel: ChannelId, session: &mut Session) -> Result<()> {
        let vec = mem::take(&mut self.buffer);
        let db_pool = self.db_pool.clone();
        let actor_id = self.user.as_ref().map_or(Uuid::nil(), |user| user.id);
        let ip = self.ip;
        let user_agent = String::from_utf8_lossy(session.remote_sshid()).into_owned();

        // git objects are not `Send` so they need to be run in a separate task where they don't cross thread boundaries
        let result = spawn_blocking(move || Handle::current().block_on(run_receive_pack(db_pool, repo, vec, actor_id, ip, user_agent))).await?;

        match result {
            Ok(output) if output.is_empty() => {
                session.exit_status_request(channel, 0)?;
                session.close(channel)?;
            }
            Ok(output) => {
                session.data(channel, output)?;
                session.exit_status_request(channel, 0)?;
                session.close(channel)?;
            }
            Err(err) => {
                warn!(?err, "SSH git operation failed");

                session.channel_failure(channel)?;
                session.exit_status_request(channel, 1)?;
                session.close(channel)?;
            }
        }

        Ok(())
    }
}

impl Handler for SshHandler {
    type Error = anyhow::Error;

    #[instrument]
    async fn auth_publickey_offered(&mut self, user: &str, public_key: PublicKeyOffer<'_>) -> Result<Auth, Self::Error> {
        if user != "git" {
            debug!(?user, "received ssh login from unknown user, should be `git`");
            return Ok(Auth::reject());
        }

        let algorithm = public_key.public_key.algorithm();
        let fingerprint = public_key.public_key.fingerprint(HashAlg::Sha256);

        debug!(?algorithm, ?fingerprint, "ssh public key offered");

        let mut tx = self.db_pool.begin().await?;

        let Some(key) = SshKey::find(&algorithm, &fingerprint, &mut tx).await? else {
            debug!(?algorithm, ?fingerprint, "offered ssh key not found");
            return Ok(Auth::reject());
        };

        let user = User::find_using_id(key.owner, &mut tx)
            .await
            .expect("existing ssh key to be associated with a existent user");

        if user.disabled {
            debug!(user.username, user.id = %user.id, "Received ssh from disabled user");
            return Ok(Auth::reject());
        }

        let max_push_size_mb: i32 = get_setting("git.max_push_size_mb", &mut tx).await?;

        tx.commit().await?;

        debug!(?user.id, ?user.username, "ssh key accepted, awaiting signature");

        self.user = Some(user);
        self.key = Some(key);

        self.limit = usize::try_from(max_push_size_mb).context("git max push size needs to be positive")?;
        Ok(Auth::Accept)
    }

    async fn auth_publickey(&mut self, _: &str, _: VerifiedPublicKey<'_>) -> Result<Auth, Self::Error> {
        // key was already validated in auth_publickey_offered
        if self.user.is_some() && self.key.is_some() {
            Ok(Auth::Accept)
        } else {
            Ok(Auth::reject())
        }
    }

    #[instrument(skip(self, session))]
    async fn channel_close(&mut self, channel: ChannelId, session: &mut Session) -> Result<(), Self::Error> {
        if self.operation.is_some() {
            debug!("SSH channel closed mid-operation, cancelling");

            self.cancelled = true;
            self.operation = None;
            self.buffer.clear();
        }

        session.close(channel).context("failed to close ssh channel after client close")?;
        Ok(())
    }

    #[instrument(skip(self, session))]
    async fn channel_eof(&mut self, channel: ChannelId, session: &mut Session) -> Result<(), Self::Error> {
        let Some(operation) = self.operation.take() else {
            session.close(channel).context("failed to close ssh channel during eof")?;
            return Ok(());
        };

        let SshOperation::ReceivePack(repo) = operation else {
            self.buffer.clear();

            session.exit_status_request(channel, 0)?;
            session.close(channel)?;

            return Ok(());
        };

        self.finish_receive_pack(repo, channel, session).await
    }

    async fn channel_open_session(&mut self, _: Channel<Msg>, handle: ChannelOpenHandle, _: &mut Session) -> Result<(), Self::Error> {
        handle.accept().await;
        Ok(())
    }

    #[instrument(skip(self, data, session), fields(len = data.len()))]
    async fn data(&mut self, channel: ChannelId, data: &[u8], session: &mut Session) -> Result<(), Self::Error> {
        if self.cancelled {
            return Ok(());
        }

        if matches!(self.operation, Some(SshOperation::UploadPack(_))) && self.upload_pack_v1.finished() {
            return Ok(());
        }

        if self.buffer.len().saturating_add(data.len()) > self.limit.saturating_mul(1_000_000) {
            self.operation = None;
            self.cancelled = true;

            self.buffer.clear();
            self.buffer.shrink_to_fit();

            session.extended_data(channel, 1, format!("error: operation exceeded maximum size of {} MB\n", self.limit))?;
            session.channel_failure(channel)?;
            session.exit_status_request(channel, 1)?;
            session.close(channel)?;

            return Ok(());
        }

        self.buffer.extend_from_slice(data);

        if let Some(SshOperation::ReceivePack(repo)) = &self.operation
            && is_delete_only_push(&self.buffer).await?
        {
            let repo = repo.clone();

            self.operation = None;
            return self.finish_receive_pack(repo, channel, session).await;
        }

        let Some(SshOperation::UploadPack(repo)) = self.operation.as_ref() else {
            return Ok(());
        };

        let repo = repo.clone();

        while !self.upload_pack_v1.finished()
            && let Some(length) = next_request_length(&self.buffer, self.version)?
        {
            let request = self.buffer.drain(..length).collect::<Vec<u8>>();

            let db_pool = self.db_pool.clone();
            let repo = repo.clone();
            let user = self.user.clone();
            let version = self.version;
            let upload_pack_v1 = mem::take(&mut self.upload_pack_v1);

            let result = spawn_blocking(move || Handle::current().block_on(run_upload_pack(db_pool, repo, user, request, version, upload_pack_v1))).await?;

            match result {
                Ok((output, upload_pack_v1)) => {
                    self.upload_pack_v1 = upload_pack_v1;

                    if !output.is_empty() {
                        session.data(channel, output)?;
                    }
                }
                Err(err) => {
                    warn!(?err, "SSH git upload-pack round failed");

                    self.operation = None;
                    self.buffer.clear();

                    session.exit_status_request(channel, 1)?;
                    session.close(channel)?;

                    return Ok(());
                }
            }
        }

        if self.upload_pack_v1.finished() {
            self.buffer.clear();
        }

        Ok(())
    }

    #[instrument(skip(session))]
    async fn env_request(&mut self, channel: ChannelId, variable_name: &str, variable_value: &str, session: &mut Session) -> Result<(), Self::Error> {
        match variable_name {
            "GIT_PROTOCOL" => {
                self.version = GitProtocol::from_parameters(variable_value);

                session.channel_success(channel)?;
            }
            _ => session.channel_failure(channel)?,
        }

        Ok(())
    }

    #[instrument(skip(session))]
    async fn shell_request(&mut self, channel: ChannelId, session: &mut Session) -> Result<(), Self::Error> {
        let user = self.user.as_ref().expect("shell request to happen after pubkey auth");
        let key = self.key.as_ref().expect("shell request to happen after pubkey auth");

        let message = format!(
            "Hello {}! You've successfully authenticated with your SSH key \"{}\", but GitArena does not provide shell access.\r\n",
            user.username, key.title
        );

        session.channel_success(channel)?;
        session.data(channel, message.into_bytes())?;
        session.close(channel)?;

        debug!(?user.id, ?user.username, ?key.id, ?key.title, "denied ssh shell request");
        Ok(())
    }

    #[instrument(skip(session))]
    async fn exec_request(&mut self, channel: ChannelId, data: &[u8], session: &mut Session) -> Result<(), Self::Error> {
        let Ok(command) = str::from_utf8(data) else {
            session.channel_failure(channel)?;
            session.exit_status_request(channel, 1)?;
            session.data(channel, "error: exec request data should be UTF-8")?;
            session.close(channel)?;

            debug!("received non-utf8 exec request: {data:?}");
            return Ok(());
        };

        // git-upload-pack '/user/repo.git'
        // git-receive-pack '/user/repo.git'

        let Some((command, path)) = command.split_once(' ') else {
            session.channel_failure(channel)?;
            session.exit_status_request(channel, 1)?;
            session.data(channel, "error: malformed exec request")?;
            session.close(channel)?;

            debug!("received malformatted git exec request: {command}");
            return Ok(());
        };

        let Some((username, repo_name)) = path
            .strip_prefix('\'')
            .and_then(|p| p.strip_suffix('\''))
            .map(|p| p.trim_matches('/'))
            .and_then(|p| p.strip_suffix(".git"))
            .and_then(|p| p.split_once('/'))
        else {
            session.channel_failure(channel)?;
            session.exit_status_request(channel, 1)?;
            session.data(channel, "error: malformed repository name (expected `'/user/repo.git'`)")?;
            session.close(channel)?;

            debug!("received malformatted repository name: {path}");
            return Ok(());
        };

        let Ok(repo) = extract_repo_from_request(&self.db_pool, self.user.as_ref(), username, repo_name).await else {
            session.channel_failure(channel)?;
            session.exit_status_request(channel, 1)?;
            session.data(channel, "error: repository not found")?;
            session.close(channel)?;

            return Ok(());
        };

        let version = self.version;

        match command {
            "git-upload-pack" => {
                let db_pool = self.db_pool.clone();
                let repo_clone = repo.clone();
                let user = self.user.clone();

                let advert = spawn_blocking(move || {
                    Handle::current().block_on(async move {
                        let mut tx = db_pool.begin().await?;

                        let hidden_refs = hidden_bug_refs(&repo_clone, user.as_ref(), &mut tx).await?;
                        let git2repo = repo_clone.libgit2(&mut tx).await?;

                        tx.commit().await?;

                        match version {
                            GitProtocol::V2 => capabilities(None, &repo_clone).await,
                            GitProtocol::V0 | GitProtocol::V1 => ls_refs_all_upload_pack(&git2repo, None, version, &hidden_refs).await,
                        }
                    })
                })
                .await??;

                self.operation = Some(SshOperation::UploadPack(repo));
                self.upload_pack_v1 = UploadPackV1::default();
                self.buffer = Vec::new();

                session.data(channel, advert.to_vec())?;
                session.channel_success(channel)?;
            }
            "git-receive-pack" => {
                let mut tx = self.db_pool.begin().await?;

                if !privilege::check_push(&repo, self.user.as_ref(), &mut tx).await? {
                    session.channel_failure(channel)?;
                    session.data(channel, "error: repository not found")?;
                    session.close(channel)?;

                    return Ok(());
                }

                tx.commit().await?;

                let db_pool = self.db_pool.clone();
                let repo_clone = repo.clone();
                let user = self.user.clone();

                let advert = spawn_blocking(move || {
                    Handle::current().block_on(async move {
                        let mut tx = db_pool.begin().await?;

                        let hidden_refs = hidden_bug_refs(&repo_clone, user.as_ref(), &mut tx).await?;
                        let git2repo = repo_clone.libgit2(&mut tx).await?;

                        tx.commit().await?;

                        ls_refs_all(&git2repo, None, version, &hidden_refs).await
                    })
                })
                .await??;

                self.operation = Some(SshOperation::ReceivePack(repo));
                self.buffer = Vec::new();

                session.data(channel, advert.to_vec())?;
                session.channel_success(channel)?;
            }
            _ => {
                session.channel_failure(channel)?;
                session.data(channel, format!("error: unknown git command {command}"))?;
                session.close(channel)?;

                debug!("client sent unknown git command: {command}");
                return Ok(());
            }
        }

        Ok(())
    }

    #[instrument(skip(self, session))]
    async fn signal(&mut self, channel: ChannelId, signal: russh::Sig, session: &mut Session) -> Result<(), Self::Error> {
        debug!(?signal, "SSH client sent signal, cancelling operation");

        self.cancelled = true;
        self.operation = None;
        self.buffer.clear();

        session.close(channel).context("failed to close ssh channel after signal")?;
        Ok(())
    }
}

#[derive(Debug)]
enum SshOperation {
    UploadPack(Repository),
    ReceivePack(Repository),
}

fn next_request_length(buffer: &[u8], version: GitProtocol) -> Result<Option<usize>> {
    let mut offset = 0;

    loop {
        let (line, consumed) = match streaming(&buffer[offset..])? {
            Stream::Complete { line, bytes_consumed } => (line, bytes_consumed),
            Stream::Incomplete { .. } => return Ok(None),
        };

        offset += consumed;

        match (line, version) {
            (PacketLineRef::Flush, _) => return Ok(Some(offset)),
            (PacketLineRef::Data(data), GitProtocol::V0 | GitProtocol::V1) if data.trim_ascii_end() == b"done" => return Ok(Some(offset)),
            _ => {}
        }
    }
}

// git only sends EOF once `pack-objects` exits so a delete only push (no pack) waits for the report-status after the command list flush-pkt instead
async fn is_delete_only_push(buffer: &[u8]) -> Result<bool> {
    let mut updates = Vec::<RefUpdate>::new();
    let mut offset = 0;
    let mut in_push_options = false;

    loop {
        let (line, consumed) = match streaming(&buffer[offset..])? {
            Stream::Complete { line, bytes_consumed } => (line, bytes_consumed),
            Stream::Incomplete { .. } => return Ok(false),
        };

        offset += consumed;

        match line {
            PacketLineRef::Flush if !in_push_options && updates.first().is_some_and(|update| update.push_options.is_some()) => {
                in_push_options = true;
            }
            PacketLineRef::Flush => return Ok(!updates.is_empty() && ref_update::is_only_deletions(&updates).unwrap_or(true)),
            PacketLineRef::Data(_) if in_push_options => {}
            PacketLineRef::Data(data) => match ref_update::parse_line(data.to_vec()).await {
                Ok(update) => updates.push(update),
                Err(_) => {
                    // invalid commands should be marked as complete so receive-pack reports the error instead of the session dropping
                    return Ok(true);
                }
            },
            _ => return Ok(false),
        }
    }
}

#[instrument(err, skip(db_pool, vec, upload_pack_v1))]
async fn run_upload_pack(
    db_pool: Pool,
    repo: Repository,
    user: Option<User>,
    vec: Vec<u8>,
    version: GitProtocol,
    mut upload_pack_v1: UploadPackV1,
) -> Result<(Vec<u8>, UploadPackV1)> {
    let mut tx = db_pool.begin().await?;
    let hidden_refs = hidden_bug_refs(&repo, user.as_ref(), &mut tx).await?;
    let git2repo = repo.libgit2(&mut tx).await?;

    tx.commit().await?;

    let start = Instant::now();

    let output = match version {
        GitProtocol::V2 => execute_upload_pack_v2(vec.as_slice(), &git2repo, &hidden_refs).await?,
        GitProtocol::V0 | GitProtocol::V1 => upload_pack_v1.process(vec.as_slice(), &git2repo, &hidden_refs).await?,
    };

    let elapsed = start.elapsed().as_secs_f64();

    OPERATION_COUNT.add(
        1,
        &[
            KeyValue::new("operation", "upload-pack"),
            KeyValue::new("transport", "ssh"),
            KeyValue::new("status", "ok"),
        ],
    );

    OPERATION_DURATION.record(elapsed, &[KeyValue::new("operation", "upload-pack"), KeyValue::new("transport", "ssh")]);

    Ok((output, upload_pack_v1))
}

#[instrument(err, skip(db_pool, vec))]
async fn run_receive_pack(db_pool: Pool, repo: Repository, vec: Vec<u8>, actor_id: Uuid, ip: Option<SocketAddr>, user_agent: String) -> Result<Vec<u8>> {
    let start = Instant::now();

    let output_writer = execute_receive_pack(&db_pool, &repo, vec.as_slice(), actor_id, Either::Right((ip, &user_agent))).await?;
    let output = output_writer.serialize().await.map(|b| b.to_vec())?;

    let elapsed = start.elapsed().as_secs_f64();

    OPERATION_COUNT.add(
        1,
        &[
            KeyValue::new("operation", "push"),
            KeyValue::new("transport", "ssh"),
            KeyValue::new("status", "ok"),
        ],
    );

    OPERATION_DURATION.record(elapsed, &[KeyValue::new("operation", "push"), KeyValue::new("transport", "ssh")]);

    Ok(output)
}
