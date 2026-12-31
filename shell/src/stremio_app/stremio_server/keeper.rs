//! Runs the local streaming server and publishes its readiness and failure events.

use std::{
    collections::VecDeque,
    env,
    io::{self, BufRead, BufReader, Read, Write},
    mem::{size_of, size_of_val},
    os::windows::{
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
        process::CommandExt,
    },
    process::{Child, Command, ExitStatus, Stdio},
    ptr::{null, null_mut},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

use flume::{Receiver, Selector, Sender};
use url::{Host, Url};
use winapi::{
    shared::{minwindef::BOOL, winerror::ERROR_MORE_DATA},
    um::{
        jobapi2::{AssignProcessToJobObject, CreateJobObjectW, QueryInformationJobObject},
        processthreadsapi::OpenProcess,
        synchapi::WaitForSingleObject,
        winbase::{CREATE_NO_WINDOW, INFINITE, WAIT_OBJECT_0},
        winnt::{
            JobObjectBasicProcessIdList, HANDLE, PROCESS_QUERY_LIMITED_INFORMATION, SYNCHRONIZE,
        },
    },
};

// This function is in a winapi module that the manifest does not enable.
extern "system" {
    fn IsProcessInJob(process: HANDLE, job: HANDLE, result: *mut BOOL) -> BOOL;
}

use super::{
    engine::{Engine, Settings},
    job::{self, ChildJob},
};
use crate::stremio_app::folders;

const STARTED: &str = "EngineFS server started at ";
const LINE_LIMIT: usize = 4 * 1024;
const HISTORY_LIMIT: usize = 20;
const CLOSE_GRACE: Duration = Duration::from_millis(250);

#[derive(Debug, PartialEq, Eq)]
pub enum ServerEvent {
    Ready(String),
    Failed(String),
}

pub struct StreamingServer {
    starts: Sender<Option<String>>,
    events: Receiver<ServerEvent>,
    busy: Arc<AtomicBool>,
    _stop: Sender<()>,
}

impl StreamingServer {
    pub fn new(notify: impl Fn() + Send + 'static) -> Self {
        Self::with_launch(notify, launch)
    }

    /// Only the page at this address is let in by the server.
    pub fn start(&self, page: Option<String>) {
        if self
            .busy
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
            && self.starts.send(page).is_err()
        {
            self.busy.store(false, Ordering::Release);
        }
    }

    pub fn events(&self) -> impl Iterator<Item = ServerEvent> + '_ {
        self.events.try_iter()
    }

    fn with_launch(
        notify: impl Fn() + Send + 'static,
        launch: impl Fn(Option<String>) -> Result<Launch, String> + Send + 'static,
    ) -> Self {
        let (starts, pending) = flume::unbounded();
        let (events, received) = flume::unbounded();
        let (stop, stopped) = flume::bounded(0);
        let busy = Arc::new(AtomicBool::new(false));
        let running = Arc::clone(&busy);
        let output = events.clone();
        let worker = thread::Builder::new()
            .name("streaming server keeper".into())
            .spawn(move || {
                let publish = |event| {
                    if events.send(event).is_ok() {
                        notify();
                    }
                };
                while let Ok(page) = pending.recv() {
                    if stopped.is_disconnected() {
                        break;
                    }
                    let result = launch(page).and_then(|launch| run(launch, &stopped, &publish));
                    Engine::ended();
                    running.store(false, Ordering::Release);
                    if let Err(reason) = result {
                        if !stopped.is_disconnected() {
                            eprintln!("{}", reason.lines().next().unwrap_or_default());
                            publish(ServerEvent::Failed(reason));
                        }
                    }
                }
            });
        if let Err(error) = worker {
            let reason = format!("Could not start the streaming server keeper: {error}");
            eprintln!("{reason}");
            let _ = output.send(ServerEvent::Failed(reason));
        }
        Self {
            starts,
            events: received,
            busy,
            _stop: stop,
        }
    }
}

struct Launch {
    command: Command,
    settings: Settings,
    timeout: Duration,
}

fn launch(page: Option<String>) -> Result<Launch, String> {
    let page = page.ok_or("No page address was supplied for the streaming server.")?;
    let data = env::var_os("APP_PATH")
        .map(Into::into)
        .or_else(|| folders::data().map(|folder| folder.join("engine")))
        .ok_or("No data folder is available for the streaming server.")?;
    let settings =
        Settings::new(&page, &data).ok_or("Could not create the streaming server settings.")?;
    let program = env::current_exe()
        .map_err(|error| format!("Could not locate the shell executable: {error}"))?
        .with_file_name("noir-engine.exe");
    if !program.is_file() {
        return Err("Could not find noir-engine.exe beside the shell.".into());
    }
    Ok(Launch {
        command: Command::new(program),
        settings,
        timeout: Duration::from_secs(30),
    })
}

type History = Mutex<VecDeque<String>>;

enum Update {
    Address(Option<Url>),
    Configured,
    OutputClosed,
    ReadFailed(io::Error),
    WriteFailed(io::Error),
    Exited,
}

struct ServerJob {
    kill: ChildJob,
    members: OwnedHandle,
}

impl ServerJob {
    fn assign(child: &Child) -> io::Result<Self> {
        let kill = ChildJob::assign(child)?;
        // The kill-on-close job owns termination. A nested job stays open to observe its processes.
        let members = unsafe { CreateJobObjectW(null_mut(), null()) };
        if members.is_null() {
            return Err(io::Error::last_os_error());
        }
        let members = unsafe { OwnedHandle::from_raw_handle(members.cast()) };
        if unsafe {
            AssignProcessToJobObject(members.as_raw_handle().cast(), child.as_raw_handle().cast())
        } == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(Self { kill, members })
    }

    fn finish(self) {
        let job = self.members.as_raw_handle().cast();
        let running = process_ids(job).map(|ids| process_handles(job, ids));
        drop(self.kill);
        if let Err(error) = wait_for_processes(job, running.unwrap_or_default()) {
            eprintln!("Could not confirm the streaming server job had ended: {error}");
        }
    }
}

fn process_ids(job: HANDLE) -> io::Result<Vec<usize>> {
    // Windows writes two DWORD counts followed by a pointer-sized array of process IDs.
    let header = size_of::<u64>() / size_of::<usize>();
    let mut buffer = vec![0usize; header + 16];
    loop {
        let ok = unsafe {
            QueryInformationJobObject(
                job,
                JobObjectBasicProcessIdList,
                buffer.as_mut_ptr().cast(),
                size_of_val(buffer.as_slice()) as u32,
                null_mut(),
            )
        };
        if ok != 0 {
            let listed = buffer[header - 1] >> (usize::BITS - 32);
            buffer.truncate(header + listed);
            return Ok(buffer.split_off(header));
        }
        let error = io::Error::last_os_error();
        if error.raw_os_error() != Some(ERROR_MORE_DATA as i32) {
            return Err(error);
        }
        buffer.resize(buffer.len() * 2, 0);
    }
}

fn process_handles(job: HANDLE, ids: Vec<usize>) -> Vec<OwnedHandle> {
    ids.into_iter()
        .filter_map(|id| {
            let process = unsafe {
                OpenProcess(
                    SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION,
                    0,
                    id as u32,
                )
            };
            if process.is_null() {
                return None;
            }
            let process = unsafe { OwnedHandle::from_raw_handle(process.cast()) };
            let mut member = 0;
            let ok = unsafe { IsProcessInJob(process.as_raw_handle().cast(), job, &mut member) };
            (ok != 0 && member != 0).then_some(process)
        })
        .collect()
}

fn wait_for_processes(job: HANDLE, mut handles: Vec<OwnedHandle>) -> io::Result<()> {
    loop {
        for process in handles {
            if unsafe { WaitForSingleObject(process.as_raw_handle().cast(), INFINITE) }
                != WAIT_OBJECT_0
            {
                return Err(io::Error::last_os_error());
            }
        }
        let ids = process_ids(job)?;
        if ids.is_empty() {
            return Ok(());
        }
        handles = process_handles(job, ids);
        if handles.is_empty() {
            thread::yield_now();
        }
    }
}

fn run(
    mut launch: Launch,
    stop: &Receiver<()>,
    publish: &impl Fn(ServerEvent),
) -> Result<(), String> {
    job::protect_shell()
        .map_err(|error| format!("Could not protect the shell's processes: {error}"))?;
    if stop.is_disconnected() {
        return Ok(());
    }
    let mut child = launch
        .command
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Could not start the streaming server: {error}"))?;
    let deadline = Instant::now() + launch.timeout;
    let job = match ServerJob::assign(&child) {
        Ok(job) => job,
        Err(error) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!(
                "Could not put the streaming server in its job: {error}"
            ));
        }
    };

    let history = History::default();
    let (result, status) = supervise(
        &mut child,
        job,
        &launch.settings,
        deadline,
        stop,
        publish,
        &history,
    );
    result.map_err(|mut reason| {
        match status {
            Ok(status) => reason.push_str(&format!(" Exit status: {status}.")),
            Err(error) => reason.push_str(&format!(" Could not get the exit status: {error}.")),
        }
        let history = history
            .into_inner()
            .unwrap_or_else(|poison| poison.into_inner());
        if !history.is_empty() {
            reason.push_str("\n\nRecent server output:\n");
            reason.push_str(&history.into_iter().collect::<Vec<_>>().join("\n"));
        }
        reason
    })
}

fn supervise(
    child: &mut Child,
    job: ServerJob,
    settings: &Settings,
    deadline: Instant,
    stop: &Receiver<()>,
    publish: &impl Fn(ServerEvent),
    history: &History,
) -> (Result<(), String>, io::Result<ExitStatus>) {
    let (Some(stdin), Some(stdout), Some(stderr)) =
        (child.stdin.take(), child.stdout.take(), child.stderr.take())
    else {
        job.finish();
        return (
            Err("Could not open the streaming server pipes.".into()),
            child.wait(),
        );
    };
    let (update, updates) = flume::unbounded();
    let (keep_input, close_input) = flume::bounded::<()>(0);
    let (finished, exit) = flume::bounded(1);
    let line = settings.line();
    let watched = thread::scope(|scope| {
        let waiter = thread::Builder::new().spawn_scoped(scope, || {
            let status = child.wait();
            let _ = finished.send(());
            let _ = update.send(Update::Exited);
            status
        });
        let waiter = match waiter {
            Ok(waiter) => waiter,
            Err(error) => {
                job.finish();
                return Err(format!(
                    "Could not start the streaming server wait thread: {error}"
                ));
            }
        };
        let (out, err, input) = (
            thread::Builder::new()
                .spawn_scoped(scope, || pump(stdout, false, &line, &update, history)),
            thread::Builder::new()
                .spawn_scoped(scope, || pump(stderr, true, &line, &update, history)),
            thread::Builder::new().spawn_scoped(scope, || {
                write_settings(stdin, &line, &close_input, &update)
            }),
        );
        let result = match (&out, &err, &input) {
            (Ok(_), Ok(_), Ok(_)) => watch(&updates, stop, deadline, settings, publish),
            (Err(error), _, _) | (_, Err(error), _) | (_, _, Err(error)) => Err(format!(
                "Could not start a streaming server pipe thread: {error}"
            )),
        };
        drop(keep_input);
        // Give the server a chance to handle stdin EOF before ending its job.
        let _ = exit.recv_timeout(CLOSE_GRACE);
        job.finish();
        let status = waiter
            .join()
            .unwrap_or_else(|_| Err(io::Error::other("Server wait thread panicked.")));
        for pipe in IntoIterator::into_iter([out, err, input]).flatten() {
            if pipe.join().is_err() {
                eprintln!("A streaming server pipe thread panicked.");
            }
        }
        Ok((result, status))
    });
    match watched {
        Ok(result) => result,
        Err(reason) => (Err(reason), child.wait()),
    }
}

fn write_settings(
    mut stdin: impl Write,
    line: &str,
    close: &Receiver<()>,
    update: &Sender<Update>,
) {
    match stdin.write_all(line.as_bytes()) {
        Ok(()) => {
            let _ = update.send(Update::Configured);
            let _ = close.recv();
        }
        Err(error) => {
            let _ = update.send(Update::WriteFailed(error));
        }
    }
}

fn watch(
    updates: &Receiver<Update>,
    stop: &Receiver<()>,
    deadline: Instant,
    settings: &Settings,
    publish: &impl Fn(ServerEvent),
) -> Result<(), String> {
    let mut address = None;
    let mut configured = false;
    let mut ready = false;
    loop {
        let next = Selector::new()
            .recv(stop, |_| None)
            .recv(updates, Result::ok);
        let update = if ready {
            next.wait()
        } else {
            next.wait_deadline(deadline)
                .map_err(|_| "The streaming server did not become ready in time.")?
        };
        match update {
            None => return Ok(()),
            Some(Update::Address(Some(url))) => address = Some(url),
            Some(Update::Configured) => configured = true,
            Some(Update::Address(None)) => {
                return Err("The streaming server reported an invalid address.".into())
            }
            Some(Update::OutputClosed) if address.is_none() && !ready => {
                return Err("The streaming server closed its output before it was ready.".into());
            }
            Some(Update::OutputClosed) => {}
            Some(Update::ReadFailed(error)) => {
                return Err(format!(
                    "Could not read the streaming server output: {error}"
                ))
            }
            Some(Update::WriteFailed(error)) => {
                return Err(format!(
                    "Could not write the streaming server settings: {error}"
                ))
            }
            Some(Update::Exited) => return Err("The streaming server ended.".into()),
        }
        if configured {
            if let Some(url) = address.take() {
                Engine::started(url.as_str(), settings);
                publish(ServerEvent::Ready(url.into()));
                ready = true;
            }
        }
    }
}

fn ready_url(address: &str) -> Option<Url> {
    let (scheme, rest) = address.split_once("://")?;
    let authority = rest.strip_suffix('/').unwrap_or(rest);
    let (host, port) = authority.rsplit_once(':')?;
    if !scheme.eq_ignore_ascii_case("http")
        || host.is_empty()
        || host.contains(['@', '/', '\\'])
        || address.chars().any(char::is_whitespace)
        || !port.bytes().all(|byte| byte.is_ascii_digit())
        || port.parse::<u16>().ok()? == 0
    {
        return None;
    }
    let url = Url::parse(address).ok()?;
    let loopback = match url.host()? {
        Host::Ipv4(ip) => ip.is_loopback(),
        Host::Ipv6(ip) => ip.is_loopback(),
        Host::Domain(host) => host == "localhost",
    };
    (loopback && url.path() == "/" && url.query().is_none() && url.fragment().is_none())
        .then_some(url)
}

fn pump(pipe: impl Read, stderr: bool, settings: &str, update: &Sender<Update>, history: &History) {
    let mut reader = BufReader::new(pipe);
    let mut line = Vec::with_capacity(LINE_LIMIT);
    let mut announced = false;
    loop {
        let truncated = match read_line(&mut reader, &mut line) {
            Ok(Some(truncated)) => truncated,
            Ok(None) => {
                if !stderr {
                    let _ = update.send(Update::OutputClosed);
                }
                return;
            }
            Err(error) => {
                let _ = update.send(Update::ReadFailed(error));
                return;
            }
        };
        let text = String::from_utf8_lossy(&line);
        let address = (!stderr).then(|| text.strip_prefix(STARTED)).flatten();
        let url = address.filter(|_| !truncated).and_then(ready_url);
        let safe = diagnostic(&text, settings, url.is_some());
        {
            let mut history = history.lock().unwrap_or_else(|poison| poison.into_inner());
            if history.len() == HISTORY_LIMIT {
                history.pop_front();
            }
            history.push_back(safe.clone());
        }
        if stderr {
            eprintln!("{safe}");
        } else {
            let _ = writeln!(io::stdout().lock(), "{safe}");
        }
        if !announced && address.is_some() {
            announced = true;
            let _ = update.send(Update::Address(url));
        }
    }
}

fn read_line(reader: &mut impl BufRead, line: &mut Vec<u8>) -> io::Result<Option<bool>> {
    line.clear();
    let mut truncated = false;
    loop {
        let bytes = reader.fill_buf()?;
        if bytes.is_empty() {
            return Ok((!line.is_empty()).then_some(truncated));
        }
        let newline = bytes.iter().position(|&byte| byte == b'\n');
        let size = newline.unwrap_or(bytes.len());
        let keep = size.min(LINE_LIMIT - line.len());
        line.extend_from_slice(&bytes[..keep]);
        truncated |= keep < size;
        reader.consume(size + usize::from(newline.is_some()));
        if newline.is_some() {
            if !truncated && line.last() == Some(&b'\r') {
                line.pop();
            }
            return Ok(Some(truncated));
        }
    }
}

fn diagnostic(text: &str, settings: &str, ready: bool) -> String {
    if text == settings.trim_end_matches(['\r', '\n']) {
        return "[server settings omitted]".into();
    }
    let mut safe = if ready {
        text.to_owned()
    } else {
        text.split_inclusive(char::is_whitespace)
            .map(|word| {
                let token = word.trim_end();
                if token.contains("://") || token.to_ascii_lowercase().contains("magnet:") {
                    format!("[address omitted]{}", &word[token.len()..])
                } else {
                    word.to_owned()
                }
            })
            .collect()
    };
    safe.truncate(safe.floor_char_boundary(LINE_LIMIT));
    safe
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        net::{TcpListener, TcpStream},
        os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
        path::{Path, PathBuf},
    };
    use winapi::um::{
        processthreadsapi::OpenProcess, synchapi::WaitForSingleObject, winbase::WAIT_OBJECT_0,
        winnt::SYNCHRONIZE,
    };

    const MODE: &str = "SHELL_CLEAN_SERVER_TEST_MODE";
    const MARKER: &str = "SHELL_CLEAN_SERVER_TEST_MARKER";
    const HELPER: &str = "stremio_app::stremio_server::keeper::tests::child_server";
    const WAIT: Duration = Duration::from_secs(8);

    struct Marker(PathBuf);

    impl Marker {
        fn new() -> Self {
            let path = PathBuf::from(format!("target/server-test-{}", uuid::Uuid::new_v4()));
            Self(path)
        }
    }

    impl Drop for Marker {
        fn drop(&mut self) {
            let _ = fs::remove_file(&self.0);
        }
    }

    fn launch_helper(mode: &str, page: &str, marker: Option<&Path>, timeout: Duration) -> Launch {
        let mut command = Command::new(env::current_exe().unwrap());
        command
            .args([HELPER, "--exact", "--ignored", "--nocapture"])
            .env(MODE, mode);
        if let Some(marker) = marker {
            command.env(MARKER, marker);
        }
        Launch {
            command,
            settings: Settings::new(page, Path::new("test data")).unwrap(),
            timeout,
        }
    }

    #[test]
    #[ignore = "spawned as the streaming server by the keeper tests"]
    fn child_server() {
        let Ok(mode) = env::var(MODE) else {
            return;
        };
        if mode == "grandchild" {
            loop {
                thread::park();
            }
        }
        let stdin = io::stdin();
        let mut input = stdin.lock();
        let mut settings = String::new();
        input.read_line(&mut settings).unwrap();
        assert!(
            settings.ends_with('\n') && !settings.trim().is_empty(),
            "settings line was missing"
        );
        if mode == "early" {
            println!("last stdout words");
            io::stdout().write_all(b"non-UTF-8: \xff\n").unwrap();
            eprintln!("last stderr words");
            std::process::exit(7);
        }
        if mode == "timeout" {
            input.read_to_string(&mut String::new()).unwrap();
            return;
        }
        if mode == "wrong" {
            println!("{STARTED}http://example.com:11471/");
            input.read_to_string(&mut String::new()).unwrap();
            return;
        }

        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let mut descendant = if mode == "inherit" {
            let mut launch = launch_helper("grandchild", "http://allowed", None, WAIT);
            let child = launch
                .command
                .stdin(Stdio::null())
                .stdout(Stdio::inherit())
                .stderr(Stdio::inherit())
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .unwrap();
            fs::write(env::var_os(MARKER).unwrap(), child.id().to_string()).unwrap();
            Some(child)
        } else {
            None
        };
        if mode == "inherit" {
            // The descendant's test harness can write to the same pipe.
            io::stdout()
                .write_all(format!("\n{STARTED}http://127.0.0.1:{port}\n").as_bytes())
                .unwrap();
        } else {
            print!("EngineFS server ");
            io::stdout().flush().unwrap();
            thread::sleep(Duration::from_millis(20));
            println!("started at http://127.0.0.1:{port}");
        }
        println!("{STARTED}http://example.com:11471/");
        io::stdout().flush().unwrap();
        if mode == "exit" || mode == "inherit" {
            let _connection = listener.accept().unwrap();
            eprintln!("last words after readiness");
            if let Some(child) = descendant.as_mut() {
                assert!(child.try_wait().unwrap().is_none());
            }
            std::process::exit(9);
        }
        let mut extra = String::new();
        input.read_to_string(&mut extra).unwrap();
        assert!(extra.is_empty());
        if let Some(file) = env::var_os(MARKER) {
            fs::write(file, settings).unwrap();
        }
    }

    fn fixture(
        make: impl Fn(Option<String>) -> Result<Launch, String> + Send + 'static,
    ) -> (StreamingServer, Receiver<()>) {
        let (notify, signalled) = flume::unbounded();
        (
            StreamingServer::with_launch(
                move || {
                    let _ = notify.send(());
                },
                make,
            ),
            signalled,
        )
    }

    fn server(mode: &'static str, marker: Option<PathBuf>) -> (StreamingServer, Receiver<()>) {
        fixture(move |page| Ok(launch_helper(mode, &page.unwrap(), marker.as_deref(), WAIT)))
    }

    fn next(server: &StreamingServer, signal: &Receiver<()>) -> ServerEvent {
        signal
            .recv_timeout(WAIT)
            .expect("streaming server notification");
        server
            .events()
            .next()
            .expect("event was queued before notify")
    }

    fn ready(server: &StreamingServer, signal: &Receiver<()>) -> (String, u16) {
        let event = next(server, signal);
        let ServerEvent::Ready(address) = event else {
            panic!("expected readiness, received {:?}", event);
        };
        let port = Url::parse(&address).unwrap().port().unwrap();
        assert_eq!(address, format!("http://127.0.0.1:{port}/"));
        (address, port)
    }

    fn failure(server: &StreamingServer, signal: &Receiver<()>) -> String {
        let event = next(server, signal);
        let ServerEvent::Failed(reason) = event else {
            panic!("expected failure, received {:?}", event);
        };
        reason
    }

    #[test]
    fn recognizes_split_readiness_and_ignores_later_lines_and_starts() {
        let (server, signal) = server("ready", None);
        server.start(Some("http://allowed".into()));
        server.start(None);
        ready(&server, &signal);
        server.start(None);
        assert_eq!(
            signal.recv_timeout(Duration::from_millis(100)),
            Err(flume::RecvTimeoutError::Timeout)
        );
        assert!(server.events().next().is_none());
    }

    #[test]
    fn rejects_remote_readiness() {
        let (server, signal) = server("wrong", None);
        server.start(Some("http://allowed".into()));
        let error = failure(&server, &signal);
        assert!(error.contains("invalid address"), "{}", error);
        assert!(error.contains("Recent server output:"));
        assert!(!error.contains("example.com"));
    }

    #[test]
    fn reports_exit_before_ready_with_last_words_and_status() {
        let (server, signal) = server("early", None);
        server.start(Some("http://allowed".into()));
        let error = failure(&server, &signal);
        for line in [
            "Exit status: exit code: 7",
            "Recent server output:",
            "last stdout words",
            "last stderr words",
            "non-UTF-8: �",
        ] {
            assert!(error.contains(line), "{}", error);
        }
    }

    #[test]
    fn reports_exit_after_ready_with_last_words_and_status() {
        let (server, signal) = server("exit", None);
        server.start(Some("http://allowed".into()));
        let (_, port) = ready(&server, &signal);
        let _connection = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let error = failure(&server, &signal);
        assert!(
            error.contains("ended") && error.contains("Exit status: exit code: 9"),
            "{}",
            error
        );
        assert!(error.contains("last words after readiness"));
    }

    #[test]
    fn retries_after_startup_timeout_with_a_new_page() {
        let (server, signal) = fixture(|page| {
            let page = page.unwrap();
            let (mode, timeout) = if page.ends_with("/timeout") {
                ("timeout", Duration::from_millis(100))
            } else {
                ("ready", WAIT)
            };
            Ok(launch_helper(mode, &page, None, timeout))
        });
        server.start(Some("http://allowed/timeout".into()));
        assert!(failure(&server, &signal).contains("did not become ready in time"));
        server.start(Some("http://allowed/retry".into()));
        ready(&server, &signal);
    }

    #[test]
    fn reports_missing_program() {
        let missing = Marker::new();
        let path = missing.0.clone();
        let (server, signal) = fixture(move |_| {
            let mut launch = launch_helper("ready", "http://allowed", None, WAIT);
            launch.command = Command::new(&path);
            Ok(launch)
        });
        server.start(None);
        assert!(failure(&server, &signal).contains("Could not start the streaming server"));
    }

    #[test]
    fn closes_settings_input_and_releases_port_on_drop() {
        let marker = Marker::new();
        let marker_path = marker.0.clone();
        let (send_settings, expected_settings) = flume::unbounded();
        let (server, signal) = fixture(move |page| {
            let launch = launch_helper("ready", &page.unwrap(), Some(&marker_path), WAIT);
            send_settings.send(launch.settings.line()).unwrap();
            Ok(launch)
        });
        server.start(Some("http://allowed/receipt".into()));
        let (_, port) = ready(&server, &signal);
        let settings = expected_settings.try_recv().unwrap();
        assert!(!marker.0.exists());
        assert!(TcpListener::bind(("127.0.0.1", port)).is_err());
        drop(server);
        let deadline = Instant::now() + WAIT;
        loop {
            if TcpListener::bind(("127.0.0.1", port)).is_ok() {
                let contents = fs::read_to_string(&marker.0).unwrap();
                assert!(contents == settings, "server received different settings");
                break;
            }
            assert!(
                Instant::now() < deadline,
                "server did not close stdin and release its port"
            );
            thread::sleep(Duration::from_millis(10));
        }
    }

    #[test]
    fn kills_the_descendant_that_inherited_output_before_reporting_failure() {
        let marker = Marker::new();
        let (server, signal) = server("inherit", Some(marker.0.clone()));
        server.start(Some("http://allowed".into()));
        let (_, port) = ready(&server, &signal);
        let pid = fs::read_to_string(&marker.0).unwrap().parse().unwrap();
        let process = unsafe { OpenProcess(SYNCHRONIZE, 0, pid) };
        assert!(!process.is_null(), "{}", io::Error::last_os_error());
        let process = unsafe { OwnedHandle::from_raw_handle(process.cast()) };
        let _connection = TcpStream::connect(("127.0.0.1", port)).unwrap();
        assert!(failure(&server, &signal).contains("last words after readiness"));
        assert_eq!(
            unsafe { WaitForSingleObject(process.as_raw_handle().cast(), 0) },
            WAIT_OBJECT_0
        );
    }

    #[test]
    fn validates_the_entire_readiness_address() {
        for (address, normalized) in [
            ("http://127.0.4.2:8080", "http://127.0.4.2:8080/"),
            ("http://[::1]:3000/", "http://[::1]:3000/"),
            ("http://localhost:80", "http://localhost/"),
        ] {
            assert_eq!(ready_url(address).unwrap().as_str(), normalized);
        }
        for address in [
            "https://localhost:80/",
            "http://localhost",
            "http://localhost:0/",
            "http://localhost:65536/",
            "http://@localhost:80/",
            "http://u:p@localhost:80/",
            "http://localhost:80/foo",
            "http://localhost:80/foo/..",
            "http://localhost:80/?q",
            "http://localhost:80/#",
            "http://example.com:80/",
            "http://192.0.2.1:80/",
            "http://[::2]:80/",
            "http:localhost:80",
            "http://localhost:80//",
            "http://localhost:80/ ",
            "http://localhost:/",
            "http://localhost:+80/",
        ] {
            assert!(ready_url(address).is_none(), "{}", address);
        }
    }

    #[test]
    fn bounds_lines_and_omits_secrets_in_diagnostics() {
        let mut bytes = vec![b'x'; LINE_LIMIT * 3];
        bytes.extend_from_slice(b"\r\nok\r\n\nlast\xff");
        let mut reader = BufReader::with_capacity(5, bytes.as_slice());
        let mut line = Vec::new();
        assert_eq!(read_line(&mut reader, &mut line).unwrap(), Some(true));
        assert_eq!(line.len(), LINE_LIMIT);
        assert_eq!(read_line(&mut reader, &mut line).unwrap(), Some(false));
        assert_eq!(line, b"ok");
        assert_eq!(read_line(&mut reader, &mut line).unwrap(), Some(false));
        assert!(line.is_empty());
        assert_eq!(read_line(&mut reader, &mut line).unwrap(), Some(false));
        assert_eq!(String::from_utf8_lossy(&line), "last�");
        assert_eq!(read_line(&mut reader, &mut line).unwrap(), None);
        assert_eq!(
            diagnostic(
                "problem with https://example.com/?key=secret here",
                "",
                false
            ),
            "problem with [address omitted] here"
        );
        assert_eq!(
            diagnostic("settings line", "settings line\n", false),
            "[server settings omitted]"
        );
        assert!(diagnostic(&"�".repeat(LINE_LIMIT), "", false).len() <= LINE_LIMIT);
    }
}
