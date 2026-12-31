//! Keys of services that belong to the person. Windows locks them with the account of the person, so a copy of the
//! file opens on no other computer and for nobody else on this one.

use crate::stremio_app::folders;
use anyhow::{bail, Context};
use std::{
    fs, io,
    path::{Path, PathBuf},
    ptr, slice,
};
use winapi::{
    shared::minwindef::BOOL,
    um::{
        dpapi::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN},
        winbase::LocalFree,
        wincrypt::DATA_BLOB,
    },
};

/// Everything that the web UI may keep here.
const NAMES: [&str; 2] = ["mdblist-key", "sync-code"];
const MAX_SIZE: usize = 4096;

/// Nothing, when there is none or Windows does not open it any more.
pub fn read(name: &str) -> Option<String> {
    let path = path(name).ok().filter(|path| path.exists())?;
    match open(&path) {
        Ok(secret) => Some(secret),
        Err(error) => {
            eprintln!("Cannot open the saved {name}: {error:#}");
            None
        }
    }
}

/// Without a secret, the saved one is deleted.
pub fn save(name: &str, secret: Option<&str>) -> anyhow::Result<()> {
    if matches!(secret, Some(secret) if secret.len() > MAX_SIZE) {
        bail!("too long");
    }
    let path = path(name)?;
    match secret {
        Some(secret) => Ok(folders::save(&path, lock(secret.as_bytes())?)?),
        None if path.exists() => Ok(fs::remove_file(&path)?),
        None => Ok(()),
    }
}

fn path(name: &str) -> anyhow::Result<PathBuf> {
    if !NAMES.contains(&name) {
        bail!("unknown name");
    }
    let settings = folders::settings().context("no folder for the settings")?;
    Ok(settings.join("secrets").join(name))
}

fn open(path: &Path) -> anyhow::Result<String> {
    Ok(String::from_utf8(unlock(&fs::read(path)?)?)?)
}

fn lock(data: &[u8]) -> io::Result<Vec<u8>> {
    convert(data, |input, output| unsafe {
        CryptProtectData(
            input,
            ptr::null(),
            ptr::null_mut(),
            ptr::null_mut(),
            ptr::null_mut(),
            CRYPTPROTECT_UI_FORBIDDEN,
            output,
        )
    })
}

fn unlock(data: &[u8]) -> io::Result<Vec<u8>> {
    convert(data, |input, output| unsafe {
        CryptUnprotectData(
            input,
            ptr::null_mut(),
            ptr::null_mut(),
            ptr::null_mut(),
            ptr::null_mut(),
            CRYPTPROTECT_UI_FORBIDDEN,
            output,
        )
    })
}

/// Windows writes the answer to memory of its own, which has to be given back.
fn convert(
    data: &[u8],
    ask: impl FnOnce(*mut DATA_BLOB, *mut DATA_BLOB) -> BOOL,
) -> io::Result<Vec<u8>> {
    let mut input = DATA_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut output = DATA_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };
    if ask(&mut input, &mut output) == 0 {
        return Err(io::Error::last_os_error());
    }
    let answer = unsafe { slice::from_raw_parts(output.pbData, output.cbData as usize) }.to_vec();
    unsafe { LocalFree(output.pbData.cast()) };
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_what_it_locked_and_nothing_else() {
        let locked = lock(b"abc123").unwrap();
        assert!(!locked.windows(6).any(|part| part == b"abc123"));
        assert_eq!(unlock(&locked).unwrap(), b"abc123");

        let mut damaged = locked;
        *damaged.last_mut().unwrap() ^= 1;
        assert!(unlock(&damaged).is_err());
        assert!(unlock(b"").is_err());
    }

    #[test]
    fn keeps_only_what_it_knows() {
        for name in ["", "other", "../mdblist-key", r"..\volume.txt"] {
            assert!(save(name, Some("abc")).is_err(), "{}", name);
            assert!(read(name).is_none(), "{}", name);
        }
        assert!(save("mdblist-key", Some(&"a".repeat(MAX_SIZE + 1))).is_err());
    }
}
