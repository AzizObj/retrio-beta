//! Elects one local app instance and forwards commands through a named pipe.

use std::{
    fs::File,
    io::{self, Read, Write},
    mem,
    os::windows::{
        ffi::OsStrExt,
        io::{AsRawHandle, FromRawHandle},
    },
    path::Path,
    ptr::null_mut,
    thread,
    time::Duration,
};
use winapi::{
    shared::winerror::{
        ERROR_ACCESS_DENIED, ERROR_BROKEN_PIPE, ERROR_FILE_NOT_FOUND, ERROR_INVALID_NAME,
        ERROR_NO_DATA, ERROR_PIPE_BUSY, ERROR_PIPE_CONNECTED,
    },
    um::{
        fileapi::{CreateFileW, FlushFileBuffers, OPEN_EXISTING},
        handleapi::INVALID_HANDLE_VALUE,
        namedpipeapi::{ConnectNamedPipe, CreateNamedPipeW, PeekNamedPipe},
        winbase::{
            FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_INBOUND, PIPE_READMODE_BYTE,
            PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT,
        },
        winnt::{GENERIC_WRITE, HANDLE},
    },
};

const LIMIT: usize = 64 * 1024;
/// A copy that runs takes a command at once.
const PATIENCE: Duration = Duration::from_secs(5);

pub enum SingleInstance {
    Forwarded,
    Primary(Listener),
    /// Another copy runs, and this one can't reach it.
    Taken,
    Unavailable(io::Error),
}

pub struct Listener {
    name: Vec<u16>,
    pipe: File,
}

pub fn acquire(path: &Path, command: &[u8], attempts: u32, delay: Duration) -> SingleInstance {
    acquire_within(path, command, attempts, delay, PATIENCE)
}

fn acquire_within(
    path: &Path,
    command: &[u8],
    attempts: u32,
    delay: Duration,
    patience: Duration,
) -> SingleInstance {
    let name = match pipe_name(path) {
        Ok(name) => name,
        Err(error) => return SingleInstance::Unavailable(error),
    };
    for attempt in 0..attempts {
        match open_pipe(&name) {
            Ok(pipe) => {
                match forward_within(pipe, command, patience) {
                    Ok(()) => return SingleInstance::Forwarded,
                    Err(error) if error.kind() == io::ErrorKind::TimedOut => {
                        return SingleInstance::Taken
                    }
                    // The owner closed in the middle of it, so this copy may be the first now.
                    Err(error) => eprintln!("The other copy did not take the command: {error}"),
                }
            }
            Err(error) if matches!(code(&error), ERROR_FILE_NOT_FOUND | ERROR_PIPE_BUSY) => {}
            Err(error) if code(&error) == ERROR_ACCESS_DENIED => return SingleInstance::Taken,
            Err(error) => return SingleInstance::Unavailable(error),
        }
        match create_pipe(&name, true) {
            Ok(pipe) => return SingleInstance::Primary(Listener { name, pipe }),
            Err(error) if code(&error) == ERROR_ACCESS_DENIED => {
                if attempt + 1 < attempts {
                    thread::sleep(delay);
                }
            }
            Err(error) => return SingleInstance::Unavailable(error),
        }
    }
    SingleInstance::Taken
}

impl Listener {
    #[allow(
        clippy::should_implement_trait,
        reason = "The app API uses a blocking Result"
    )]
    pub fn next(&mut self) -> io::Result<Vec<u8>> {
        let connected = connect(&self.pipe);
        let replacement = create_pipe(&self.name, false)?;
        let mut pipe = mem::replace(&mut self.pipe, replacement);
        let mut command = Vec::new();
        if connected? {
            (&mut pipe).take(LIMIT as u64).read_to_end(&mut command)?;
            if command.len() == LIMIT {
                wait_for_close_or_excess(&pipe)?;
            }
        }
        Ok(command)
    }
}

fn pipe_name(path: &Path) -> io::Result<Vec<u16>> {
    const PREFIX: &str = r"\\.\pipe\";
    let mut name: Vec<_> = path
        .as_os_str()
        .encode_wide()
        .map(|unit| {
            if unit == b'/' as u16 {
                b'\\' as u16
            } else {
                unit
            }
        })
        .collect();
    if name.len() <= PREFIX.len()
        || !name.iter().zip(PREFIX.bytes()).all(|(&unit, expected)| {
            unit == u16::from(expected) || unit == u16::from(expected.to_ascii_uppercase())
        })
        || name[PREFIX.len()..]
            .iter()
            .any(|&unit| unit == 0 || unit == b'\\' as u16)
    {
        return Err(io::Error::from_raw_os_error(ERROR_INVALID_NAME as i32));
    }
    name.push(0);
    Ok(name)
}

fn open_pipe(name: &[u16]) -> io::Result<File> {
    let handle = unsafe {
        CreateFileW(
            name.as_ptr(),
            GENERIC_WRITE,
            0,
            null_mut(),
            OPEN_EXISTING,
            0,
            null_mut(),
        )
    };
    pipe_file(handle)
}

fn create_pipe(name: &[u16], first: bool) -> io::Result<File> {
    let mode = PIPE_ACCESS_INBOUND
        | if first {
            FILE_FLAG_FIRST_PIPE_INSTANCE
        } else {
            0
        };
    let handle = unsafe {
        CreateNamedPipeW(
            name.as_ptr(),
            mode,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
            PIPE_UNLIMITED_INSTANCES,
            0,
            4096,
            0,
            null_mut(),
        )
    };
    pipe_file(handle)
}

fn pipe_file(handle: HANDLE) -> io::Result<File> {
    if handle == INVALID_HANDLE_VALUE {
        return Err(io::Error::last_os_error());
    }
    Ok(unsafe { File::from_raw_handle(handle.cast()) })
}

fn connect(pipe: &File) -> io::Result<bool> {
    if unsafe { ConnectNamedPipe(pipe.as_raw_handle().cast(), null_mut()) } != 0 {
        return Ok(true);
    }
    let error = io::Error::last_os_error();
    match code(&error) {
        ERROR_PIPE_CONNECTED => Ok(true),
        ERROR_NO_DATA | ERROR_BROKEN_PIPE => Ok(false),
        _ => Err(error),
    }
}

/// A copy that hangs reads nothing, and a write to it would wait forever.
fn forward_within(pipe: File, command: &[u8], patience: Duration) -> io::Result<()> {
    let command = command.to_vec();
    let (tell, told) = flume::bounded(1);
    thread::spawn(move || tell.send(forward(pipe, &command)).ok());
    told.recv_timeout(patience)
        .unwrap_or_else(|_| Err(io::ErrorKind::TimedOut.into()))
}

fn forward(mut pipe: File, command: &[u8]) -> io::Result<()> {
    pipe.write_all(&command[..command.len().min(LIMIT)])?;
    // A successful write alone can leave bytes in the pipe buffer.
    if unsafe { FlushFileBuffers(pipe.as_raw_handle().cast()) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

fn wait_for_close_or_excess(pipe: &File) -> io::Result<()> {
    // At the size limit, let a flushing sender close before discarding the server handle.
    loop {
        let mut available = 0;
        let peeked = unsafe {
            PeekNamedPipe(
                pipe.as_raw_handle().cast(),
                null_mut(),
                0,
                null_mut(),
                &mut available,
                null_mut(),
            )
        };
        if peeked == 0 {
            let error = io::Error::last_os_error();
            return match code(&error) {
                ERROR_BROKEN_PIPE | ERROR_NO_DATA => Ok(()),
                _ => Err(error),
            };
        }
        if available != 0 {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(1));
    }
}

fn code(error: &io::Error) -> u32 {
    error.raw_os_error().unwrap_or(0) as u32
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        path::PathBuf,
        sync::{mpsc, Arc, Barrier},
        time::Instant,
    };

    const WAIT: Duration = Duration::from_secs(5);

    fn name(test: &str) -> PathBuf {
        PathBuf::from(format!(
            "//./pipe/shell-clean.{}.{test}",
            std::process::id()
        ))
    }

    fn primary(path: &Path) -> Listener {
        match acquire(path, b"", 1, Duration::ZERO) {
            SingleInstance::Primary(listener) => listener,
            SingleInstance::Taken => panic!("another copy has the pipe"),
            SingleInstance::Unavailable(error) => panic!("could not create primary: {}", error),
            SingleInstance::Forwarded => panic!("expected a new primary"),
        }
    }

    fn receive(mut listener: Listener, count: usize) -> Vec<Vec<u8>> {
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || {
            let commands = (0..count)
                .map(|_| listener.next())
                .collect::<io::Result<Vec<_>>>();
            let _ = tx.send(commands);
        });
        rx.recv_timeout(WAIT).unwrap().unwrap()
    }

    #[test]
    fn forwards_only_after_the_primary_reads() {
        let path = name("forward");
        let listener = primary(&path);
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || {
            let answer = acquire(&path, b"film.mkv", 1, Duration::ZERO);
            tx.send(answer).unwrap();
        });
        assert!(matches!(
            rx.recv_timeout(Duration::from_millis(100)),
            Err(mpsc::RecvTimeoutError::Timeout)
        ));
        assert_eq!(receive(listener, 1), [b"film.mkv".to_vec()]);
        assert!(matches!(
            rx.recv_timeout(WAIT).unwrap(),
            SingleInstance::Forwarded
        ));
    }

    #[test]
    fn does_not_wait_forever_for_a_copy_that_hangs() {
        let path = name("hangs");
        let _listener = primary(&path);
        let start = Instant::now();
        let result = acquire_within(
            &path,
            &vec![b'x'; LIMIT],
            3,
            Duration::ZERO,
            Duration::from_millis(200),
        );
        assert!(matches!(result, SingleInstance::Taken));
        assert!(start.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn forwards_empty_and_truncates_long_commands() {
        let path = name("limits");
        let listener = primary(&path);
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || {
            for command in [&[][..], &vec![b'x'; LIMIT + 1]] {
                tx.send(acquire(&path, command, 100, Duration::from_millis(10)))
                    .unwrap();
            }
        });
        assert_eq!(receive(listener, 2), [Vec::new(), vec![b'x'; LIMIT]]);
        for _ in 0..2 {
            assert!(matches!(
                rx.recv_timeout(WAIT).unwrap(),
                SingleInstance::Forwarded
            ));
        }
    }

    #[test]
    fn drops_excess_from_a_raw_client() {
        let path = name("raw-oversize");
        let listener = primary(&path);
        let mut client = open_pipe(&pipe_name(&path).unwrap()).unwrap();
        let (release, hold) = mpsc::channel();
        let writer = thread::spawn(move || {
            let _ = client.write_all(&vec![b'x'; LIMIT + 1]);
            let _ = hold.recv_timeout(WAIT);
        });
        assert_eq!(receive(listener, 1), [vec![b'x'; LIMIT]]);
        release.send(()).unwrap();
        writer.join().unwrap();
    }

    #[test]
    fn waits_for_an_owner_that_leaves() {
        let path = name("leaves");
        let listener = primary(&path);
        let client = open_pipe(&pipe_name(&path).unwrap()).unwrap();
        let start = Instant::now();
        let owner = thread::spawn(move || {
            thread::sleep(Duration::from_millis(150));
            drop(listener);
            drop(client);
        });
        let result = acquire(&path, b"", 50, Duration::from_millis(20));
        assert!(start.elapsed() >= Duration::from_millis(150));
        assert!(matches!(result, SingleInstance::Primary(_)));
        owner.join().unwrap();
    }

    #[test]
    fn gives_up_on_a_busy_owner_after_three_attempts() {
        let path = name("busy");
        let _listener = primary(&path);
        let _client = open_pipe(&pipe_name(&path).unwrap()).unwrap();
        let start = Instant::now();
        let result = acquire(&path, b"", 3, Duration::from_millis(50));
        assert!(matches!(result, SingleInstance::Taken));
        assert!(start.elapsed() >= Duration::from_millis(100));
        assert!(start.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn invalid_path_fails_without_waiting() {
        let start = Instant::now();
        let result = acquire(Path::new("not-a-pipe"), b"", 3, Duration::from_secs(1));
        assert!(
            matches!(result, SingleInstance::Unavailable(error) if code(&error) == ERROR_INVALID_NAME)
        );
        assert!(start.elapsed() < Duration::from_secs(1));
    }

    #[test]
    fn eight_simultaneous_copies_elect_one_primary() {
        let path = name("simultaneous");
        let ready = Arc::new(Barrier::new(8));
        let (tx, rx) = mpsc::channel();
        for id in 0..8u8 {
            let (path, ready, tx) = (path.clone(), ready.clone(), tx.clone());
            thread::spawn(move || {
                ready.wait();
                let result = acquire(&path, &[id], 200, Duration::from_millis(10));
                tx.send((id, result)).unwrap();
            });
        }
        let (winner, result) = rx.recv_timeout(WAIT).unwrap();
        let SingleInstance::Primary(listener) = result else {
            panic!("the first copy to return should be primary");
        };
        let mut commands = receive(listener, 7);
        commands.sort_unstable();
        assert_eq!(
            commands,
            (0..8)
                .filter(|id| *id != winner)
                .map(|id| vec![id])
                .collect::<Vec<_>>()
        );
        for _ in 0..7 {
            let (_, result) = rx.recv_timeout(WAIT).unwrap();
            assert!(matches!(result, SingleInstance::Forwarded));
        }
    }
}
