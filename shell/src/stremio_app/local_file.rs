//! Videos and subtitles that are files of this computer.

use std::path::PathBuf;
use url::Url;

/// The file behind an address, when it is on a drive of this computer. A file on another computer is not: Windows
/// would hand that computer the name of the person and a proof of the password.
pub fn path(address: &str) -> Option<PathBuf> {
    match Url::parse(address).ok()? {
        url if url.scheme() == "file" && url.host().is_none() => url.to_file_path().ok(),
        // The drive of a Windows path looks like a scheme of one letter.
        url if url.scheme().len() == 1 => Some(PathBuf::from(address)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::path;
    use std::path::Path;

    #[test]
    fn finds_the_file_on_a_drive() {
        for address in ["file:///C:/My%20Films/a.mkv", r"C:\My Films\a.mkv"] {
            assert_eq!(
                path(address).as_deref(),
                Some(Path::new(r"C:\My Films\a.mkv")),
                "{address}"
            );
        }
    }

    #[test]
    fn never_goes_to_another_computer() {
        for address in [
            "file://server/share/a.mkv",
            "file:////server/share/a.mkv",
            r"\\server\share\a.mkv",
            "//server/share/a.mkv",
            "smb://server/share/a.mkv",
            "https://example.com/a.mkv",
            "a.mkv",
            "",
        ] {
            assert_eq!(path(address), None, "{address}");
        }
    }
}
