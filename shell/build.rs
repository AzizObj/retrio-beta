//! Embeds the Windows resources and stages the bundled mpv runtime.

use std::{env, error::Error, fs, io, path::Path, process::ExitCode};

const ICON: &str = "images/retrio.ico";
const SPLASH: &str = "images/retrio-splash.png";
const MANIFEST: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <dependency><dependentAssembly>
    <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0"
      processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*" />
  </dependentAssembly></dependency>
  <application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings>
    <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
    <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness>
  </windowsSettings></application>
</assembly>"#;

fn main() -> ExitCode {
    match build() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("Could not build Retrio: {error}");
            ExitCode::FAILURE
        }
    }
}

fn build() -> Result<(), Box<dyn Error>> {
    let target = env::var("TARGET")?;
    let (archive, library) = match target.as_str() {
        "x86_64-pc-windows-msvc" => ("libmpv-2_x64.zip", "mpv-x64"),
        "aarch64-pc-windows-msvc" => ("libmpv-2_arm64.zip", "mpv-arm64"),
        _ => {
            return Err(
                format!("Unsupported target {target}. Use Windows MSVC x64 or ARM64.").into(),
            )
        }
    };
    for input in ["build.rs", ICON, SPLASH, archive] {
        println!("cargo:rerun-if-changed={input}");
    }

    winres::WindowsResource::new()
        .set_manifest(MANIFEST)
        .set("FileDescription", "Retrio")
        .set("ProductName", "Retrio")
        .set("OriginalFilename", "Retrio.exe")
        // The licence of Stremio asks for this notice: it must stay.
        .set(
            "LegalCopyright",
            "Retrio. Based on Stremio, © Smart Code OOD",
        )
        .set_icon_with_id(ICON, "MAINICON")
        .append_rc_content(&format!("SPLASHIMAGE IMAGE \"{SPLASH}\""))
        .compile()?;

    let staging = tempfile_path()?;
    zip_extract::extract(fs::File::open(archive)?, &staging, true)?;
    publish(&staging, Path::new("."))?;
    println!("cargo:rustc-link-search=native={library}");
    println!("cargo:rustc-link-arg=/LIBPATH:.\\{library}");
    Ok(())
}

fn tempfile_path() -> Result<std::path::PathBuf, Box<dyn Error>> {
    let out = std::path::PathBuf::from(env::var_os("OUT_DIR").ok_or("Missing Cargo OUT_DIR")?);
    let staging = out.join("mpv-extract");
    // A fresh directory keeps the previous archive's files out of this extraction.
    if staging.exists() {
        fs::remove_dir_all(&staging)?;
    }
    Ok(staging)
}

fn publish(source: &Path, destination: &Path) -> io::Result<()> {
    for entry in source.read_dir()? {
        let entry = entry?;
        let from = entry.path();
        let to = destination.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            fs::create_dir_all(&to)?;
            publish(&from, &to)?;
        } else {
            // A copy, as a rename fails when Cargo's target folder is on another drive.
            if !same_contents(&from, &to)? {
                fs::copy(&from, &to)?;
            }
            fs::remove_file(from)?;
        }
    }
    fs::remove_dir(source)
}

fn same_contents(from: &Path, to: &Path) -> io::Result<bool> {
    use io::{BufRead, BufReader};
    let existing = match fs::File::open(to) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(error),
    };
    let mut old = BufReader::new(existing);
    let mut new = BufReader::new(fs::File::open(from)?);
    loop {
        let bytes = new.fill_buf()?;
        if old.fill_buf()? != bytes {
            return Ok(false);
        }
        let read = bytes.len();
        if read == 0 {
            return Ok(true);
        }
        old.consume(read);
        new.consume(read);
    }
}
