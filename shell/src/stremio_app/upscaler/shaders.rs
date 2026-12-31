//! The shader files. They are inside the app, and mpv reads them from a folder.

use crate::stremio_app::folders;
use anyhow::{bail, Context};
use std::{fs, path::PathBuf};

pub struct Shader {
    name: &'static str,
    pub source: &'static str,
}

macro_rules! shader {
    ($name:literal) => {
        Shader {
            name: $name,
            source: include_str!(concat!("shaders/", $name, ".glsl")),
        }
    };
}

pub const ART_CNN: Shader = shader!("ArtCNN_C4F16_DS");
pub const CLAMP_HIGHLIGHTS: Shader = shader!("Anime4K_Clamp_Highlights");
pub const RESTORE: Shader = shader!("Anime4K_Restore_CNN_VL");
pub const RESTORE_LIGHT: Shader = shader!("Anime4K_Restore_CNN_M");
pub const UPSCALE: Shader = shader!("Anime4K_Upscale_CNN_x2_VL");
pub const UPSCALE_LIGHT: Shader = shader!("Anime4K_Upscale_CNN_x2_M");
pub const DOWNSCALE_X2: Shader = shader!("Anime4K_AutoDownscalePre_x2");
pub const DOWNSCALE_X4: Shader = shader!("Anime4K_AutoDownscalePre_x4");

/// A folder of the app on this computer.
pub fn folder(name: &str) -> anyhow::Result<PathBuf> {
    let app = folders::data().context("no folder for data")?.to_path_buf();
    #[cfg(test)]
    let app = std::env::var_os("LAB_FOLDER").map_or(app, PathBuf::from);

    let folder = app.join(name);
    fs::create_dir_all(&folder)?;
    Ok(folder)
}

/// Writes the files if they are not there yet and returns the value for mpv's `glsl-shaders`.
pub fn install(shaders: &[&Shader]) -> anyhow::Result<String> {
    let folder = folder("shaders")?;
    let mut paths = Vec::new();
    for shader in shaders {
        let path = folder.join(format!("{}.glsl", shader.name));
        if !fs::read(&path).is_ok_and(|file| file == shader.source.as_bytes()) {
            fs::write(&path, shader.source)?;
        }
        match path.to_str() {
            // mpv splits the list at this sign.
            Some(path) if !path.contains(';') => paths.push(path.to_owned()),
            _ => bail!("mpv cannot read the folder {}", folder.display()),
        }
    }
    Ok(paths.join(";"))
}
