//! Looks for a newer version and downloads its setup. Only what was signed with one of our keys is ever used.
//!
//! A copy of the app that is out there reads the next version the way it is written here, so this can only grow: a new
//! field has to be one that an older copy may leave out.

use super::{folders, signature};
use anyhow::{bail, Context};
use reqwest::blocking::{self, Response};
use semver::Version;
use serde::{de::Error, Deserialize, Deserializer};
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};
use url::Url;

/// A setup is much smaller. A server that never stops sending must not fill the disk.
const MAX_SIZE: u64 = 1024 * 1024 * 1024;
const MAX_DESCRIPTION: u64 = 64 * 1024;
/// The film goes first, so between two pieces the download asks whether it may go on.
const PIECE: usize = 256 * 1024;

#[derive(Debug)]
pub struct Update {
    pub version: Version,
    /// The setup, on this computer.
    pub file: PathBuf,
}

/// Where to look, and whom to believe. Each may have a spare, for the day that the first one is lost.
pub struct Source {
    pub endpoints: Vec<Url>,
    pub keys: Vec<String>,
    /// Takes any version, to try the setup.
    pub is_forced: bool,
}

/// What `setup/sign-update.js` writes for every version. The text is signed as it stands, so whatever is added to it later
/// is signed too.
#[derive(Debug, Deserialize)]
struct Signed {
    release: String,
    signature: String,
}

#[derive(Debug, Deserialize)]
struct Release {
    #[serde(deserialize_with = "version")]
    version: Version,
    /// Beside the description when it is only a name.
    url: String,
    sha256: String,
    /// How many of a hundred computers get it, so that a mistake does not reach everybody on the first day.
    #[serde(default = "everybody")]
    share: u32,
    /// The oldest build of Windows that it runs on. Without this, its setup would close the app and then refuse.
    #[serde(default)]
    windows: u32,
}

impl Release {
    fn is_after(&self, other: &Self) -> bool {
        (&self.version, self.share) > (&other.version, other.share)
    }
}

fn version<'de, D: Deserializer<'de>>(from: D) -> Result<Version, D::Error> {
    let text = String::deserialize(from)?;
    Version::parse(&text).map_err(D::Error::custom)
}

const fn everybody() -> u32 {
    100
}

struct Found {
    release: Release,
    address: Url,
}

/// Nothing when this version is the newest one. `wait` is called while the setup comes, and returns when it may go on.
pub fn find(source: &Source, wait: &dyn Fn()) -> anyhow::Result<Option<Update>> {
    let Found { release, address } = newest(source)?;
    let folder = folders::data()
        .context("no folder for the setup")?
        .join("update");
    if !source.is_forced && !is_for_this_computer(&release) {
        // The setup that brought this version is not needed any more.
        fs::remove_dir_all(folder).ok();
        return Ok(None);
    }
    let file = keep(&folder, &release, &address, wait)?;
    Ok(Some(Update {
        version: release.version,
        file,
    }))
}

/// The newest version that any of the servers knows. One that stands still, or was taken over, cannot hide it.
fn newest(source: &Source) -> anyhow::Result<Found> {
    let mut newest: Option<Found> = None;
    let mut problem = None;
    for endpoint in &source.endpoints {
        match read(endpoint, &source.keys) {
            Ok(found)
                if newest
                    .as_ref()
                    .is_none_or(|newest| found.release.is_after(&newest.release)) =>
            {
                newest = Some(found);
            }
            Ok(_) => {}
            Err(error) => problem = Some(error),
        }
    }
    match (newest, problem) {
        (Some(newest), _) => Ok(newest),
        (None, Some(problem)) => Err(problem),
        (None, None) => bail!("there is no server to ask"),
    }
}

fn read(endpoint: &Url, keys: &[String]) -> anyhow::Result<Found> {
    let mut text = String::new();
    get(endpoint)?
        .take(MAX_DESCRIPTION)
        .read_to_string(&mut text)?;
    let signed: Signed = serde_json::from_str(&text)?;
    if !keys
        .iter()
        .any(|key| signature::is_valid(key, signed.release.as_bytes(), &signed.signature))
    {
        bail!("the newest version has no valid signature");
    }
    let release: Release = serde_json::from_str(&signed.release)?;
    let address = endpoint.join(&release.url)?;
    Ok(Found { release, address })
}

fn is_for_this_computer(release: &Release) -> bool {
    is_newer(&release.version)
        && windows_build().is_none_or(|build| build >= release.windows)
        && place(&this_computer(), &release.version) < release.share
}

fn is_newer(version: &Version) -> bool {
    Version::parse(env!("CARGO_PKG_VERSION")).is_ok_and(|current| *version > current)
}

fn windows_build() -> Option<u32> {
    let version = winreg::RegKey::predef(winreg::enums::HKEY_LOCAL_MACHINE)
        .open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion")
        .ok()?;
    let build: String = version.get_value("CurrentBuildNumber").ok()?;
    build.parse().ok()
}

/// Never leaves the computer.
fn this_computer() -> String {
    ["COMPUTERNAME", "USERNAME"]
        .map(|name| env::var(name).unwrap_or_default())
        .join("\n")
}

/// The place of a computer among a hundred. It stays the same for one version, and is another one for the next, so the
/// same people are not always the first.
fn place(computer: &str, version: &Version) -> u32 {
    let hash = Sha256::digest(format!("{computer}\n{version}"));
    u32::from_be_bytes([hash[0], hash[1], hash[2], hash[3]]) % 100
}

fn get(url: &Url) -> anyhow::Result<Response> {
    Ok(blocking::get(url.clone())?.error_for_status()?)
}

/// The setup of this version in the folder, which holds nothing else. Whoever does not want it today does not download it
/// again tomorrow.
fn keep(
    folder: &Path,
    release: &Release,
    address: &Url,
    wait: &dyn Fn(),
) -> anyhow::Result<PathBuf> {
    let wanted = release.sha256.to_ascii_lowercase();
    let file = folder.join(format!("setup-{}.exe", release.version));
    fs::create_dir_all(folder).context("no folder for the setup")?;
    for other in fs::read_dir(folder)?.flatten().map(|entry| entry.path()) {
        if other != file {
            fs::remove_file(&other).ok();
        }
    }
    if hash_of(&file).is_ok_and(|hash| hash == wanted) {
        return Ok(file);
    }
    // Half of one, after a crash, has another hash and comes again.
    if let Err(error) = download(address, &file, &wanted, wait) {
        fs::remove_file(&file).ok();
        return Err(error);
    }
    Ok(file)
}

fn download(address: &Url, path: &Path, wanted: &str, wait: &dyn Fn()) -> anyhow::Result<()> {
    wait();
    let setup = get(address)?.take(MAX_SIZE);
    let mut file = File::create(path).context("no file for the setup")?;
    let hash = copy(setup, &mut file, wait)?;
    if hash != wanted {
        bail!("the setup is not the one that was signed");
    }
    file.sync_all()?;
    Ok(())
}

fn hash_of(path: &Path) -> io::Result<String> {
    copy(File::open(path)?, &mut io::sink(), &|| ())
}

/// Copies everything, and says its hash.
fn copy(mut from: impl Read, to: &mut dyn Write, wait: &dyn Fn()) -> io::Result<String> {
    let mut hash = Sha256::new();
    let mut piece = vec![0; PIECE];
    loop {
        wait();
        let read = match from.read(&mut piece) {
            Ok(0) => return Ok(format!("{:x}", hash.finalize())),
            Ok(read) => read,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        hash.update(&piece[..read]);
        to.write_all(&piece[..read])?;
    }
}

#[cfg(test)]
#[path = "updater_tests.rs"]
mod tests;
