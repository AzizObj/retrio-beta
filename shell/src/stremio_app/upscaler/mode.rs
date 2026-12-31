//! The looks that a person can choose, and the shaders behind them.

use super::{
    picture::Picture,
    shaders::{self, Shader},
};
use parse_display::{Display, FromStr};
use serde::{Deserialize, Serialize};
use std::convert::TryFrom;

#[derive(Display, FromStr, Serialize, Deserialize, Debug, Clone, Copy, Eq, PartialEq)]
#[serde(try_from = "String", into = "String")]
#[display(style = "kebab-case")]
pub enum Mode {
    Off,
    /// Close to the drawing.
    Natural,
    /// Strong, dark lines.
    Bold,
}

impl From<Mode> for String {
    fn from(mode: Mode) -> Self {
        mode.to_string()
    }
}
impl TryFrom<String> for Mode {
    type Error = parse_display::ParseError;
    fn try_from(mode: String) -> Result<Self, Self::Error> {
        mode.parse()
    }
}

impl Mode {
    /// The best step first, then lighter ones for graphics cards that cannot keep up.
    pub fn steps(self) -> &'static [Step] {
        match self {
            Mode::Off => &[],
            Mode::Natural => &[NATURAL, LIGHT],
            Mode::Bold => &[BOLD, BOLD_LIGHT, LIGHT],
        }
    }
}

/// Shaders that work together, and the videos that they are good for.
pub struct Step {
    pub name: &'static str,
    pub shaders: &'static [&'static Shader],
    /// The screen has to show the video this much larger. Below one the lines also get better without more pixels.
    min_scale: f64,
    /// Larger videos are sharp enough, and they would need too much time.
    max_pixels: f64,
    /// Needs mpv's newer way of drawing, `gpu-next`.
    pub modern: bool,
}

impl Step {
    pub fn helps(&self, picture: &Picture) -> bool {
        picture.scale() > self.min_scale && picture.pixels() <= self.max_pixels
    }
}

// The networks do not enlarge below 1.2.
const NATURAL: Step = Step {
    name: "natural",
    shaders: &[&shaders::ART_CNN],
    min_scale: 1.2,
    max_pixels: 2560.0 * 1600.0,
    modern: true,
};
const BOLD: Step = Step {
    name: "bold",
    shaders: &[
        &shaders::CLAMP_HIGHLIGHTS,
        &shaders::RESTORE,
        &shaders::UPSCALE,
        &shaders::DOWNSCALE_X2,
        &shaders::DOWNSCALE_X4,
        &shaders::UPSCALE_LIGHT,
    ],
    min_scale: 0.75,
    max_pixels: 1920.0 * 1200.0,
    modern: false,
};
const BOLD_LIGHT: Step = Step {
    name: "bold-light",
    shaders: &[
        &shaders::CLAMP_HIGHLIGHTS,
        &shaders::RESTORE_LIGHT,
        &shaders::UPSCALE_LIGHT,
        &shaders::DOWNSCALE_X2,
        &shaders::DOWNSCALE_X4,
        &shaders::UPSCALE_LIGHT,
    ],
    ..BOLD
};
const LIGHT: Step = Step {
    name: "light",
    shaders: &[
        &shaders::CLAMP_HIGHLIGHTS,
        &shaders::UPSCALE_LIGHT,
        &shaders::DOWNSCALE_X2,
        &shaders::DOWNSCALE_X4,
        &shaders::UPSCALE_LIGHT,
    ],
    min_scale: 1.2,
    max_pixels: 2560.0 * 1600.0,
    modern: false,
};

#[cfg(test)]
mod tests {
    use super::*;

    fn best(mode: Mode, height: f64, shown: f64) -> Option<&'static str> {
        let picture = Picture::of_height(height, shown);
        let step = mode.steps().iter().find(|step| step.helps(&picture))?;
        Some(step.name)
    }

    #[test]
    fn helps_only_where_it_can_be_seen() {
        assert_eq!(best(Mode::Natural, 1080.0, 1440.0), Some("natural"));
        // A maximized window on the same screen.
        assert_eq!(best(Mode::Natural, 1080.0, 1369.0), Some("natural"));
        assert_eq!(best(Mode::Natural, 1440.0, 2160.0), Some("natural"));
        assert_eq!(best(Mode::Natural, 1080.0, 1080.0), None);
        assert_eq!(best(Mode::Natural, 2160.0, 4320.0), None);
        // Bold lines are also for a video that already fits, but not for a small window.
        assert_eq!(best(Mode::Bold, 1080.0, 1080.0), Some("bold"));
        assert_eq!(best(Mode::Bold, 1080.0, 1009.0), Some("bold"));
        assert_eq!(best(Mode::Bold, 1080.0, 400.0), None);
        assert_eq!(best(Mode::Bold, 1440.0, 2160.0), Some("light"));
        assert_eq!(best(Mode::Off, 480.0, 2160.0), None);
    }

    #[test]
    fn the_last_step_is_for_every_computer() {
        for mode in [Mode::Natural, Mode::Bold].iter() {
            let last = mode.steps().last().unwrap();
            assert_eq!(last.name, "light");
            assert!(!last.modern);
        }
    }

    #[test]
    fn has_the_names_of_the_web_ui() {
        let parse = |text: &str| serde_json::from_str::<Mode>(text).ok();
        assert_eq!(parse("\"natural\""), Some(Mode::Natural));
        assert_eq!(parse("\"bold\""), Some(Mode::Bold));
        assert_eq!(parse("\"pause\""), None);
        assert_eq!(serde_json::to_string(&Mode::Off).unwrap(), "\"off\"");
    }
}
