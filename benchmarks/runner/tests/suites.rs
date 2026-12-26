//! Every implementation of every suite against its reference.
#[cfg(feature = "bench-conversion")]
use spectra_bench::suites::conversion;
#[cfg(feature = "bench-merging")]
use spectra_bench::suites::merge;
#[cfg(feature = "bench-numerics")]
use spectra_bench::suites::{decode, quantity};
use spectra_bench_support::spectra_test;

#[cfg(feature = "bench-numerics")]
mod decode_price_suite {
    use super::*;
    spectra_test!(
        name: decode_price,
        suite: decode::suite(),
        parameters: { prices: [0, 1, 1000] },
    );
}
#[cfg(feature = "bench-merging")]
mod merge_head_selection_suite {
    use super::*;
    spectra_test!(
        name: merge_head_selection,
        suite: merge::suite(),
        parameters: {
            streams: [1, 2, 4, 8, 16, 32],
            events_per_stream: [0, 100, 1000],
            collision_rate: [0.0, 0.9],
        },
    );
}
#[cfg(feature = "bench-numerics")]
mod quantity_suite {
    use super::*;
    spectra_test!(
        name: quantity,
        suite: quantity::quantity(),
        parameters: { values: [1, 100], encoding: ["base", "quote", "linear", "inverse"] },
    );
}
#[cfg(feature = "bench-normalize-trades")]
mod trade_suite {
    use super::*;
    spectra_test!(name: trade, suite: spectra_bench::suites::trade::trade(), parameters: { rows: [1, 100] });
}
#[cfg(feature = "bench-normalize-depth")]
mod depth_suite {
    use super::*;
    spectra_test!(
        name: depth,
        suite: spectra_bench::suites::depth::depth(),
        parameters: { messages: [1, 50], levels: [1, 5] },
    );
}
#[cfg(feature = "bench-canonical")]
mod representation_suite {
    use super::*;
    spectra_test!(
        name: representation,
        suite: spectra_bench::suites::trade::representation(),
        parameters: { rows: [1, 500] },
    );
}
#[cfg(feature = "bench-conversion")]
mod conversion_apply_suite {
    use super::*;
    spectra_test!(
        name: conversion_apply,
        suite: conversion::apply(),
        parameters: { values: [1, 100], path: ["direct", "inverse", "multi_hop"] },
    );
}
#[cfg(feature = "bench-conversion")]
mod reference_lookup_suite {
    use super::*;
    spectra_test!(
        name: reference_lookup,
        suite: conversion::reference_lookup(),
        parameters: { streams: [1, 8], lookups: [1000] },
    );
}

#[cfg(feature = "bench-pipeline")]
mod pipeline_suite {
    use super::*;
    spectra_test!(
        name: pipeline,
        suite: spectra_bench::suites::pipeline::suite(),
        parameters: { streams: [1, 5], events_per_stream: [0, 200] },
    );
}

/// A registered strategy cannot be left out of the shared tests and benchmarks.
#[cfg(feature = "bench-merging")]
#[test]
fn every_registered_merge_strategy_has_a_candidate() {
    let registry = spectra_registry::Registry::builtin().unwrap();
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
