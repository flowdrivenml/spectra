//! What the harness itself costs: one computation measured through each way of
//! calling it. `cargo bench -p spectra-bench --bench overhead`
//!
//! `boxed_closure` is the framework's former shape, a `Box<dyn FnOnce>` built
//! per sample and dropped inside the timer. It is kept only for this comparison.

use std::{hint::black_box, sync::Arc};

use spectra_bench_support::{
    BoxedCase, Params,
    criterion::{BatchSize, BenchmarkId, Criterion, Throughput},
    stateless,
};

fn sum(values: &[u64]) -> u64 {
    values
        .iter()
        .fold(0, |total, &v| total.wrapping_add(black_box(v)))
}

fn generic<F: Fn(&[u64]) -> u64>(f: &F, values: &[u64]) -> u64 {
    f(values)
}

fn boxed(values: Arc<Vec<u64>>) -> Box<dyn FnOnce() -> u64> {
    Box::new(move || sum(&values))
}

fn main() {
    let mut c = Criterion::default().configure_from_args();
    let mut group = c.benchmark_group("overhead.sum");
    for count in [1_u64, 100, 1_000, 10_000, 100_000, 1_000_000] {
        let values = Arc::new((0..count).collect::<Vec<u64>>());
        group.throughput(Throughput::Elements(count));
        group.bench_function(BenchmarkId::new("direct", count), |b| {
            b.iter(|| sum(black_box(&values)))
        });
        group.bench_function(BenchmarkId::new("generic", count), |b| {
            b.iter(|| generic(&sum, black_box(&values)))
        });
        let pointer: fn(&[u64]) -> u64 = black_box(sum);
        group.bench_function(BenchmarkId::new("function_pointer", count), |b| {
            b.iter(|| pointer(black_box(&values)))
        });
        group.bench_function(BenchmarkId::new("boxed_closure", count), |b| {
            b.iter_batched(
                || boxed(Arc::clone(&values)),
                |run| run(),
                BatchSize::SmallInput,
            )
        });
        let case: BoxedCase<Vec<u64>, u64> = stateless(|values: &Vec<u64>| sum(values));
        group.bench_function(BenchmarkId::new("static_case", count), |b| {
            case.criterion(b, &values, &Params::default());
        });
    }
    group.finish();
    c.final_summary();
}
