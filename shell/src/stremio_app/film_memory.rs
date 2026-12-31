//! How much of a film waits in memory. The more of it is there, the longer the film goes on when its source stands still,
//! and the further ahead of the viewer its talk is heard.

use std::{
    mem::{size_of, zeroed},
    sync::OnceLock,
};
use winapi::um::sysinfoapi::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

const MIB: u64 = 1 << 20;
/// Enough for a heavy film to go on for half a minute, and the most that helps. The player alone would take 150, which is a
/// lot for a computer of 4 GB: the server keeps the same part once more.
const LEAST_AHEAD: u64 = 96 * MIB;
const MOST_AHEAD: u64 = 320 * MIB;
/// One part of so many of the memory of this computer.
const PART: u64 = 40;
/// What the player keeps behind the viewer, and what is on its way.
const BEHIND: u64 = 50 * MIB;
const ON_ITS_WAY: u64 = 24 * MIB;

/// What the player keeps in front of the viewer, in bytes.
pub fn ahead() -> u64 {
    static AHEAD: OnceLock<u64> = OnceLock::new();
    *AHEAD.get_or_init(|| ahead_with(installed().unwrap_or(0)))
}

/// What the streaming server keeps of a film, in bytes. Whoever hears what the player holds takes it from there.
pub fn kept() -> u64 {
    ahead() + BEHIND + ON_ITS_WAY
}

fn ahead_with(installed: u64) -> u64 {
    (installed / PART).clamp(LEAST_AHEAD, MOST_AHEAD)
}

fn installed() -> Option<u64> {
    // SAFETY: It holds only numbers.
    let mut status: MEMORYSTATUSEX = unsafe { zeroed() };
    status.dwLength = size_of::<MEMORYSTATUSEX>() as u32;
    // SAFETY: Windows fills in this one, whose length it knows.
    let is_known = unsafe { GlobalMemoryStatusEx(&mut status) } != 0;
    is_known.then_some(status.ullTotalPhys)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_small_computer_keeps_less() {
        for gigabytes in [0, 2] {
            assert_eq!(ahead_with(gigabytes << 30), LEAST_AHEAD);
        }
        assert_eq!(ahead_with(4 << 30) / MIB, 102);
        assert_eq!(ahead_with(8 << 30) / MIB, 204);
        assert_eq!(ahead_with(16 << 30), MOST_AHEAD);
        assert_eq!(ahead_with(64 << 30), MOST_AHEAD);
    }

    #[test]
    fn the_server_keeps_all_that_the_player_has() {
        assert!(installed().unwrap() > 0);
        assert!((LEAST_AHEAD..=MOST_AHEAD).contains(&ahead()));
        assert!(kept() >= ahead() + BEHIND);
    }
}
