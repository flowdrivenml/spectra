//! Template: a stateless operation with two implementations.
//!
//! Copy to `benchmarks/runner/src/suites/<name>.rs`, replace the three functions
//! and the identifiers, then add `set.add(<name>::suite())?;` in `suites/mod.rs`.

use std::sync::Arc;

use spectra_bench_support::{ParameterSpec, Suite, Work, spectra_suite, verify::exact};

fn sum_reference(values: &[u64]) -> u64 {
    values.iter().sum()
}

fn sum_unrolled(values: &[u64]) -> u64 {
    let chunks = values.chunks_exact(4);
    let rest: u64 = chunks.remainder().iter().sum();
    rest + chunks.map(|c| c[0] + c[1] + c[2] + c[3]).sum::<u64>()
}

pub fn suite() -> Suite<Vec<u64>, u64> {
    spectra_suite! {
        id: "example.sum",
        contract: "example.sum.v1",
        description: "sum of a slice",
        unit: "element",
        reference: "iterator" => |input: Arc<Vec<u64>>, _| {
            Box::new(move || sum_reference(&input))
        },
        candidates: ["unrolled" => |input: Arc<Vec<u64>>, _| {
            Box::new(move || sum_unrolled(&input))
        }],
        parameters: [ParameterSpec::integer("elements", 1_000, (0, 10_000_000), "length")],
        workloads: [include_str!("workload.toml")],
        generate: |params, seed| {
            Ok((0..params.int("elements") as u64).map(|i| (i * 31 + seed) % 1_000).collect())
        },
        equivalence: ("exact", |expected, actual| exact(expected, actual)),
        // Checked without the reference, which can be wrong too.
        invariants: |input, output| {
            exact(&input.iter().fold(0, |total, v| total + v), output)
        },
        work: |input| Work {
            operations: 1,
            events: input.len() as u64,
            bytes: 8 * input.len() as u64,
        },
    }
}
