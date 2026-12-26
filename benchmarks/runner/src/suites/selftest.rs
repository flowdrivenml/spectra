//! Deliberately wrong candidates, to show the framework rejects them.

use std::sync::Arc;

use spectra_bench_support::{ParameterSpec, Suite, Work, spectra_suite, verify::exact_sequence};

pub fn suite() -> Suite<Vec<u64>, Vec<u64>> {
    let mut suite = spectra_suite! {
        id: "framework.selftest",
        contract: "framework.selftest.v1",
        description: "copy a sequence; two candidates are intentionally broken",
        unit: "element",
        reference: "copy" => |input: Arc<Vec<u64>>, _| Box::new(move || input.to_vec()),
        candidates: [
            "drops_last" => |input: Arc<Vec<u64>>, _| {
                Box::new(move || input[..input.len().saturating_sub(1)].to_vec())
            },
            "panics" => |_, _| Box::new(|| panic!("intentional failure")),
        ],
        parameters: [ParameterSpec::integer("elements", 16, (1, 1_000_000), "length")],
        workloads: [],
        generate: |params, seed| Ok((0..params.int("elements") as u64).map(|i| i + seed).collect()),
        equivalence: ("exact_event_sequence", |expected, actual| {
            exact_sequence(expected, actual)
        }),
        invariants: |_, _| Ok(()),
        work: |input| Work {
            operations: input.len() as u64,
            events: input.len() as u64,
            bytes: 8 * input.len() as u64,
        },
    };
    suite.test_only = true;
    suite
}
