//! One module per computation. To add one, write `pub fn suite()` in a module
//! and list it in [`all`].

pub mod conversion;
pub mod decode;
pub mod merge;
pub mod normalization;
pub mod pipeline;
pub mod selftest;

use spectra_bench_support::SuiteSet;

/// Every suite of the runner.
///
/// # Errors
/// On duplicate identifiers or a workload listed under the wrong suite.
pub fn all() -> Result<SuiteSet, String> {
    let mut set = SuiteSet::default();
    set.add(decode::suite())?;
    set.add(normalization::quantity())?;
    set.add(normalization::trade())?;
    set.add(normalization::depth())?;
    set.add(normalization::representation())?;
    set.add(merge::suite())?;
    set.add(conversion::reference_lookup())?;
    set.add(conversion::apply())?;
    set.add(pipeline::suite())?;
    set.add(selftest::suite())?;
    Ok(set)
}

/// A reproducible pseudo-random stream for generated workloads.
#[derive(Debug, Clone)]
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Self(seed ^ 0x9e37_79b9_7f4a_7c15)
    }
    /// A value in `0..bound`; `bound` must be positive.
    pub fn below(&mut self, bound: u64) -> u64 {
        // SplitMix64.
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        (z ^ (z >> 31)) % bound
    }
}
