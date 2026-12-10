#![forbid(unsafe_code)]

use crate::error::error_renderer_middleware;
use crate::metrics::db_pool::spawn_db_pool_metrics_task;
use crate::routes::ApiDoc;
use crate::sse::Broadcaster;

use crate::database::{Pool, create_postgres_pool};
use crate::log::init_logger;
use crate::meili::MEILI_CLIENT;
use crate::storage::STORAGE;
use crate::utils::system;
use actix_identity::IdentityMiddleware;
use actix_session::SessionMiddleware;
use actix_session::config::{PersistentSession, SessionLifecycle, TtlExtensionPolicy};
use actix_session::storage::CookieSessionStore;
use actix_web::body::BoxBody;
use actix_web::cookie::{Key, SameSite};
use actix_web::dev::{Service, ServiceResponse};
use actix_web::http::Method;
use actix_web::http::header::{ACCESS_CONTROL_ALLOW_ORIGIN, CACHE_CONTROL, HeaderValue};
use actix_web::middleware::{NormalizePath, TrailingSlash};
use actix_web::web::{Data, route};
use actix_web::{App, HttpServer, web};
use anyhow::{Context, Result, anyhow, bail};
use git::hooks::secret_scanning;
use git::hooks::secret_scanning::SECRET_SCANNER;
use gitarena_macros::from_optional_config;
use opentelemetry_instrumentation_actix_web::{RequestMetrics, RequestTracing};
use routes::admin::update_check;
use rustls::crypto::aws_lc_rs;
use std::env;
use std::time::Duration;
use time::Duration as TimeDuration;
use tokio::sync::OnceCell;
use tokio::task::LocalSet;
use tracing::{info, warn};
use utoipa::OpenApi;
use utoipa_rapidoc::RapiDoc;

mod captcha;
mod config;
mod contributions;
mod crypto;
mod database;
mod error;
mod events;
mod geoip;
mod git;
mod issue;
mod licenses;
mod log;
mod mail;
mod meili;
mod metrics;
mod organization;
mod passkey;
mod prelude;
mod privileges;
mod queue;
mod release;
mod replication;
mod repository;
mod routes;
mod session;
mod sse;
mod ssh;
mod sso;
mod storage;
mod telemetry;
mod token;
mod user;
mod utils;
mod verification;
mod zoekt;

pub(crate) static TASK_DB_POOL: OnceCell<Pool> = OnceCell::const_new();

#[tokio::main]
async fn main() -> Result<()> {
    let _ = aws_lc_rs::default_provider().install_default();

    let (telemetry_guards, logger_provider) = telemetry::init("gitarena")?;
    let broadcaster = Broadcaster::new();

    let _log_guards = init_logger(&broadcaster, Some(&logger_provider))?;

    if !telemetry_guards.is_guarding() {
        warn!("OpenTelemetry exporting is disabled because the env variables were not set");
    }

    let db_pool = create_postgres_pool(None).await?;

    if env::args().nth(1).as_deref() == Some("migrate") {
        return Ok(());
    }

    TASK_DB_POOL
        .set(db_pool.clone())
        .map_err(|_| anyhow!("task db pool should not be set more than once"))?;

    let _task_handle = spawn_db_pool_metrics_task(db_pool.clone());

    events::init(&db_pool).await?;

    if env::var_os("DISABLE_LICENSE_DETECTION").is_none() {
        licenses::init();
    }

    system::init()?;

    let bind_address = env::var("BIND_ADDRESS").context("Unable to read mandatory BIND_ADDRESS environment variable")?;

    let (secret, domain): (Option<String>, Option<String>) = from_optional_config!("secret" => String, "domain.app" => String);
    let secure = domain.as_deref().is_some_and(|d| d.starts_with("https"));

    let secret = secret.ok_or_else(|| anyhow!("Unable to read secret from database"))?;

    if secret.len() < 32 {
        bail!("Secret key needs to be at least 32 characters");
    }

    let webauthn_origin: Option<String> = from_optional_config!("webauthn.origin" => String);
    let webauthn_domain = domain.unwrap_or_else(|| "http://localhost:8320".to_owned());
    let webauthn = passkey::build_webauthn(&webauthn_domain, webauthn_origin.as_deref())?;

    mail::create_transport(&db_pool).await?;

    let meili_client = meili::init(&db_pool).await?;
    MEILI_CLIENT
        .set(meili_client.clone())
        .map_err(|_| anyhow!("meilisearch client should not be set more than once"))?;

    let storage = storage::init(&db_pool).await?;
    STORAGE
        .set(storage.clone())
        .map_err(|_| anyhow!("s3 storage should not be set more than once"))?;

    let queue = queue::init().await?;

    zoekt::init(&db_pool).await?;
    contributions::init(&db_pool).await?;
    issue::init(&db_pool).await?;

    LocalSet::new().run_until(sso::provider::init(&db_pool)).await?;

    let scanner = secret_scanning::init().await?;
    SECRET_SCANNER
        .set(scanner)
        .map_err(|_| anyhow!("secret scanner should not be set more than once"))?;

    let ssh_handle = ssh::init(db_pool.clone(), &bind_address).await?;

    if env::var_os("DISABLE_UPDATE_CHECK").is_none() {
        match LocalSet::new().run_until(update_check::check_github()).await {
            Ok(update_info) if update_info.available => {
                warn!(" ");
                warn!("new update for gitarena available: v0.0.0-{}", update_info.new_version.unwrap_or_default());

                if update_info.security_relevant.unwrap_or_default() {
                    warn!("note: the update contains security fixes, please update ASAP");
                }

                warn!(" ");
            }
            Ok(_) => {}
            Err(err) => warn!(?err, "update check failed"),
        }
    }

    let server = HttpServer::new(move || {
        let identity_middleware = IdentityMiddleware::builder()
            .id_key("user")
            .visit_deadline(Some(Duration::from_hours(30 * 24)))
            .build();

        let session_middleware = SessionMiddleware::builder(CookieSessionStore::default(), Key::derive_from(secret.as_bytes()))
            .cookie_name("gitarena-session".to_string())
            .session_lifecycle(SessionLifecycle::PersistentSession(
                PersistentSession::default()
                    .session_ttl(TimeDuration::days(30))
                    .session_ttl_extension_policy(TtlExtensionPolicy::OnEveryRequest),
            ))
            .cookie_http_only(true)
            .cookie_same_site(SameSite::Lax)
            .cookie_secure(secure)
            .build();

        App::new()
            .app_data(Data::new(db_pool.clone()))
            .app_data(broadcaster.clone())
            .app_data(Data::new(webauthn.clone()))
            .app_data(Data::new(queue.clone()))
            .app_data(Data::new(meili_client.clone()))
            .app_data(Data::new(storage.clone()))
            .wrap(RequestTracing::new()) // must we outermost wrap to capture full duration
            .wrap(RequestMetrics::default())
            .wrap(NormalizePath::new(TrailingSlash::Trim))
            .wrap(identity_middleware)
            .wrap(session_middleware)
            .wrap_fn(|req, srv| {
                let fut = srv.call(req);
                async {
                    let mut res: ServiceResponse<BoxBody> = fut.await?;

                    if res.request().path().contains(".git") {
                        // https://git-scm.com/docs/http-protocol/en#_smart_server_response
                        // "Cache-Control headers SHOULD be used to disable caching of the returned entity."
                        res.headers_mut()
                            .insert(CACHE_CONTROL, HeaderValue::from_static("no-cache, max-age=0, must-revalidate"));
                    } else {
                        res.headers_mut().insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
                    }

                    Ok(res)
                }
            })
            .wrap_fn(error_renderer_middleware)
            .default_service(route().method(Method::GET).to(routes::not_found::default_handler))
            .configure(routes::init)
            .configure(routes::proxy::init)
            .configure(routes::user::init)
            .configure(routes::organization::init)
            .configure(routes::admin::init)
            .configure(routes::events::init)
            .configure(routes::search::init)
            .service(RapiDoc::with_openapi("/api-docs/openapi.json", ApiDoc::openapi()).path("/rapidoc"))
            .configure(routes::repository::init) // Repository routes need to be always last
            .route("/healthz", web::get().to(|| async { "healthy" }))
    })
    .bind(bind_address.as_str())
    .context("Unable to bind HTTP server.")?;

    server.run().await.context("Unable to start HTTP server.")?;

    ssh::destroy(ssh_handle);

    info!("Thank you and goodbye.");
    Ok(())
}
