//! One module per computation. To add one, write `pub fn suite()` in a module
//! and list it in [`all`].

#[cfg(feature = "bench-canonical")]
pub mod canonical;
#[cfg(feature = "bench-conversion")]
pub mod conversion;
#[cfg(feature = "bench-numerics")]
pub mod decode;
#[cfg(feature = "bench-normalize-depth")]
pub mod depth;
#[cfg(feature = "bench-merging")]
pub mod merge;
#[cfg(feature = "bench-pipeline")]
pub mod pipeline;
#[cfg(feature = "bench-numerics")]
pub mod quantity;
pub mod selftest;
#[cfg(feature = "bench-normalize-trades")]
pub mod trade;

use spectra_bench_support::SuiteSet;

/// The domains compiled into this build.
pub const DOMAINS: &[&str] = &[
    #[cfg(feature = "bench-numerics")]
    "numerics",
    #[cfg(feature = "bench-canonical")]
    "canonical",
    #[cfg(feature = "bench-normalize-trades")]
    "normalize-trades",
    #[cfg(feature = "bench-normalize-depth")]
    "normalize-depth",
    #[cfg(feature = "bench-merging")]
    "merging",
    #[cfg(feature = "bench-conversion")]
    "conversion",
    #[cfg(feature = "bench-pipeline")]
    "pipeline",
];

/// Every suite of this build.
///
/// # Errors
/// On duplicate identifiers or a workload listed under the wrong suite.
pub fn all() -> Result<SuiteSet, String> {
    let mut set = SuiteSet::default();
    #[cfg(feature = "bench-numerics")]
    {
        set.add(decode::suite())?;
        set.add(quantity::quantity())?;
    }
    #[cfg(feature = "bench-normalize-trades")]
    set.add(trade::trade())?;
    #[cfg(feature = "bench-canonical")]
    {
        set.add(trade::representation())?;
        set.add(canonical::encode())?;
        set.add(canonical::accumulate())?;
    }
    #[cfg(feature = "bench-normalize-depth")]
    set.add(depth::depth())?;
    #[cfg(feature = "bench-merging")]
    set.add(merge::suite())?;
    #[cfg(feature = "bench-conversion")]
    {
        set.add(conversion::reference_lookup())?;
        set.add(conversion::apply())?;
    }
    #[cfg(feature = "bench-pipeline")]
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
