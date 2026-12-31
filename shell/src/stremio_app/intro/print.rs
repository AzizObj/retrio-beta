//! Turns sound into short numbers that stay almost the same when the same sound is compressed differently.
//!
//! Every number says which of 33 bands became louder than the one next to it
//! (Haitsma and Kalker, "A Highly Robust Audio Fingerprinting System", 2002).

use std::f32::consts::PI;

pub const RATE: usize = 8000;
/// The samples from one number to the next.
const STEP: usize = 512;
/// The samples that one number describes.
const FRAME: usize = 4096;
const BANDS: usize = 33;
const LOWEST: f32 = 300.0;
const HIGHEST: f32 = 2000.0;
/// The mean square of sound that nobody hears.
const SILENCE: f32 = 64.0;

/// Silence, and sound that was not read. It says nothing about a match.
pub const UNKNOWN: u32 = 0;

pub fn steps(seconds: f64) -> usize {
    (seconds * RATE as f64 / STEP as f64).round().max(0.0) as usize
}

pub fn seconds(steps: usize) -> f64 {
    (steps * STEP) as f64 / RATE as f64
}

/// The number at `steps(x)` describes the sound around `x` seconds.
pub fn print(samples: &[i16]) -> Vec<u32> {
    let window: Vec<f32> = (0..FRAME)
        .map(|at| 0.5 - 0.5 * (2.0 * PI * at as f32 / FRAME as f32).cos())
        .collect();
    let silence = [0; FRAME / 2];
    let padded = [&silence, samples, &silence].concat();
    let mut before = [0.0; BANDS];
    padded
        .windows(FRAME)
        .step_by(STEP)
        .map(|frame| {
            let energy = frame.iter().map(|s| (*s as f32).powi(2)).sum::<f32>();
            let bands = bands(frame, &window);
            let bits = (0..BANDS - 1).fold(0, |bits, band| {
                let rise = (bands[band] - bands[band + 1]) - (before[band] - before[band + 1]);
                bits << 1 | (rise > 0.0) as u32
            });
            before = bands;
            if energy / (FRAME as f32) < SILENCE {
                UNKNOWN
            } else {
                bits
            }
        })
        .collect()
}

fn bands(frame: &[i16], window: &[f32]) -> [f32; BANDS] {
    let mut wave: Vec<(f32, f32)> = frame
        .iter()
        .zip(window)
        .map(|(sample, weight)| (*sample as f32 * weight, 0.0))
        .collect();
    transform(&mut wave);
    let edge = |band: usize| {
        let frequency = LOWEST * (HIGHEST / LOWEST).powf(band as f32 / BANDS as f32);
        (frequency * FRAME as f32 / RATE as f32).round() as usize
    };
    let mut bands = [0.0; BANDS];
    for (band, sum) in bands.iter_mut().enumerate() {
        *sum = wave[edge(band)..edge(band + 1)]
            .iter()
            .map(|(re, im)| re * re + im * im)
            .sum();
    }
    bands
}

/// The fast Fourier transform. The length is a power of two.
fn transform(wave: &mut [(f32, f32)]) {
    let length = wave.len();
    let shift = usize::BITS - length.trailing_zeros();
    for at in 0..length {
        let other = at.reverse_bits() >> shift;
        if at < other {
            wave.swap(at, other);
        }
    }
    let turns: Vec<(f32, f32)> = (0..length / 2)
        .map(|at| (-2.0 * PI * at as f32 / length as f32).sin_cos())
        .collect();
    let mut half = 1;
    while half < length {
        for block in wave.chunks_exact_mut(2 * half) {
            let (low, high) = block.split_at_mut(half);
            for (at, (a, b)) in low.iter_mut().zip(high).enumerate() {
                let (sin, cos) = turns[at * (length / 2 / half)];
                let turned = (b.0 * cos - b.1 * sin, b.0 * sin + b.1 * cos);
                *b = (a.0 - turned.0, a.1 - turned.1);
                *a = (a.0 + turned.0, a.1 + turned.1);
            }
        }
        half *= 2;
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use rand::{rngs::StdRng, Rng, SeedableRng};

    /// Random notes, always the same ones for the same seed.
    pub fn music(seed: u64, length: f64) -> Vec<i16> {
        let mut random = StdRng::seed_from_u64(seed);
        let mut sound = Vec::new();
        let end = (length * RATE as f64) as usize;
        while sound.len() < end {
            let notes: Vec<f32> = (0..4).map(|_| random.gen_range(200.0..2200.0)).collect();
            let count = random.gen_range(RATE / 8..RATE / 2).min(end - sound.len());
            sound.extend((0..count).map(|at| {
                let time = at as f32 / RATE as f32;
                let wave = |note: &f32| (2.0 * PI * note * time).sin() * (-4.0 * time).exp();
                (notes.iter().map(wave).sum::<f32>() * 6000.0) as i16
            }));
        }
        sound
    }

    #[test]
    fn finds_the_frequency_of_a_tone() {
        let mut wave: Vec<(f32, f32)> = (0..64)
            .map(|at| ((2.0 * PI * 5.0 * at as f32 / 64.0).cos(), 0.0))
            .collect();
        transform(&mut wave);
        for (at, (re, im)) in wave.iter().enumerate() {
            let expected = if at == 5 || at == 59 { 32.0 } else { 0.0 };
            assert!(
                (re.hypot(*im) - expected).abs() < 0.01,
                "{}: {} {}",
                at,
                re,
                im
            );
        }
    }

    #[test]
    fn noise_changes_little_and_other_music_changes_half() {
        let clean = music(1, 20.0);
        let mut random = StdRng::seed_from_u64(9);
        let noisy: Vec<i16> = clean
            .iter()
            .map(|sample| sample / 2 + random.gen_range(-300..300))
            .collect();
        let difference = |a: &[u32], b: &[u32]| {
            let bits: u32 = a.iter().zip(b).map(|(a, b)| (a ^ b).count_ones()).sum();
            bits as f64 / (32 * a.len()) as f64
        };
        let clean = print(&clean);
        assert!(difference(&clean, &print(&noisy)) < 0.2);
        assert!(difference(&clean, &print(&music(2, 20.0))) > 0.4);
    }

    #[test]
    fn silence_is_unknown() {
        assert!(print(&[3; RATE]).iter().all(|value| *value == UNKNOWN));
    }

    #[test]
    fn times_and_steps_agree() {
        assert_eq!(steps(64.0), 1000);
        assert_eq!(seconds(1000), 64.0);
    }
}
