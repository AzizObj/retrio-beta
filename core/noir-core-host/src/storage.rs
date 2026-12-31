use std::{
    collections::BTreeMap,
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};

use serde::de::{DeserializeOwned, IgnoredAny};
use stremio_core::{
    constants::{
        CONTENT_SETTINGS_STORAGE_KEY, DISMISSED_EVENTS_STORAGE_KEY, LIBRARY_RECENT_STORAGE_KEY,
        LIBRARY_STORAGE_KEY, PROFILE_STORAGE_KEY, SCHEMA_VERSION_STORAGE_KEY,
        SEARCH_HISTORY_STORAGE_KEY, STREAMING_SERVER_URLS_STORAGE_KEY, STREAMS_STORAGE_KEY,
        STREAM_PRESETS_STORAGE_KEY,
    },
    runtime::EnvError,
    types::{
        content_settings::ContentSettingsBucket, events::DismissedEventsBucket,
        search_history::SearchHistoryBucket, server_urls::ServerUrlsBucket,
        stream_presets::StreamPresetsBucket, streams::StreamsBucket,
    },
};

type Changes = BTreeMap<String, Option<Vec<u8>>>;

pub(crate) struct Storage {
    folder: PathBuf,
    // Publish migrations only after the migrated buckets have been decoded.
    changes: Mutex<Option<Changes>>,
}

impl Storage {
    pub(crate) fn new(folder: &Path) -> io::Result<Self> {
        fs::create_dir_all(folder)?;
        let folder = folder.canonicalize()?;
        remove_unfinished(&folder)?;
        Ok(Self {
            folder,
            changes: Mutex::new(Some(Changes::new())),
        })
    }

    fn path(&self, key: &str) -> PathBuf {
        self.folder.join(format!("key-{}.json", hex::encode(key)))
    }

    fn disk_file(&self, key: &str) -> io::Result<Option<File>> {
        let path = self.path(key);
        match fs::symlink_metadata(&path) {
            Ok(info) if info.is_file() => File::open(path).map(Some),
            Ok(_) => Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "not a regular file",
            )),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
        }
    }

    pub(crate) fn get<T: DeserializeOwned>(&self, key: &str) -> Result<Option<T>, EnvError> {
        let changes = self.changes.lock().expect("storage lock");
        let value = match changes.as_ref().and_then(|changes| changes.get(key)) {
            Some(Some(bytes)) => serde_json::from_slice(bytes).map(Some),
            Some(None) => return Ok(None),
            None => match self.disk_file(key).map_err(read_error)? {
                Some(file) => serde_json::from_reader(io::BufReader::new(file)).map(Some),
                None => return Ok(None),
            },
        };
        value.map_err(invalid_json)
    }

    pub(crate) fn write(&self, key: String, bytes: Option<Vec<u8>>) -> Result<(), EnvError> {
        let mut changes = self.changes.lock().expect("storage lock");
        if let Some(changes) = changes.as_mut() {
            if bytes.is_none() {
                self.validate_reset(&key)?;
            }
            changes.insert(key, bytes);
            Ok(())
        } else {
            self.write_file(&key, bytes.as_deref()).map_err(write_error)
        }
    }

    fn validate_reset(&self, key: &str) -> Result<(), EnvError> {
        let Some(file) = self.disk_file(key).map_err(read_error)? else {
            return Ok(());
        };
        let file = io::BufReader::new(file);
        // Legacy resets may discard caches, but must not erase unreadable data.
        match key {
            PROFILE_STORAGE_KEY | LIBRARY_RECENT_STORAGE_KEY | LIBRARY_STORAGE_KEY => {
                return Err(EnvError::StorageWriteError(
                    "migration would discard stored profile or library data".to_owned(),
                ));
            }
            STREAMS_STORAGE_KEY => serde_json::from_reader::<_, StreamsBucket>(file).map(drop),
            SEARCH_HISTORY_STORAGE_KEY => {
                serde_json::from_reader::<_, SearchHistoryBucket>(file).map(drop)
            }
            DISMISSED_EVENTS_STORAGE_KEY => {
                serde_json::from_reader::<_, DismissedEventsBucket>(file).map(drop)
            }
            STREAMING_SERVER_URLS_STORAGE_KEY => {
                serde_json::from_reader::<_, ServerUrlsBucket>(file).map(drop)
            }
            STREAM_PRESETS_STORAGE_KEY => {
                serde_json::from_reader::<_, StreamPresetsBucket>(file).map(drop)
            }
            CONTENT_SETTINGS_STORAGE_KEY => {
                serde_json::from_reader::<_, ContentSettingsBucket>(file).map(drop)
            }
            _ => serde_json::from_reader::<_, IgnoredAny>(file).map(drop),
        }
        .map_err(invalid_json)
    }

    pub(crate) fn finish_migration(&self) -> Result<(), EnvError> {
        let mut staged = self.changes.lock().expect("storage lock");
        let mut changes = staged.take().expect("migration runs once");
        let schema = changes.remove(SCHEMA_VERSION_STORAGE_KEY);
        for (key, bytes) in changes {
            self.write_file(&key, bytes.as_deref())
                .map_err(write_error)?;
        }
        if let Some(bytes) = schema {
            self.write_file(SCHEMA_VERSION_STORAGE_KEY, bytes.as_deref())
                .map_err(write_error)?;
        }
        Ok(())
    }

    fn write_file(&self, key: &str, bytes: Option<&[u8]>) -> io::Result<()> {
        let path = self.path(key);
        match bytes {
            Some(bytes) => self.replace(&path, bytes),
            None => match fs::remove_file(path) {
                Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
                result => result,
            },
        }
    }

    fn replace(&self, path: &Path, bytes: &[u8]) -> io::Result<()> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let (temporary, mut file) = loop {
            let id = NEXT.fetch_add(1, Ordering::Relaxed);
            let temporary = self
                .folder
                .join(format!("write-{}-{id}.tmp", std::process::id()));
            match OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temporary)
            {
                Ok(file) => break (temporary, file),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(error),
            }
        };
        let written = file.write_all(bytes).and_then(|_| file.sync_all());
        drop(file);
        let result = written.and_then(|_| fs::rename(&temporary, path));
        if result.is_err() {
            let _ = fs::remove_file(temporary);
        }
        result
    }
}

/// A device that loses its power in the middle of a save leaves the new file behind.
fn remove_unfinished(folder: &Path) -> io::Result<()> {
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with("write-") && name.ends_with(".tmp") {
            fs::remove_file(entry.path())?;
        }
    }
    Ok(())
}

fn invalid_json(error: serde_json::Error) -> EnvError {
    EnvError::StorageReadError(format!(
        "invalid stored JSON at line {}, column {}",
        error.line(),
        error.column()
    ))
}

fn read_error(error: io::Error) -> EnvError {
    EnvError::StorageReadError(format!("file read failed ({})", error.kind()))
}

fn write_error(error: io::Error) -> EnvError {
    EnvError::StorageWriteError(format!("file update failed ({})", error.kind()))
}
