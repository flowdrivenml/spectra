//! Criterion integration. Every candidate is verified before it is measured;
//! state is prepared, and state and output dropped, outside the measured region.

use criterion::{BenchmarkId, Criterion, Throughput};

use crate::{
    params::Params,
    suite::{DynSuite, Suite},
};

/// One group per suite, one function per implementation and parameter set.
/// An empty `sets` uses each manifest workload.
///
/// # Panics
/// If a parameter set is invalid for the suite.
pub fn suite<I: std::hash::Hash + 'static, O: 'static>(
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
        // Verification runs outside every measurement.
        let instance = suite.instance(params, *seed).expect("generate input");
        for candidate in &suite.implementations {
            if let Err(failure) = instance.verify(candidate.id) {
                panic!(
                    "{}/{label}: {} is not measured: {failure:?}",
                    suite.id, candidate.id
                );
            }
        }
        drop(instance);
        let params = Params::resolve(&suite.parameters, [params]).expect("valid parameters");
        let input = std::sync::Arc::new((suite.generate)(&params, *seed).expect("generate input"));
        group.throughput(Throughput::Elements((suite.work)(&input).events));
        for candidate in &suite.implementations {
            group.bench_function(BenchmarkId::new(candidate.id, label), |b| {
                candidate.case.criterion(b, &input, &params);
            });
        }
    }
    group.finish();
}
