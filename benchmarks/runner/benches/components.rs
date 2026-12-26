//! Criterion benchmarks of every suite; inputs come from the suites.
//!
//! `cargo bench -p spectra-bench`

use spectra_bench::suites::{conversion, decode, merge, normalization, pipeline};
use spectra_bench_support::{
    Params,
    criterion::{Criterion, criterion_group, criterion_main},
    spectra_bench,
};
use spectra_registry::ComponentConfig;
use spectra_registry::Plan;
use spectra_registry::Registry;

spectra_bench!(decode_price, suite: decode::suite());
spectra_bench!(quantity, suite: normalization::quantity());
spectra_bench!(trade, suite: normalization::trade());
spectra_bench!(depth, suite: normalization::depth());
spectra_bench!(representation, suite: normalization::representation());
spectra_bench!(conversion_apply, suite: conversion::apply());
spectra_bench!(reference_lookup, suite: conversion::reference_lookup());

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

spectra_bench!(pipeline_suite, suite: pipeline::suite());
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

criterion_group!(
    benches,
    decode_price,
    quantity,
    trade,
    depth,
    representation,
    merge_streams,
    conversion_apply,
    reference_lookup,
    pipeline_suite,
    initialization
);
criterion_main!(benches);
