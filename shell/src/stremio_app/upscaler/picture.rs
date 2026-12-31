//! The size and the speed of the video on screen.

use libmpv2::Mpv;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Picture {
    pub width: f64,
    pub height: f64,
    /// The size on screen, without black bars. It is larger than the window if the sides are cut off.
    pub shown_width: f64,
    pub shown_height: f64,
    pub speed: f64,
    /// How long one picture is shown, in milliseconds.
    pub time: f64,
}

impl Picture {
    /// Nothing while there is no video.
    pub fn read(mpv: &Mpv) -> Option<Self> {
        let number = |name: &str| mpv.get_property::<f64>(name).ok();
        let positive = |name: &str| number(name).filter(|number| *number > 0.0);
        let margin = |side: &str| number(&format!("osd-dimensions/m{side}")).unwrap_or(0.0);

        let speed = positive("speed").unwrap_or(1.0);
        let rate = positive("container-fps")
            .or_else(|| positive("estimated-vf-fps"))
            .unwrap_or(24.0);
        Some(Self {
            // As it was decoded, because a filter can make it larger.
            width: positive("video-params/dw")?,
            height: positive("video-params/dh")?,
            shown_width: positive("osd-dimensions/w")? - margin("l") - margin("r"),
            shown_height: positive("osd-dimensions/h")? - margin("t") - margin("b"),
            speed,
            time: 1000.0 / (rate * speed),
        })
    }

    pub fn scale(&self) -> f64 {
        (self.shown_width / self.width).min(self.shown_height / self.height)
    }

    pub fn pixels(&self) -> f64 {
        self.width * self.height
    }

    /// Pixels per millisecond, which is what the graphics card has to do.
    pub fn load(&self) -> f64 {
        self.pixels() / self.time
    }

    /// A film of 24 pictures per second.
    #[cfg(test)]
    pub fn of_height(height: f64, shown_height: f64) -> Self {
        Self {
            width: height * 16.0 / 9.0,
            height,
            shown_width: shown_height * 16.0 / 9.0,
            shown_height,
            speed: 1.0,
            time: 1000.0 / 24.0,
        }
    }
}
