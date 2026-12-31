//! Updates Discord rich presence from a dedicated worker thread.

use super::{about::APP_NAME, page as messages};
use discord_rich_presence::{
    activity::{Activity, ActivityType, Assets, Timestamps},
    DiscordIpc, DiscordIpcClient,
};
use flume::{Receiver, SendTimeoutError, Sender};
use std::{thread, time::Duration};

/// The number of our application at Discord, and the name of its picture there. Friends read the name of the application
/// beside every film, so without one of our own the page does not offer it.
const APPLICATION: Option<(&str, &str)> = None;

pub fn is_offered() -> bool {
    APPLICATION.is_some()
}

pub struct DiscordRpc {
    requests: Sender<Request>,
}

enum Request {
    Connect,
    Disconnect,
    Set(Presence),
    Clear,
}

struct Presence {
    state: String,
    details: String,
    large_image: Option<String>,
    start: Option<i64>,
    end: Option<i64>,
}

impl DiscordRpc {
    pub fn new(page: Sender<String>) -> Self {
        let (requests, receiver) = flume::unbounded();
        if let Err(error) = thread::Builder::new().spawn(move || run(receiver, page)) {
            eprintln!("Could not start the Discord worker: {error}");
        }
        Self { requests }
    }

    pub fn connect(&self) -> Result<(), String> {
        self.send(Request::Connect)
    }

    pub fn disconnect(&self) -> Result<(), String> {
        self.send(Request::Disconnect)
    }

    pub fn set_activity(
        &self,
        state: &str,
        details: &str,
        large_image: Option<&str>,
        start_timestamp: Option<i64>,
        end_timestamp: Option<i64>,
    ) -> Result<(), String> {
        self.send(Request::Set(Presence {
            state: state.to_owned(),
            details: details.to_owned(),
            large_image: large_image.map(str::to_owned),
            start: start_timestamp,
            end: end_timestamp,
        }))
    }

    pub fn clear_activity(&self) -> Result<(), String> {
        self.send(Request::Clear)
    }

    fn send(&self, request: Request) -> Result<(), String> {
        self.requests
            .send(request)
            .map_err(|_| "Discord worker stopped".to_owned())
    }
}

fn run(requests: Receiver<Request>, page: Sender<String>) {
    let mut client = None;
    while let Ok(request) = requests.recv() {
        if requests.is_disconnected() {
            break;
        }
        let result = match request {
            Request::Connect => {
                if client.is_none() {
                    client = connect();
                }
                report(&page, &requests, client.is_some());
                continue;
            }
            Request::Disconnect => {
                disconnect(&mut client);
                continue;
            }
            Request::Set(presence) => client
                .as_mut()
                .map(|client| client.set_activity(presence.activity())),
            Request::Clear => client.as_mut().map(DiscordIpc::clear_activity),
        };
        if let Some(Err(error)) = result {
            eprintln!("Could not update Discord activity: {error}");
            disconnect(&mut client);
            report(&page, &requests, false);
        }
    }
    disconnect(&mut client);
}

fn connect() -> Option<DiscordIpcClient> {
    let (id, _) = APPLICATION?;
    let mut client = DiscordIpcClient::new(id);
    if let Err(error) = client.connect() {
        eprintln!("Could not connect to Discord: {error}");
        return None;
    }
    Some(client)
}

fn disconnect(client: &mut Option<DiscordIpcClient>) {
    if let Some(mut client) = client.take() {
        let _ = client.close();
    }
}

fn report(page: &Sender<String>, requests: &Receiver<Request>, connected: bool) {
    let mut message = messages::discord_status(connected);
    // A full page channel must not keep the worker alive after its owner drops.
    loop {
        match page.send_timeout(message, Duration::from_millis(50)) {
            Err(SendTimeoutError::Timeout(pending)) if !requests.is_disconnected() => {
                message = pending
            }
            _ => return,
        }
    }
}

impl Presence {
    fn activity(&self) -> Activity<'_> {
        let ours = APPLICATION.map_or("", |(_, picture)| picture);
        let image = self.large_image.as_deref().unwrap_or(ours);
        let activity = Activity::new()
            .activity_type(ActivityType::Watching)
            .state(&self.state)
            .details(&self.details)
            .assets(Assets::new().large_image(image).large_text(APP_NAME));
        match timestamps(self.start, self.end) {
            Some(timestamps) => activity.timestamps(timestamps),
            None => activity,
        }
    }
}

fn timestamps(start: Option<i64>, end: Option<i64>) -> Option<Timestamps> {
    let times = Timestamps::new();
    match (start, end) {
        (Some(start), Some(end)) => Some(times.start(start).end(end)),
        (Some(start), None) => Some(times.start(start)),
        (None, Some(end)) => Some(times.end(end)),
        (None, None) => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, to_value};

    #[test]
    fn timestamps_include_only_supplied_values() {
        for (start, end, expected) in [
            (Some(10), Some(20), json!({"start": 10, "end": 20})),
            (Some(10), None, json!({"start": 10})),
            (None, Some(20), json!({"end": 20})),
            (None, None, json!(null)),
        ] {
            assert_eq!(to_value(timestamps(start, end)).unwrap(), expected);
        }
    }

    #[test]
    fn watching_activity_has_default_or_custom_image() {
        let mut presence = Presence {
            state: "Playing".to_owned(),
            details: "Episode 1".to_owned(),
            large_image: None,
            start: None,
            end: None,
        };
        assert_eq!(
            to_value(presence.activity()).unwrap(),
            json!({
                "type": 3,
                "state": "Playing",
                "details": "Episode 1",
                "assets": {"large_image": APPLICATION.map_or("", |(_, picture)| picture), "large_text": APP_NAME},
            })
        );
        presence.large_image = Some("episode_cover".to_owned());
        presence.end = Some(20);
        let activity = to_value(presence.activity()).unwrap();
        assert_eq!(activity["assets"]["large_image"], "episode_cover");
        assert_eq!(activity["timestamps"], json!({"end": 20}));
    }

    #[test]
    fn requests_queue_until_the_receiver_is_gone() {
        let (requests, receiver) = flume::unbounded();
        let rpc = DiscordRpc { requests };
        rpc.connect().unwrap();
        rpc.set_activity("state", "details", None, Some(1), None)
            .unwrap();
        rpc.clear_activity().unwrap();
        rpc.disconnect().unwrap();
        assert!(matches!(receiver.try_recv().unwrap(), Request::Connect));
        assert!(
            matches!(receiver.try_recv().unwrap(), Request::Set(presence) if presence.start == Some(1))
        );
        assert!(matches!(receiver.try_recv().unwrap(), Request::Clear));
        assert!(matches!(receiver.try_recv().unwrap(), Request::Disconnect));
        drop(receiver);
        assert!(rpc.connect().is_err());
    }
}
