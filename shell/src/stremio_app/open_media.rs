//! Converts external open requests into links or small torrent payloads.

use std::{
    fs::{self, File},
    io::Read,
    path::{self, Path},
};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use url::Url;

use super::texts::text;

const MAX_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Debug, PartialEq)]
pub enum Media {
    Address(String),
    Torrent { name: String, data: String },
}

pub fn to_address(input: String) -> String {
    let bytes = input.as_bytes();
    let drive = matches!(bytes, [letter, b':', ..] if letter.is_ascii_alphabetic());
    if !drive && Url::parse(&input).is_ok() {
        return input;
    }
    if let Some(url) = path::absolute(&input)
        .ok()
        .and_then(|path| Url::from_file_path(path).ok())
    {
        return url.into();
    }
    eprintln!("The path could not be converted to a file URL.");
    input
}

pub fn read(input: &str) -> Result<Media, &'static str> {
    let invalid = || text("This link is not valid.", "هذا الرابط غير صحيح.");
    let url = Url::parse(input).map_err(|_| invalid())?;
    match url.scheme() {
        "stremio" | "magnet" => Ok(Media::Address(input.to_owned())),
        "file" => torrent(&url.to_file_path().map_err(|_| invalid())?),
        _ => Err(text(
            "The app cannot open this kind of link.",
            "لا يمكن للتطبيق فتح هذا النوع من الروابط.",
        )),
    }
}

fn torrent(path: &Path) -> Result<Media, &'static str> {
    let size_error = || {
        text(
            "A torrent file must be between 1 byte and 16 MiB.",
            "يجب أن يكون حجم ملف التورنت بين بايت واحد و16 ميجابايت.",
        )
    };
    let read_error = || {
        text(
            "The torrent file cannot be read.",
            "تعذّرت قراءة ملف التورنت.",
        )
    };
    if fs::metadata(path).is_ok_and(|metadata| metadata.is_dir()) {
        return Err(size_error());
    }
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("torrent"))
    {
        return Err(text(
            "Only torrent files can be opened this way.",
            "يمكن فتح ملفات التورنت فقط بهذه الطريقة.",
        ));
    }
    let file = File::open(path).map_err(|_| read_error())?;
    let metadata = file.metadata().map_err(|_| read_error())?;
    if !metadata.is_file() || !(1..=MAX_BYTES).contains(&metadata.len()) {
        return Err(size_error());
    }
    let mut bytes = Vec::with_capacity(metadata.len() as usize);
    file.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| read_error())?;
    if bytes.is_empty() || bytes.len() as u64 > MAX_BYTES {
        return Err(size_error());
    }
    Ok(Media::Torrent {
        name: path
            .file_name()
            .ok_or_else(read_error)?
            .to_string_lossy()
            .into_owned(),
        data: STANDARD.encode(bytes),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            let path = PathBuf::from(format!("target/open-media-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn url(&self, name: &str) -> String {
            to_address(self.0.join(name).into_os_string().into_string().unwrap())
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn preserves_magnet_and_stremio_links() {
        for address in [
            "MAGNET:?xt=urn:btih:abc&tr=https%3A%2F%2Ftracker.example%2F%3Fx%3D1%26y%3D2",
            "stremio://detail/Film%20Name",
        ] {
            assert_eq!(to_address(address.into()), address);
            assert_eq!(read(address), Ok(Media::Address(address.into())));
        }
    }

    #[test]
    fn converts_relative_and_absolute_paths_with_special_characters() {
        let fixture = Fixture::new();
        let name = "電影 # 100% & friends.ToRrEnT";
        let path = fixture.0.join(name);
        fs::write(&path, b"\xfb\xff").unwrap();
        let url = fixture.url(name);
        assert_eq!(
            url,
            to_address(path::absolute(path).unwrap().to_str().unwrap().into())
        );
        assert!(url.contains("%23") && url.contains("%25"));
        assert_eq!(
            read(&url),
            Ok(Media::Torrent {
                name: name.into(),
                data: "+/8=".into(),
            })
        );
    }

    #[test]
    fn refuses_wrong_links_and_files() {
        let fixture = Fixture::new();
        fs::write(fixture.0.join("film.mkv"), b"film").unwrap();
        fs::create_dir(fixture.0.join("folder.torrent")).unwrap();
        assert_eq!(
            read("relative.torrent"),
            Err(text("This link is not valid.", "هذا الرابط غير صحيح."))
        );
        assert_eq!(
            read("https://example.com"),
            Err(text(
                "The app cannot open this kind of link.",
                "لا يمكن للتطبيق فتح هذا النوع من الروابط.",
            ))
        );
        assert_eq!(
            read(&fixture.url("film.mkv")),
            Err(text(
                "Only torrent files can be opened this way.",
                "يمكن فتح ملفات التورنت فقط بهذه الطريقة.",
            ))
        );
        assert_eq!(
            read(&fixture.url("missing.torrent")),
            Err(text(
                "The torrent file cannot be read.",
                "تعذّرت قراءة ملف التورنت.",
            ))
        );
        assert_eq!(
            read(&fixture.url("folder.torrent")),
            Err(text(
                "A torrent file must be between 1 byte and 16 MiB.",
                "يجب أن يكون حجم ملف التورنت بين بايت واحد و16 ميجابايت.",
            ))
        );
    }

    #[test]
    fn rejects_empty_and_oversized_torrents() {
        let fixture = Fixture::new();
        File::create(fixture.0.join("empty.torrent")).unwrap();
        File::create(fixture.0.join("large.torrent"))
            .unwrap()
            .set_len(MAX_BYTES + 1)
            .unwrap();
        for name in ["empty.torrent", "large.torrent"] {
            assert_eq!(
                read(&fixture.url(name)),
                Err(text(
                    "A torrent file must be between 1 byte and 16 MiB.",
                    "يجب أن يكون حجم ملف التورنت بين بايت واحد و16 ميجابايت.",
                ))
            );
        }
    }
}
