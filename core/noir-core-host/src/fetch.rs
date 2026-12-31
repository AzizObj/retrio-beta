use std::{collections::BTreeMap, panic::AssertUnwindSafe};

use futures::{channel::oneshot, select_biased, FutureExt};
use http::{Method, Request};
use serde::{de::DeserializeOwned, Serialize};
use stremio_core::runtime::EnvError;

use crate::env::Session;

const MAX_ANSWER_BYTES: usize = 64 * 1024 * 1024;
const MAX_TEXT_BYTES: usize = 4 * 1024 * 1024;

/// The host owns HTTP, including any redirects and response decoding.
pub struct HostRequest {
    pub method: String,
    pub url: String,
    pub headers: BTreeMap<String, Vec<String>>,
    pub body: Option<String>,
}

type Response = Result<(u16, String), EnvError>;

/// A reply belongs to exactly one request. Dropping it fails that request.
pub struct Answer {
    reply: Option<oneshot::Sender<Response>>,
    limit: usize,
}

impl Answer {
    pub fn respond(mut self, status: u16, body: String) {
        let response = if self.limit == MAX_TEXT_BYTES && !successful(status) {
            Ok((status, String::new()))
        } else if body.len() > self.limit {
            Err(error("Response body too large"))
        } else {
            Ok((status, body))
        };
        self.send(response);
    }

    pub fn error(mut self, message: String) {
        if message.len() > MAX_ANSWER_BYTES {
            self.send(Err(error("Response error too large")));
        } else {
            self.send(Err(EnvError::Fetch(message)));
        }
    }

    fn send(&mut self, response: Response) {
        if let Some(reply) = self.reply.take() {
            let _ = reply.send(response);
        }
    }
}

impl Drop for Answer {
    fn drop(&mut self) {
        self.send(Err(error("Host dropped the answer")));
    }
}

pub(crate) async fn json<IN: Serialize, OUT: DeserializeOwned>(
    session: &Session,
    request: Request<IN>,
) -> Result<OUT, EnvError> {
    let (status, body) = request_host(session, build_request(request), MAX_ANSWER_BYTES).await?;
    let mut deserializer = serde_json::Deserializer::from_str(&body);
    let value = serde_path_to_error::deserialize(&mut deserializer);
    match value {
        Ok(value) => Ok(value),
        Err(_) if !successful(status) => Err(status_error(status)),
        Err(error) => Err(EnvError::Fetch(error.to_string())),
    }
}

pub(crate) async fn text(session: &Session, request: Request<()>) -> Result<String, EnvError> {
    let (status, body) = request_host(session, build_request(request), MAX_TEXT_BYTES).await?;
    if successful(status) {
        Ok(body)
    } else {
        Err(status_error(status))
    }
}

fn build_request<T: Serialize>(request: Request<T>) -> HostRequest {
    let (parts, body) = request.into_parts();
    let mut headers = BTreeMap::<String, Vec<String>>::new();
    for (name, value) in &parts.headers {
        headers
            .entry(name.to_string())
            .or_default()
            .push(String::from_utf8_lossy(value.as_bytes()).into_owned());
    }
    let body = (parts.method != Method::GET)
        .then(|| serde_json::to_string(&body).ok())
        .flatten()
        .filter(|body| body != "null");
    HostRequest {
        method: parts.method.to_string(),
        url: parts.uri.to_string(),
        headers,
        body,
    }
}

async fn request_host(session: &Session, request: HostRequest, limit: usize) -> Response {
    if session.stopping.clone().now_or_never().is_some() {
        return Err(error("Core is stopping"));
    }
    let mut stopping = session.stopping.clone().fuse();
    let (reply, receiver) = oneshot::channel();
    let answer = Answer {
        reply: Some(reply),
        limit,
    };
    if std::panic::catch_unwind(AssertUnwindSafe(|| session.host.fetch(request, answer))).is_err() {
        tracing::dispatcher::with_default(&session.diagnostics, || {
            tracing::error!("Host fetch callback panicked");
        });
        return Err(error("Host fetch callback panicked"));
    }
    let mut receiver = receiver.fuse();
    select_biased! {
        _ = stopping => Err(error("Core is stopping")),
        result = receiver => result.unwrap_or_else(|_| Err(error("Host dropped the answer"))),
    }
}

fn successful(status: u16) -> bool {
    matches!(status, 200 | 201)
}

fn status_error(status: u16) -> EnvError {
    EnvError::Fetch(format!("Unexpected HTTP status code {status}"))
}

fn error(message: &str) -> EnvError {
    EnvError::Fetch(message.to_owned())
}
