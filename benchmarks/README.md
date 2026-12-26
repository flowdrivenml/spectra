# Testing and benchmarking Spectra

Define a computation once as a **suite**, then reuse it for correctness tests,
Criterion benchmarks, isolated trials and Python studies. Run every command
from the repository root.

**Just implemented something? Go to
[the cookbook](#i-just-implemented-a-new-component-what-do-i-do-next).**

## 1. What the framework provides

| You write | You get |
| --- | --- |
| input generator, one `prepare` function per implementation, how to compare | tests over parameter grids, differential checks against the reference, Criterion groups, a JSON trial runner, Python studies, statistics, reports |

## 2. Installation and prerequisites

- A Rust toolchain. Nothing else is needed for tests and benchmarks.
- For studies: Python 3.11 or newer and [uv](https://docs.astral.sh/uv/).

```sh
uv sync --project benchmarks/python                  # studies
uv sync --project benchmarks/python --all-extras     # plus Optuna
```

The framework is two workspace crates that are not default members, so a plain
`cargo build` or `cargo test` of Spectra compiles none of it.

## 3. Running the first correctness test

```sh
cargo test -p spectra-bench                          # every suite, framework, properties
cargo test -p spectra-bench --test suites merge      # one suite
cargo test --test components                         # Spectra's component conformance
```

## 4. Running the first microbenchmark

```sh
cargo bench -p spectra-bench -- decode.price
cargo bench -p spectra-bench -- --test               # one iteration each, a smoke test
```

## 5. Running the first Python study

```sh
uv run --project benchmarks/python spectra-study run benchmarks/studies/merge-strategies.toml
```

The first run builds `spectra-bench` in release mode. Results go to
`bench-results/` (ignored by git). Other commands:

```sh
uv run --project benchmarks/python spectra-study list
uv run --project benchmarks/python spectra-study describe merge.head_selection
```

## 6. Repository structure

```text
benchmarks/
  support/     generic framework: suites, macros, comparison, measurement
  runner/      Spectra's suites (src/suites/), spectra-bench, Criterion, tests
  workloads/   TOML workload manifests
  studies/     TOML study definitions
  examples/    templates; compiled and tested by runner/tests/templates.rs
  python/      the spectra_bench package and its tests
```

The one-shot runner is also usable by itself:

```sh
cargo run --release -p spectra-bench -- list
cargo run --release -p spectra-bench -- describe merge.head_selection
cargo run --release -p spectra-bench -- verify --suite merge.head_selection
cargo run --release -p spectra-bench -- run --suite merge.head_selection \
    --implementation linear_scan --set streams=32 --iterations 20
cargo run --release -p spectra-bench -- validate --suite decode.price --set prices=10
```

`run` and `verify` print JSON on stdout. Exit status: `0` verified, `2` a trial
did not verify, `1` usage error.

## 7. Defining a new workload

A manifest names a suite, a seed and parameter values
([`examples/workload.toml`](examples/workload.toml)):

```toml
[workload]
id = "example.sum.small.v1"
suite = "example.sum"
kind = "generated"          # fixture, generated, adversarial or recorded
description = "one thousand small integers"
generator_version = 1       # bump when the generator's output changes
seed = 42

[workload.parameters]
elements = 1000
```

Built-in manifests live in `workloads/manifests/` and are listed in a suite's
`workloads` with `include_str!`. An unlisted manifest runs with
`spectra-bench run --suite example.sum --manifest path.toml`.

## 8. Creating deterministic fixtures

`generate: |params, seed| -> Result<Input, String>` must depend only on its
arguments. Use `super::Rng::new(seed)` in `runner/src/suites/`. The input type
implements `Hash`; its SHA-256 is recorded with every result, and results with
different digests are refused as a comparison. If a field cannot be hashed,
implement `Hash` over the source it was built from (see `TradeInput` in
`suites/normalization.rs`). Generated data is for correctness and controlled
experiments; it is not representative of a market.

## 9. Registering a new implementation

Add one line to the suite:

```rust
candidates: ["unrolled" => |input: Arc<Vec<u64>>, _| {
    Box::new(move || sum_unrolled(&input))
}],
```

Tests, benchmarks, the runner and studies pick it up. A merge strategy must
also be described in `src/registry/catalog.rs` to be selectable from TOML; a
test fails if a registered merge strategy has no suite candidate.

## 10. Writing a reusable correctness suite

The whole template is [`examples/stateless_suite.rs`](examples/stateless_suite.rs):

```rust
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
        work: |input| Work { operations: 1, events: input.len() as u64, bytes: 8 * input.len() as u64 },
    }
}
```

Then generate tests:

```rust
spectra_test!(
    name: stateless,
    suite: stateless_suite::suite(),
    parameters: { elements: [0, 1, 7, 1000] },
);
```

This runs every implementation on every combination and on each manifest
workload (recorded ones excepted). `implementations: ["unrolled"],` restricts
it and `seed: 7` changes the seed. A failure names the suite, implementation,
reference, workload, parameters, seed, first mismatch and a command to
reproduce it.

`equivalence` and `invariants` return `Result<(), Mismatch>`. Ready-made
comparisons in `spectra_bench_support::verify`:

| Function | Use |
| --- | --- |
| `exact`, `exact_sequence` | integers, decimals, ticks, timestamps, keys, events, state |
| `logical` | different representations compared through decoded values |
| `Tolerance { absolute, relative, nan_equals_nan }` | floating point only |

`Tolerance` accepts `|a - e| <= absolute + relative * max(|a|, |e|)`. Infinities
match only themselves, `-0.0` matches `0.0`, NaN matches NaN only when asked,
and a missing value matches only a missing value.

## 11. Writing a differential test

For two functions, without a suite:

```rust
spectra_compare! {
    reference: |x: &u32| u64::from(*x) * 2,
    candidate: |x: &u32| u64::from(*x) << 1,
    inputs: [0, 1, u32::MAX],
    equivalence: exact,
}
```

## 12. Writing property-based tests

Proptest is an ordinary dependency of the runner's tests
(`runner/tests/properties.rs` has round trips, strategy equivalence, rejection
and atomicity):

```rust
proptest! {
    #[test]
    fn a_sum_does_not_depend_on_order(mut values in prop::collection::vec(0_u64..1_000, 0..100)) {
        let forward: u64 = values.iter().sum();
        values.reverse();
        prop_assert_eq!(forward, values.iter().sum::<u64>());
    }
}
```

Failures shrink and are saved in a `proptest-regressions` file; commit it.

## 13. Benchmarking a stateless operation

A suite is benchmarked by one line in `runner/benches/components.rs`, which you
then add to `criterion_group!`:

```rust
spectra_bench!(decode_price, suite: decode::suite());
```

Without a suite:

```rust
spectra_bench!(
    parse,
    name: "numeric.parse_decimal",
    inputs: vec!["1.5", "84500.12"],
    operation: |text: &&str| text.parse::<rust_decimal::Decimal>(),
    unit: Elements,
);
```

`unit` is a Criterion throughput kind: `Elements` or `Bytes` (of the input count).

## 14. Benchmarking a stateful operation

`prepare` builds the state and returns the measured closure, so each sample
gets fresh state ([`examples/stateful_suite.rs`](examples/stateful_suite.rs)):

```rust
reference: "rescan" => |input: Arc<Vec<u64>>, _| {
    let mut window = VecDeque::with_capacity(WINDOW);      // setup, not measured
    Box::new(move || input.iter().map(|&v| rescan(&mut window, v)).collect())
},
```

Without a suite, give `setup`; the operation receives `&mut state` and `&inputs`:

```rust
spectra_bench!(
    pushes,
    name: "example.push",
    setup: Vec::<u64>::new,
    inputs: vec![1_u64, 2, 3],
    operation: |state: &mut Vec<u64>, inputs: &Vec<u64>| state.extend(inputs),
    unit: Elements,
);
```

## 15. Excluding setup from measurements

- Input generation is in `generate`; it runs once.
- State, sources and buffers are built in the body of `prepare`.
- Only the returned closure is timed. Its output is dropped after the timer, so
  return large results instead of dropping them inside.
- Do not clone input inside the closure unless cloning is the subject; the input
  is an `Arc`.
- No logging or file access in the closure.

## 16. Comparing multiple implementations

```sh
cargo run --release -p spectra-bench -- run --suite representation.encode_trade
uv run --project benchmarks/python spectra-study run benchmarks/studies/normalization.toml
```

Criterion's distribution is of aggregate batch times. It is not per-event
latency, and no percentile latency can be derived from it.

## 17. Adding parameters

```rust
ParameterSpec::integer("streams", 8, (1, 4096), "number of sources"),
ParameterSpec::float("collision_rate", 0.1, (0.0, 1.0), "chance of a repeated time"),
ParameterSpec::choice("activity", &["uniform", "uneven"], "events across streams"),
ParameterSpec::integer("output_capacity", 0, (0, 100_000_000), "preallocation").implementation(),
```

Read them with `params.int`, `.float`, `.text`. Kinds:

- **workload** (default): measurement conditions; results are grouped by them.
- **implementation** (`.implementation()`): how the same work is done; may be
  optimized and may differ between candidates.
- **computation** (`kind: ParameterKind::Computation`): what is computed; a
  study must fix it.

Only an implementation parameter may change without changing the input.

A study space is a value, a list, a range (`{ low, high, step }` or
`{ low, high, count, log = true }`) or a conditional
`{ values = [...], when = { activity = "uneven" } }`. Excluded combinations go in
`[search] exclude = [{ streams = 2, activity = "uneven" }]`.

## 18. Running grid search

Grid is the default:

```toml file=benchmarks/studies/normalization.toml
# Canonical profiles on identical normalized trades.
[study]
name = "representation"
suite = "representation.encode_trade"
repetitions = 7

[parameters]
rows = { low = 1000, high = 100000, count = 3, log = true }

[comparison]
baseline = "decimal"
```

The same from Python ([`examples/python_study.py`](examples/python_study.py)):

```python
from spectra_bench import Study

study = (
    Study("merge-strategies")
    .suite("merge.head_selection")
    .implementations(["binary_heap", "linear_scan"])
    .workload("merge.uniform.v1")
    .parameter("streams", [2, 8, 32])
    .repetitions(5)
    .seed(42)
)
results = study.run()
print(results.compare(baseline="binary_heap"))
```

```sh
uv run --project benchmarks/python python benchmarks/examples/python_study.py
```

Each repetition is a separate process. All candidates of a round get the same
input, in an order shuffled from the seed, one process at a time.

## 19. Running random search

```sh
uv run --project benchmarks/python spectra-study run benchmarks/studies/decode-random.toml
```

```toml
[search]
strategy = "random"
trials = 4            # configurations sampled, reproducibly, from the grid
```

From Python: `study.search("random", trials=4)`.

## 20. Running optional Optuna optimization

```sh
uv run --project benchmarks/python --extra optuna python benchmarks/examples/optuna_study.py
```

```python
results = (
    Study("merge-tuning")
    .suite("merge.head_selection")
    .implementations(["binary_heap", "linear_scan"])
    .parameter("streams", 8)
    .parameter("output_capacity", [0, 4000, 8000])
    .repetitions(3)
    .optimize(objective="ns_per_event", trials=8)
)
print(results.best)
```

Only implementations and implementation parameters are searched. A trial that
does not verify is pruned and can never be best. The search state is in the
study's `optuna.sqlite`, and `spectra-study resume` continues it.

## 21. Saving and comparing baselines

```sh
spectra() { uv run --project benchmarks/python spectra-study "$@"; }
spectra status
spectra baseline save main-merge STUDY_ID
spectra baseline list
spectra baseline compare main-merge NEWER_STUDY_ID    # exit 2 on a regression
```

The source revision may differ. Suite, metric, input digest, parameters,
verification policy, machine, compiler and build settings may not; otherwise
the comparison is refused with the differences. The threshold is
`comparison.min_improvement` (default 0.03). Do not gate merges on measurements
from shared CI runners.

## 22. Resuming interrupted studies

```sh
spectra resume STUDY_ID
```

Only trials without a `result.json` run; recorded ones, failures included, are
never replaced. Resuming is refused if the executable, commit, source diff,
machine or generated input changed: start a new study.

## 23. Reproducing a failed trial

```sh
spectra reproduce TRIAL_ID
```

It reruns the stored `request.json` and prints the new record without changing
the old one. Trial ids are the directory names under
`bench-results/studies/STUDY_ID/trials/`. A failing Rust test prints its own
`cargo run -p spectra-bench -- verify ...` command.

## 24. Reading and exporting results

```sh
spectra compare STUDY_ID --baseline binary_heap
spectra report STUDY_ID                              # summary.json and report.md
spectra export STUDY_ID --format parquet             # or json, md, csv
```

`--results DIR` (before the command) or `SPECTRA_BENCH_RESULTS` moves the results.

```text
bench-results/
  studies.sqlite            index; Store(root).reindex() rebuilds it
  baselines/NAME.json
  studies/STUDY_ID/
    definition.json  environment.json  summary.json  report.md
    exports/
    trials/TRIAL_ID/  request.json  result.json  stderr.log
```

A record's `status` is `verified`, `incorrect`, `failed`, `rejected` or
`timed_out`; only verified trials are ranked, and an implementation with any
other status in a configuration is not ranked there.

## 25. Using Polars from a Python notebook

```python
import polars as pl
from spectra_bench import Results, Store

frame = Results(Store("bench-results"), "STUDY_ID").to_polars()
summary = (
    frame.filter(pl.col("status") == "verified")
    .group_by(["implementation", "streams"])
    .agg(pl.col("ns_per_event").median())
)
```

One row per trial, with every parameter as a column and `ns_per_event`,
`ns_per_operation`, `events_per_second`, `bytes_per_second`, `median_ns`,
`cpu_ns`, `peak_rss_bytes`, `allocations`, `allocated_bytes`. Unavailable values
are null, never zero.

## 26. Benchmarking recorded market data

Recorded data is optional and never downloaded by the framework; see
`scripts/acquisition/`. The `decode.price` suite reads one price per line:

```sh
sha256sum prices.txt
cargo run --release -p spectra-bench -- run --suite decode.price \
    --set path=prices.txt --set sha256=DIGEST
```

Or commit a `kind = "recorded"` manifest holding `path` and `sha256`; recorded
workloads are skipped by tests and Criterion. A suite of your own reads files
in `generate`, so file access stays outside the measurement.

## 27. Interpreting statistical results

- One observation is one process: the median of its `iterations` samples.
  Iterations inside a process are not repetitions.
- `speedup` is baseline over candidate (above 1 favours the candidate).
- `95% interval` is a percentile bootstrap of the median of speedups paired by
  repetition.
- `improvement` / `regression`: at least 5 pairs, interval excludes 1 and the
  change is at least `min_improvement`.
- `below threshold`: distinguishable from 1 but smaller than that.
- `inconclusive`: too few pairs, or the interval includes 1.

A verdict is about this input on this machine. Outliers are kept.

## 28. Troubleshooting

| Symptom | Cause and remedy |
| --- | --- |
| `unknown suite` | `spectra-study list`; add the suite to `suites/mod.rs::all` |
| `the build changed` on resume | rebuild happened; start a new study |
| `not comparable (input_sha256 ...)` | different inputs; compare like with like |
| `inconclusive` everywhere | raise `repetitions` to 5 or more; close other programs |
| `timed_out` | raise `measurement.timeout_seconds` or shrink the input |
| allocations are null | build with `--features count-allocations` (below) |
| stale binary | unset `SPECTRA_BENCH`, or rebuild what it points to |

Allocation counting is a separate build because it slows allocation:

```sh
cargo run --release -p spectra-bench --features count-allocations --target-dir target/alloc -- \
    run --suite normalize.depth
```

`allocations` covers the last measured run only. `peak_rss_bytes` is the whole
process, and `cpu_ns` includes preparation.

## 29. Adding a custom metric

1. Add a field of type `Metric` to `Measurement` in `support/src/measure.rs` and
   fill it in `run`; use `Metric::Unavailable` with a reason when it cannot be
   read.
2. Add its key to the loop in `comparison.metrics` and to the columns in
   `Results.to_polars`.
3. To rank by it, add it to `comparison.METRICS` with `minimize` or `maximize`.

Hardware counters, latency percentiles and GPU metrics are not implemented.

## 30. Adding a new verification policy

Write `fn(&O, &O) -> Result<(), Mismatch>` and name it in the suite:

```rust
equivalence: ("same_multiset", |expected: &Vec<u64>, actual: &Vec<u64>| {
    let sorted = |v: &Vec<u64>| { let mut v = v.clone(); v.sort_unstable(); v };
    exact_sequence(&sorted(expected), &sorted(actual))
}),
```

The name is stored with results, and different policies are not compared.

---

## I just implemented a new component. What do I do next?

Suppose you added `sum_unrolled` next to `sum_reference`.

1. **Create the suite file**: copy `benchmarks/examples/stateless_suite.rs` (or
   `stateful_suite.rs`) to `benchmarks/runner/src/suites/sum.rs`, and
   `examples/workload.toml` to `benchmarks/workloads/manifests/example.sum.small.v1.toml`.
2. **Import your component** at the top of `sum.rs` (`use spectra::...;`) and
   delete the two sample functions.
3. **Construct the fixture** in `generate`, from `params` and `seed` only.
4. **Declare the expected result**: the `reference` implementation, the
   `equivalence` comparison, and `invariants` that hold without the reference.
5. **Register**: set `workloads: [include_str!("../../../workloads/manifests/example.sum.small.v1.toml")]`;
   in `suites/mod.rs` add `pub mod sum;` and `set.add(sum::suite())?;`.
6. **Generate shared tests** in `runner/tests/suites.rs`:

   ```rust
   spectra_test!(name: sum, suite: spectra_bench::suites::sum::suite(),
                 parameters: { elements: [0, 1, 7, 1000] });
   ```

7. **Run them**: `cargo test -p spectra-bench --test suites sum`
8. **Run Criterion**: add `spectra_bench!(sum_bench, suite: sum::suite());` to
   `runner/benches/components.rs`, list `sum_bench` in `criterion_group!`, then
   `cargo bench -p spectra-bench -- example.sum`
9. **Compare**: `cargo run --release -p spectra-bench -- run --suite example.sum`
10. **Sweep from Python**:

    ```python
    from spectra_bench import Study

    results = (Study("sum").suite("example.sum")
               .parameter("elements", [1_000, 100_000]).repetitions(7).run())
    print(results.compare())
    ```

11. **Export**: `results.export("sum.parquet")`, or
    `spectra export STUDY_ID --format parquet`.

Then list the new files in the component's definition under
`scripts/review/components/` and document it.

## Macro reference

| Macro | Expands to |
| --- | --- |
| `spectra_suite!` | a `Suite` struct literal |
| `spectra_test!` | a `#[test]` calling `testing::check_suite` |
| `spectra_bench!` | a `fn(&mut Criterion)` for `criterion_group!` |
| `spectra_compare!` | a block asserting equivalence over inputs |

All are `macro_rules!` in `support/src/macros.rs`; everything they call is public.

## Testing the framework itself

```sh
cargo test -p spectra-bench -p spectra-bench-support
cd benchmarks/python && uv run pytest
```

The `framework.selftest` suite holds candidates that are deliberately wrong
(`drops_last`, `panics`); tests show they are recorded, never measured, ranked
or selected.
