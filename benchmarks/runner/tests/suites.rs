//! Every implementation of every suite against its reference.
use spectra_bench::suites::{conversion, decode, merge, normalization};
use spectra_bench_support::spectra_test;

spectra_test!(
    name: decode_price,
    suite: decode::suite(),
    parameters: { prices: [0, 1, 1000] },
);
spectra_test!(
    name: merge_head_selection,
    suite: merge::suite(),
    parameters: {
        streams: [1, 2, 4, 8, 16, 32],
        events_per_stream: [0, 100, 1000],
        collision_rate: [0.0, 0.9],
    },
);
spectra_test!(
    name: quantity,
    suite: normalization::quantity(),
    parameters: { values: [1, 100], encoding: ["base", "quote", "linear", "inverse"] },
);
spectra_test!(name: trade, suite: normalization::trade(), parameters: { rows: [1, 100] });
spectra_test!(
    name: depth,
    suite: normalization::depth(),
    parameters: { messages: [1, 50], levels: [1, 5] },
);
spectra_test!(
    name: representation,
    suite: normalization::representation(),
    parameters: { rows: [1, 500] },
);
spectra_test!(
    name: conversion_apply,
    suite: conversion::apply(),
    parameters: { values: [1, 100], path: ["direct", "inverse", "multi_hop"] },
);
spectra_test!(
    name: reference_lookup,
    suite: conversion::reference_lookup(),
    parameters: { streams: [1, 8], lookups: [1000] },
);

spectra_test!(
    name: pipeline,
    suite: spectra_bench::suites::pipeline::suite(),
    parameters: { streams: [1, 5], events_per_stream: [0, 200] },
);

/// A registered strategy cannot be left out of the shared tests and benchmarks.
#[test]
fn every_registered_merge_strategy_has_a_candidate() {
    let registry = spectra::registry::Registry::builtin().unwrap();
    let implementations: Vec<&str> = merge::suite()
        .implementations
        .iter()
        .map(|c| c.id)
        .collect();
    for component in registry.components() {
        if let Some(name) = component.id.strip_prefix("merge.") {
            assert!(
                implementations.contains(&name),
                "add {name} to suites/merge.rs"
            );
        }
    }
}
