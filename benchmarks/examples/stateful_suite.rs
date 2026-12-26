//! Template: an operation that mutates state. the first closure builds fresh
//! state for every sample, outside the measurement; the second is measured.

use std::{collections::VecDeque, sync::Arc};

use spectra_bench_support::{
    ParameterSpec, Suite, Work, case, spectra_suite, verify::exact_sequence,
};

/// Rolling maximum of the last `WINDOW` values.
const WINDOW: usize = 32;

fn rescan(window: &mut VecDeque<u64>, value: u64) -> u64 {
    if window.len() == WINDOW {
        window.pop_front();
    }
    window.push_back(value);
    window.iter().copied().max().unwrap_or(0)
}

pub fn suite() -> Suite<Vec<u64>, Vec<u64>> {
    spectra_suite! {
        id: "example.rolling_max",
        contract: "example.rolling_max.v1",
        description: "maximum of a sliding window",
        level: "L2",
        unit: "update",
        reference: "rescan" => case(
            // Setup: not measured, and never shared between samples.
            |input: &Arc<Vec<u64>>, _| (Arc::clone(input), VecDeque::with_capacity(WINDOW)),
            |(input, window)| input.iter().map(|&v| rescan(window, v)).collect(),
        ),
        parameters: [ParameterSpec::integer("updates", 1_000, (0, 1_000_000), "values")],
        workloads: [],
        generate: |params, seed| {
            Ok((0..params.int("updates") as u64).map(|i| (i * 7_919 + seed) % 1_009).collect())
        },
        equivalence: ("exact_event_sequence", |expected, actual| {
            exact_sequence(expected, actual)
        }),
        invariants: |input, output| {
            let expected: Vec<u64> = (0..input.len())
                .map(|i| input[i.saturating_sub(WINDOW - 1)..=i].iter().copied().max().unwrap_or(0))
                .collect();
            exact_sequence(&expected, output)
        },
        work: |input| Work {
            operations: input.len() as u64,
            events: input.len() as u64,
            bytes: 8 * input.len() as u64,
        },
        estimate: |params| params.int("updates") as u64 * 16,
    }
}
