//! Sets the embedded mpv defaults and layers the person's settings on top.

use libmpv2::{Mpv, MpvInitializer, Result};

use crate::stremio_app::{
    about::APP_NAME, film_memory, player_file, upscaler, video_processing, volume_settings,
};

pub(super) const VIDEO_OUTPUT: &str = "gpu-next,gpu,";

const RECONNECT: &str = concat!(
    "reconnect=1,reconnect_on_network_error=1,",
    "reconnect_on_http_error=%23%408,429,500,502,503,504,reconnect_delay_max=15"
);

const LOG_LEVEL: &str = if cfg!(debug_assertions) {
    "all=no,cplayer=debug"
} else {
    "all=no"
};

pub(super) fn start(window: isize) -> Result<Mpv> {
    let mut configured = Ok(());
    let player = Mpv::with_initializer(|init| {
        // libmpv2 only destroys the handle on initialization failure, so keep the option error here.
        configured = configure(&init, window);
        Ok(())
    });
    configured?;
    player
}

fn configure(init: &MpvInitializer, window: isize) -> Result<()> {
    required(init, window)?;
    preferred(init);
    if let Some(path) = player_file::chosen_text() {
        if let Err(error) = init.load_config(&path) {
            eprintln!("Cannot load the mpv configuration: {error}");
        }
    }
    if let Some(volume) = volume_settings::load() {
        init.set_option("volume", volume)?;
    }
    ending(init)
}

fn required(init: &MpvInitializer, window: isize) -> Result<()> {
    init.set_option("wid", window as i64)?;
    for (name, value) in [
        ("title", APP_NAME),
        ("audio-client-name", APP_NAME),
        ("media-controls", "yes"),
        ("audio-fallback-to-null", "yes"),
        ("terminal", "yes"),
        ("quiet", "yes"),
        ("msg-level", LOG_LEVEL),
        ("hwdec", "auto"),
        ("stream-lavf-o", RECONNECT),
        ("vo", VIDEO_OUTPUT),
        ("sub-margin-y", "8"),
    ] {
        init.set_option(name, value)?;
    }
    Ok(())
}

fn ending(init: &MpvInitializer) -> Result<()> {
    init.set_option("keep-open", "no")?;
    init.set_option("loop-file", "no")
}

fn preferred(init: &MpvInitializer) {
    let set = |name, value: &str| {
        if let Err(error) = init.set_option(name, value) {
            eprintln!("Cannot set mpv option {name}: {error}");
        }
    };
    for (name, value) in [
        ("gpu-context", "d3d11"),
        ("d3d11-output-format", "auto"),
        ("d3d11-output-csp", "auto"),
        ("target-colorspace-hint", "auto"),
        ("target-colorspace-hint-mode", "target"),
        ("tone-mapping", "bt.2390"),
        ("dither-depth", "auto"),
    ] {
        set(name, value);
    }
    set("demuxer-max-bytes", &film_memory::ahead().to_string());
    if video_processing::has_shared_memory() {
        set("profile", "fast");
    } else {
        set("deband", "yes");
        set("scale", "spline36");
        set("cscale", "spline36");
    }
    if let Some(folder) = upscaler::cache_folder() {
        set("gpu-shader-cache-dir", &folder);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn required_and_ending_options_are_supported_by_the_supplied_mpv() {
        let mpv = Mpv::with_initializer(|init| {
            required(&init, 0)?;
            init.set_option("vo", "null")?;
            init.set_option("ao", "null")?;
            init.set_option("terminal", "no")?;
            init.set_option("loop-file", "inf")?;
            init.set_option("keep-open", "yes")?;
            ending(&init)
        })
        .unwrap();
        assert_eq!(mpv.get_property::<String>("loop-file").unwrap(), "no");
        assert_eq!(mpv.get_property::<String>("keep-open").unwrap(), "no");
        assert_eq!(mpv.get_property::<i64>("sub-margin-y").unwrap(), 8);
    }
}
