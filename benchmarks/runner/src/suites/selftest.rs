//! Deliberately wrong candidates, to show the framework rejects them.

use spectra_bench_support::{
    ParameterSpec, Suite, Work, spectra_suite, stateless, verify::exact_sequence,
};

pub fn suite() -> Suite<Vec<u64>, Vec<u64>> {
    let mut suite = spectra_suite! {
        id: "framework.selftest",
        contract: "framework.selftest.v1",
        description: "copy a sequence; two candidates are intentionally broken",
        level: "L0",
        unit: "element",
        reference: "copy" => stateless(|input: &Vec<u64>| input.to_vec()),
        candidates: [
            "drops_last" => stateless(|input: &Vec<u64>| {
                input[..input.len().saturating_sub(1)].to_vec()
            }),
            "panics" => stateless(|_: &Vec<u64>| -> Vec<u64> { panic!("intentional failure") }),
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
        estimate: |params| params.int("elements") as u64 * 8,
    };
    suite.test_only = true;
    suite
}
