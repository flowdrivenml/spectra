//! Criterion integration. State is prepared, and output dropped, outside the
//! measured region (`iter_batched`).

use std::{hint::black_box, sync::Arc};

use criterion::{BatchSize, BenchmarkId, Criterion, Throughput};

use crate::{params::Params, suite::Suite};

/// One group per suite, one function per implementation and parameter set.
/// An empty `sets` uses each manifest workload.
///
/// # Panics
/// If a parameter set is invalid for the suite.
pub fn suite<I: 'static, O: 'static>(
    c: &mut Criterion,
    suite: &Suite<I, O>,
    sets: &[(&str, Params, u64)],
) {
    let declared: Vec<(&str, Params, u64)> = suite
        .workloads
        .iter()
        .filter(|w| w.kind != "recorded")
        .map(|w| (w.id.as_str(), w.parameters.clone(), w.seed))
        .collect();
    let sets = if sets.is_empty() { &declared[..] } else { sets };
    let mut group = c.benchmark_group(suite.id);
    for (label, params, seed) in sets {
        let params = Params::resolve(&suite.parameters, [params]).expect("valid parameters");
        let input = Arc::new((suite.generate)(&params, *seed).expect("generate input"));
        group.throughput(Throughput::Elements((suite.work)(&input).events));
        for candidate in &suite.implementations {
            group.bench_function(BenchmarkId::new(candidate.id, label), |b| {
                b.iter_batched(
                    || (candidate.prepare)(input.clone(), &params),
                    |run| black_box(run()),
                    BatchSize::SmallInput,
                )
            });
        }
    }
    group.finish();
}
