//! Deterministic generated book samples. Nothing here is market data.
//!
//! Three bid rows end with an identical quantity after different histories:
//! one present throughout, one that appeared shortly before the end, and one
//! that was repeatedly reduced and restored. A large ask is withdrawn halfway,
//! a feed gap interrupts the stream, and only a bounded number of levels around
//! the mid is published.

use crate::field::{Sample, Stream};

pub const COLUMNS: usize = 512;
pub const ROWS: usize = 128;
/// Published levels per side.
pub const BOUND: usize = 40;
pub const GAP: std::ops::Range<usize> = 200..216;
pub const PERSISTENT: usize = 40;
pub const NEW: usize = 32;
pub const CHURNING: usize = 24;
pub const WITHDRAWN: usize = 92;
pub const SIZE: f32 = 40.0;
pub const NEW_FROM: usize = COLUMNS - 12;
pub const WITHDRAWN_AT: usize = 300;

/// A small fixed integer mixer, so the stream is identical on every platform.
fn mix(a: usize, b: usize) -> u64 {
    let mut x = (a as u64) << 32 | b as u64;
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    x ^ (x >> 31)
}

fn mid(column: usize) -> usize {
    // A triangle wave plus jitter, settling at 60 for the final samples.
    if column >= COLUMNS - 40 {
        return 60;
    }
    let phase = column % 160;
    let wave = if phase < 80 { phase } else { 160 - phase };
    54 + wave / 4 + (mix(column / 4, 7) % 3) as usize
}

pub fn stream() -> Stream {
    (0..COLUMNS)
        .map(|column| {
            if GAP.contains(&column) {
                return None;
            }
            let mid = mid(column);
            let size = (0..ROWS)
                .map(|row| {
                    let published = row + BOUND >= mid && row < mid + BOUND;
                    published.then(|| match row {
                        PERSISTENT => SIZE,
                        NEW if column >= NEW_FROM => SIZE,
                        CHURNING => {
                            if (COLUMNS - 1 - column) % 4 < 2 {
                                SIZE
                            } else {
                                6.0
                            }
                        }
                        WITHDRAWN if column < WITHDRAWN_AT => 48.0,
                        WITHDRAWN => 0.0,
                        _ => 2.0 + (mix(row, column / 24) % 9) as f32,
                    })
                })
                .collect();
            Some(Sample { mid, size })
        })
        .collect()
}
