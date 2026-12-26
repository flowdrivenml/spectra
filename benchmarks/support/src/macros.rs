//! Four thin macros over ordinary functions. Each expands to what is shown in
//! its documentation and evaluates each argument expression once.

/// Build a [`Suite`](crate::Suite). Expands to a struct literal, so everything
/// is also expressible without the macro.
///
/// A missing field does not compile:
///
/// ```compile_fail
/// use spectra_bench_support::{spectra_suite, stateless};
/// let _ = spectra_suite! {
///     id: "x", contract: "x.v1", description: "", level: "L0", unit: "item",
///     reference: "a" => stateless(|input: &u8| *input),
/// };
/// ```
///
/// A candidate with another output type does not compile:
///
/// ```compile_fail
/// use spectra_bench_support::{spectra_suite, stateless};
/// let _ = spectra_suite! {
///     id: "x", contract: "x.v1", description: "", level: "L0", unit: "item",
///     reference: "a" => stateless(|input: &u8| *input),
///     candidates: ["b" => stateless(|_: &u8| "text")],
///     parameters: [], workloads: [],
///     generate: |_, _| Ok(1u8),
///     equivalence: ("exact", spectra_bench_support::verify::exact),
///     invariants: |_, _| Ok(()),
///     work: |_| Default::default(),
///     estimate: |_| 1,
/// };
/// ```
#[macro_export]
macro_rules! spectra_suite {
    (
        id: $id:expr, contract: $contract:expr, description: $description:expr,
        level: $level:expr, unit: $unit:expr,
        reference: $reference_id:literal => $reference:expr,
        $(candidates: [$($candidate_id:literal => $candidate:expr),* $(,)?],)?
        parameters: [$($parameter:expr),* $(,)?],
        workloads: [$($manifest:expr),* $(,)?],
        generate: $generate:expr,
        equivalence: $equivalence:expr,
        invariants: $invariants:expr,
        work: $work:expr,
        estimate: $estimate:expr $(,)?
    ) => {
        $crate::Suite {
            id: $id,
            contract: $contract,
            description: $description,
            level: $level,
            estimate: $estimate,
            unit: $unit,
            implementations: ::std::vec![
                $crate::Candidate { id: $reference_id, case: $reference }
                $($(, $crate::Candidate { id: $candidate_id, case: $candidate })*)?
            ],
            parameters: ::std::vec![$($parameter),*],
            workloads: ::std::vec![
                $($crate::Workload::parse($manifest).expect("workload manifest")),*
            ],
            generate: $generate,
            equivalence: $equivalence,
            invariants: $invariants,
            work: $work,
            test_only: false,
        }
    };
}

/// A `#[test]` running every implementation (or the listed ones) of a suite
/// over a parameter grid and its workloads.
///
/// Expands to a test calling [`testing::check_suite`](crate::testing::check_suite).
#[macro_export]
macro_rules! spectra_test {
    (
        name: $name:ident,
        suite: $suite:expr,
        $(implementations: [$($implementation:expr),* $(,)?],)?
        parameters: { $($parameter:ident: [$($value:expr),* $(,)?]),* $(,)? }
        $(, seed: $seed:expr)? $(,)?
    ) => {
        #[test]
        fn $name() {
            let seed: u64 = [$($seed,)? 1][0];
            $crate::testing::check_suite(
                &$suite,
                &[$($($implementation),*)?],
                &[$((
                    ::core::stringify!($parameter),
                    ::std::vec![$($crate::Value::from($value)),*],
                )),*],
                seed,
            );
        }
    };
}

/// A Criterion benchmark function, to list in `criterion_group!`.
///
/// Forms:
/// - `suite: expr` benchmarks every implementation on the suite's workloads.
/// - `name, inputs, operation, unit` measures `operation(&input)` per input,
///   with throughput `unit(input count)`.
/// - with `setup`, fresh state is built for every sample, outside the timer,
///   and `operation(&mut state, &inputs)` is measured.
#[macro_export]
macro_rules! spectra_bench {
    ($function:ident, suite: $suite:expr $(,)?) => {
        fn $function(c: &mut $crate::criterion::Criterion) {
            $crate::bench::suite(c, &$suite, &[]);
        }
    };
    (
        $function:ident, name: $name:expr, setup: $setup:expr, inputs: $inputs:expr,
        operation: $operation:expr, unit: $unit:ident $(,)?
    ) => {
        fn $function(c: &mut $crate::criterion::Criterion) {
            let inputs = $inputs;
            let mut setup = $setup;
            let mut operation = $operation;
            let mut group = c.benchmark_group($name);
            group.throughput($crate::criterion::Throughput::$unit(inputs.len() as u64));
            group.bench_function("stateful", |b| {
                b.iter_batched_ref(
                    &mut setup,
                    |state| ::std::hint::black_box(operation(state, &inputs)),
                    $crate::criterion::BatchSize::SmallInput,
                )
            });
            group.finish();
        }
    };
    (
        $function:ident, name: $name:expr, inputs: $inputs:expr,
        operation: $operation:expr, unit: $unit:ident $(,)?
    ) => {
        fn $function(c: &mut $crate::criterion::Criterion) {
            let inputs = $inputs;
            let mut operation = $operation;
            let mut group = c.benchmark_group($name);
            group.throughput($crate::criterion::Throughput::$unit(inputs.len() as u64));
            group.bench_function("stateless", |b| {
                b.iter(|| {
                    for input in &inputs {
                        let _ = ::std::hint::black_box(operation(::std::hint::black_box(input)));
                    }
                })
            });
            group.finish();
        }
    };
}

/// Differential check of two functions over inputs.
///
/// ```
/// use spectra_bench_support::{spectra_compare, verify::exact};
/// spectra_compare! {
///     reference: |x: &u32| x * 2,
///     candidate: |x: &u32| x << 1,
///     inputs: 0..10u32,
///     equivalence: exact,
/// }
/// ```
#[macro_export]
macro_rules! spectra_compare {
    (
        reference: $reference:expr, candidate: $candidate:expr,
        inputs: $inputs:expr, equivalence: $equivalence:expr $(,)?
    ) => {{
        let reference = $reference;
        let candidate = $candidate;
        let equivalence = $equivalence;
        for (position, input) in ::core::iter::IntoIterator::into_iter($inputs).enumerate() {
            let expected = reference(&input);
            let actual = candidate(&input);
            if let ::core::result::Result::Err(mismatch) = equivalence(&expected, &actual) {
                ::core::panic!("input {position} ({input:?}): {mismatch}");
            }
        }
    }};
}
