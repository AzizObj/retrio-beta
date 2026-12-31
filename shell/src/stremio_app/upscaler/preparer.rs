//! Windows needs a second or more to get new shaders ready, and the picture would stand still for that time. So a
//! hidden player uses them first, and the real one finds the result on the disk.

use super::{
    shaders::{self, Shader},
    video_output,
};
use anyhow::{bail, Context};
use libmpv2::Mpv;
use std::{
    collections::{hash_map::DefaultHasher, HashSet},
    fs,
    hash::{Hash, Hasher},
    mem,
    path::PathBuf,
    ptr, thread,
    time::{Duration, Instant},
};
use winapi::um::winuser::{
    CreateWindowExW, DestroyWindow, DispatchMessageW, PeekMessageW, TranslateMessage, PM_REMOVE,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
};

const TIMEOUT: Duration = Duration::from_secs(30);
/// Small enough to be quick, and far enough apart that every shader has work to do.
const VIDEO: &str = "av://lavfi:color=c=gray:s=640x360:r=60";
const WINDOW: (i32, i32) = (2560, 1440);
/// How much larger the video gets, as powers of two from the size of the window: 4, 2 and 1.33 times. The last shaders
/// are different for each.
const ZOOMS: [f64; 3] = [0.0, -1.0, -1.585];
/// mpv changes every shader for HDR, so both kinds of video are needed.
const KINDS: [&str; 2] = [
    "format=nv12",
    "format=p010:gamma=pq:primaries=bt.2020:colormatrix=bt.2020-ncl",
];
/// The options that change the shaders of mpv itself. The hidden player has to draw like the real one.
const DRAWING_OPTIONS: [&str; 15] = [
    "scale",
    "cscale",
    "dscale",
    "correct-downscaling",
    "linear-downscaling",
    "sigmoid-upscaling",
    "deband",
    "dither-depth",
    "tone-mapping",
    "hdr-compute-peak",
    "target-colorspace-hint",
    "target-prim",
    "target-trc",
    "d3d11-output-csp",
    "d3d11-output-format",
];

/// Where mpv keeps the shaders that are ready, so that only the first time needs work.
pub fn cache_folder() -> Option<String> {
    let folder = shaders::folder("shader-cache").ok()?;
    folder.to_str().map(str::to_owned)
}

/// Knows which shaders can be used at once.
#[derive(Default)]
pub struct Preparer {
    ready: HashSet<u64>,
}

impl Preparer {
    pub fn is_ready(&mut self, mpv: &Mpv, shaders: &[&Shader]) -> bool {
        let fingerprint = fingerprint(mpv, shaders);
        if self.ready.contains(&fingerprint) {
            return true;
        }
        let is_prepared = marker(fingerprint).is_some_and(|file| file.exists());
        if is_prepared {
            self.remember(fingerprint);
        }
        is_prepared
    }

    pub fn prepare(&mut self, mpv: &Mpv, shaders: &[&Shader]) -> anyhow::Result<()> {
        let files = shaders::install(shaders)?;
        for kind in KINDS.iter() {
            run_hidden_player(mpv, &files, kind)?;
        }

        let fingerprint = fingerprint(mpv, shaders);
        // Without the file the next start of the app does it again.
        if let Some(marker) = marker(fingerprint) {
            fs::write(marker, "").ok();
        }
        self.remember(fingerprint);
        Ok(())
    }

    /// Windows checks every file when it is opened for the first time. All of them together would hold up the video,
    /// so they are opened here.
    fn remember(&mut self, fingerprint: u64) {
        let files = cache_folder().and_then(|folder| fs::read_dir(folder).ok());
        for file in files.into_iter().flatten().flatten() {
            fs::read(file.path()).ok();
        }
        self.ready.insert(fingerprint);
    }
}

/// Stands for these shaders with this version of mpv and this way of drawing.
fn fingerprint(mpv: &Mpv, shaders: &[&Shader]) -> u64 {
    let mut hasher = DefaultHasher::new();
    mpv.get_property::<String>("mpv-version")
        .unwrap_or_default()
        .hash(&mut hasher);
    video_output(mpv).hash(&mut hasher);
    for shader in shaders {
        shader.source.hash(&mut hasher);
    }
    hasher.finish()
}

/// An empty file in the cache, so that it goes away together with it.
fn marker(fingerprint: u64) -> Option<PathBuf> {
    let folder = shaders::folder("shader-cache").ok()?;
    Some(folder.join(format!("ready_{fingerprint:016x}")))
}

fn run_hidden_player(mpv: &Mpv, shaders: &str, kind: &str) -> anyhow::Result<()> {
    let vo = video_output(mpv).context("no video output")?;
    let cache = cache_folder().context("no folder for the cache")?;
    let window = HiddenWindow::new(WINDOW)?;
    let player = Mpv::with_initializer(|initializer| {
        initializer.set_property("wid", window.handle as i64)?;
        for (name, value) in [
            ("config", "no"),
            ("load-scripts", "no"),
            ("osc", "no"),
            ("input-default-bindings", "no"),
            ("terminal", "no"),
            ("audio", "no"),
            ("hwdec", "no"),
            ("vo", &vo),
            ("vf", kind),
            ("gpu-context", "d3d11"),
            ("gpu-shader-cache-dir", &cache),
            ("glsl-shaders", shaders),
        ]
        .iter()
        {
            initializer.set_property(name, *value)?;
        }
        Ok(())
    })?;
    for option in DRAWING_OPTIONS.iter() {
        let value = mpv.get_property::<String>(option);
        // Only the last shaders depend on them, so a missing one does little harm.
        value
            .and_then(|value| player.set_property(option, value))
            .ok();
    }
    player.command("loadfile", &[VIDEO])?;

    let started = Instant::now();
    let pictures = || {
        player
            .get_property::<i64>("estimated-frame-number")
            .unwrap_or(0)
    };
    for zoom in ZOOMS.iter() {
        player.set_property("video-zoom", *zoom)?;
        let goal = pictures() + 4;
        while pictures() < goal {
            if started.elapsed() > TIMEOUT {
                bail!("the shaders need too long");
            }
            window.handle_messages();
            thread::sleep(Duration::from_millis(5));
        }
    }
    Ok(())
}

pub struct HiddenWindow {
    pub handle: isize,
}

impl HiddenWindow {
    pub fn new((width, height): (i32, i32)) -> anyhow::Result<Self> {
        let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
        let window = unsafe {
            CreateWindowExW(
                WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                class.as_ptr(),
                ptr::null(),
                WS_POPUP,
                0,
                0,
                width,
                height,
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
            )
        };
        if window.is_null() {
            bail!("no hidden window");
        }
        Ok(Self {
            handle: window as isize,
        })
    }

    pub fn handle_messages(&self) {
        unsafe {
            let mut message = mem::zeroed();
            while PeekMessageW(&mut message, ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }
    }
}

impl Drop for HiddenWindow {
    fn drop(&mut self) {
        unsafe { DestroyWindow(self.handle as _) };
    }
}
