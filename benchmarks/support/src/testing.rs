//! Run every implementation of a suite over a parameter grid.

use crate::{
    params::{Params, Value},
    suite::{DynSuite, Failure},
};

/// Every combination of the listed values; one empty set if nothing is listed.
pub fn grid(axes: &[(&str, Vec<Value>)]) -> Vec<Params> {
    axes.iter()
        .fold(vec![Params::default()], |sets, (name, values)| {
            sets.iter()
                .flat_map(|set| {
                    values
                        .iter()
                        .map(|value| set.clone().with(name, value.clone()))
                })
                .collect()
        })
}

/// Verify all implementations, or those named, on the grid and on every
/// manifest workload.
///
/// # Panics
/// On the first failure, with what is needed to reproduce it.
pub fn check_suite(suite: &dyn DynSuite, only: &[&str], axes: &[(&str, Vec<Value>)], seed: u64) {
    let info = suite.info();
    for name in only {
        assert!(
            info.implementations.contains(name),
            "{}: unknown implementation {name}",
            info.id
        );
    }
    let workloads = info.workloads.iter().filter(|w| w.kind != "recorded");
    let cases = grid(axes)
        .into_iter()
        .map(|params| ("grid".to_owned(), params, seed))
        .chain(workloads.map(|w| (w.id.clone(), w.parameters.clone(), w.seed)));
    for (workload, params, seed) in cases {
        let instance = suite
            .instance(&params, seed)
            .unwrap_or_else(|error| panic!("{}: {workload} {params:?}: {error}", info.id));
        for implementation in &info.implementations {
            if !only.is_empty() && !only.contains(implementation) {
                continue;
            }
            if let Err(failure) = instance.verify(implementation) {
                let detail = match &failure {
                    Failure::Incorrect(mismatch) => mismatch.to_string(),
                    Failure::Failed(reason) => reason.clone(),
                };
                let arguments: String = instance
                    .parameters()
                    .0
                    .iter()
                    .map(|(name, value)| format!(" --set {name}={value}"))
                    .collect();
                panic!(
                    "suite {id}: {implementation} disagrees with {reference}\n\
                     workload {workload}, seed {seed}\n{detail}\n\
                     reproduce: cargo run -p spectra-bench -- verify --suite {id} \
                     --implementation {implementation} --seed {seed}{arguments}",
                    id = info.id,
                    reference = info.reference,
                );
            }
        }
    }
}
