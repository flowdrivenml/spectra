//! Criterion benchmarks of every suite; inputs come from the suites.
//!
//! `cargo bench -p spectra-bench`

#![allow(unused_imports)]

#[cfg(feature = "bench-conversion")]
use spectra_bench::suites::conversion;
#[cfg(feature = "bench-normalize-depth")]
use spectra_bench::suites::depth;
#[cfg(feature = "bench-merging")]
use spectra_bench::suites::merge;
#[cfg(feature = "bench-pipeline")]
use spectra_bench::suites::pipeline;
#[cfg(any(feature = "bench-normalize-trades", feature = "bench-canonical"))]
use spectra_bench::suites::trade;
#[cfg(feature = "bench-numerics")]
use spectra_bench::suites::{decode, quantity};
use spectra_bench_support::{
    Params,
    criterion::{Criterion, criterion_group},
    spectra_bench,
};

#[cfg(feature = "bench-numerics")]
mod numerics {
    use super::*;
    spectra_bench!(decode_price, suite: decode::suite());
    spectra_bench!(quantities, suite: quantity::quantity());
    criterion_group!(benches, decode_price, quantities);
}

#[cfg(feature = "bench-normalize-trades")]
mod trades {
    use super::*;
    spectra_bench!(decode, suite: trade::trade());
    criterion_group!(benches, decode);
}

#[cfg(feature = "bench-canonical")]
mod canonical {
    use super::*;
    use spectra_bench::suites::canonical;
    spectra_bench!(representation, suite: trade::representation());
    spectra_bench!(encode, suite: canonical::encode());
    spectra_bench!(accumulate, suite: canonical::accumulate());
    criterion_group!(benches, representation, encode, accumulate);
}

#[cfg(feature = "bench-normalize-depth")]
mod depths {
    use super::*;
    spectra_bench!(replay, suite: depth::depth());
    criterion_group!(benches, replay);
}

#[cfg(feature = "bench-merging")]
mod merging {
    use super::*;

    /// Merge strategies across stream counts, with a constant total event count.
    fn merge_streams(c: &mut Criterion) {
        let suite = merge::suite();
        let labels = [2_i64, 4, 8, 16, 32, 64, 128].map(|n| (n, format!("streams={n}")));
        let sets: Vec<(&str, Params, u64)> = labels
            .iter()
            .map(|(streams, label)| {
                let params = Params::default()
                    .with("streams", *streams)
                    .with("events_per_stream", 8_192 / streams)
                    .with("collision_rate", 0.1)
                    .with("output_capacity", 8_192);
                (label.as_str(), params, 42)
            })
            .collect();
        spectra_bench_support::bench::suite(c, &suite, &sets);
        // Tied and uneven timestamps at a fixed stream count.
        let manifests: Vec<(&str, Params, u64)> = suite
            .workloads
            .iter()
            .map(|w| (w.id.as_str(), w.parameters.clone(), w.seed))
            .collect();
        spectra_bench_support::bench::suite(c, &suite, &manifests);
    }

    criterion_group!(benches, merge_streams);
}

#[cfg(feature = "bench-conversion")]
mod conversions {
    use super::*;
    spectra_bench!(apply, suite: conversion::apply());
    spectra_bench!(reference_lookup, suite: conversion::reference_lookup());
    criterion_group!(benches, apply, reference_lookup);
}

#[cfg(feature = "bench-pipeline")]
mod pipelines {
    use super::*;
    use spectra_registry::{ComponentConfig, Plan, Registry};

    spectra_bench!(in_memory, suite: pipeline::suite());
    spectra_bench!(
        initialization,
        name: "registry.initialization",
        inputs: vec!["[merge]\nimplementation='linear_scan'"],
        operation: |text: &&str| {
            ComponentConfig::parse(text)
                .and_then(|c| c.plan(&Registry::builtin()?))
                .and_then(Plan::prepare)
                .map(|_| ())
        },
        unit: Elements,
    );
    criterion_group!(benches, in_memory, initialization);
}

fn main() {
    #[cfg(feature = "bench-numerics")]
    numerics::benches();
    #[cfg(feature = "bench-normalize-trades")]
    trades::benches();
    #[cfg(feature = "bench-canonical")]
    canonical::benches();
    #[cfg(feature = "bench-normalize-depth")]
    depths::benches();
    #[cfg(feature = "bench-merging")]
    merging::benches();
    #[cfg(feature = "bench-conversion")]
    conversions::benches();
    #[cfg(feature = "bench-pipeline")]
    pipelines::benches();
    Criterion::default().configure_from_args().final_summary();
}
