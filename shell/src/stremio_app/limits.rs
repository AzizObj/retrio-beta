//! Window, startup, and development limits for the media centre.

use std::net::{Ipv4Addr, SocketAddrV4};
use std::time::Duration;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Width(pub i32);

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Height(pub i32);

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Size {
    pub width: Width,
    pub height: Height,
}

// At 96 DPI, a series page needs room across the window and space for the bar and one shelf.
pub const MIN_WINDOW_SIZE: Size = Size {
    width: Width(1000),
    height: Height(600),
};

// A 384-point width keeps the floating player small while preserving its 16:9 frame.
pub const MIN_FLOATING_SIZE: Size = Size {
    width: Width(384),
    height: Height(216),
};

// The first instance gets ten chances to accept the command as it starts up.
pub const HANDOFF_ATTEMPTS: u32 = 10;
pub const HANDOFF_INTERVAL: Duration = Duration::from_millis(100);

// The development engine listens locally on its dedicated port.
pub const ENGINE_DEV_ADDRESS: SocketAddrV4 = SocketAddrV4::new(Ipv4Addr::LOCALHOST, 11470);
