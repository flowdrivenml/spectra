//! Example of a stateful operation with interchangeable implementations.

use std::sync::Arc;

use spectra_bench_support::{
    BoxedCase, Mismatch, ParameterSpec, Params, Suite, Work, case, spectra_suite,
    verify::exact_sequence,
};
use spectra_merge::BinaryHeapSelector;
use spectra_merge::HeadSelector;
use spectra_merge::IterSource;
use spectra_merge::LinearScanSelector;
use spectra_merge::MergePoll;
use spectra_merge::Merger;
use spectra_merge::SourceOrder;

use super::Rng;

/// (timestamp, source, position)
pub type Id = (i64, u32, u32);
pub type Streams = Vec<Vec<Id>>;

/// `collision_rate` is the chance that an event repeats its stream's previous
/// time; `uneven` halves the event count of each successive stream.
pub fn generate(params: &Params, seed: u64) -> Result<Streams, String> {
    let mut rng = Rng::new(seed);
    let collisions = (params.float("collision_rate") * 1e6) as u64;
    let events = params.int("events_per_stream") as u64;
    Ok((0..params.int("streams") as u32)
        .map(|source| {
            let count = match params.text("activity") {
                "uneven" => events >> (source % 8),
                _ => events,
            };
            let mut time = 0;
            (0..count as u32)
                .map(|position| {
                    if rng.below(1_000_000) >= collisions {
                        time += 1 + rng.below(1_000) as i64;
                    }
                    (time, source, position)
                })
                .collect()
        })
        .collect())
}

/// Sources and the merger are rebuilt for every sample and dropped after it.
fn merge<H: HeadSelector + 'static>() -> BoxedCase<Streams, Vec<Id>> {
    case(
        |input: &Arc<Streams>, params: &Params| {
            let sources = input
                .iter()
                .map(|events| IterSource::new(events.clone(), (|id: &Id| id.0) as fn(&Id) -> i64))
                .collect::<Vec<_>>();
            let merger = Merger::<_, H>::new(sources, SourceOrder::FullKey);
            let capacity = params.int("output_capacity") as usize;
            (merger.expect("at least one stream"), capacity)
        },
        |(merger, capacity)| {
            let mut output = Vec::with_capacity(*capacity);
            while let MergePoll::Ready(head) = merger.poll().expect("ordered sources") {
                output.push(head.event);
            }
            output
        },
    )
}

fn invariants(input: &Streams, output: &Vec<Id>) -> Result<(), Mismatch> {
    let events: usize = input.iter().map(Vec::len).sum();
    if output.len() != events {
        return Err(Mismatch::new("event count", events, output.len()));
    }
    if let Some(index) = output.windows(2).position(|pair| pair[0] >= pair[1]) {
        return Err(Mismatch::new(
            "order",
            "strictly increasing keys",
            &output[index..index + 2],
        )
        .at(index));
    }
    // Every input event, and no other: the sorted inputs are the expected output.
    let mut expected: Vec<Id> = input.iter().flatten().copied().collect();
    expected.sort_unstable();
    exact_sequence(&expected, output)
}

pub fn suite() -> Suite<Streams, Vec<Id>> {
    spectra_suite! {
        id: "merge.head_selection",
        contract: "merge.head_selection.v1",
        description: "merge sorted streams by (timestamp, source, position)",
        level: "L2",
        unit: "event",
        reference: "binary_heap" => merge::<BinaryHeapSelector>(),
        candidates: ["linear_scan" => merge::<LinearScanSelector>()],
        parameters: [
            ParameterSpec::integer("streams", 8, (1, 4096), "number of sources"),
            ParameterSpec::integer("events_per_stream", 1_000, (0, 10_000_000), "events in each"),
            ParameterSpec::float("collision_rate", 0.1, (0.0, 1.0), "chance of a repeated time"),
            ParameterSpec::choice("activity", &["uniform", "uneven"], "events across streams"),
            ParameterSpec::integer("output_capacity", 0, (0, 100_000_000),
                "output preallocation").implementation(),
        ],
        workloads: [
            include_str!("../../../workloads/manifests/merge.uniform.v1.toml"),
            include_str!("../../../workloads/manifests/merge.collisions.v1.toml"),
            include_str!("../../../workloads/manifests/merge.uneven.v1.toml"),
        ],
        generate: generate,
        equivalence: ("exact_event_sequence", |expected, actual| {
            exact_sequence(expected, actual)
        }),
        invariants: invariants,
        work: |input| {
            let events: u64 = input.iter().map(|s| s.len() as u64).sum();
            Work { operations: events, events, bytes: events * size_of::<Id>() as u64 }
        },
        estimate: |params| {
            (params.int("streams") as u64)
                .saturating_mul(params.int("events_per_stream") as u64)
                .saturating_mul(3 * size_of::<Id>() as u64)
        },
    }
}
