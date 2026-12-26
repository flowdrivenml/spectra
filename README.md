<p align="center">
  <img src="assets/readme-emblem.webp" width="420" alt="Spectra emblem: a serpent coiled around a candlestick inside a triangle, beneath a watching eye">
</p>

<h1 align="center">Spectra</h1>

<p align="center">
  <em>Vide quod latet</em> · See what the tape hides
</p>

<p align="center">
  <strong>A high-performance Rust engine for market microstructure computation, feature engineering and market visualization.</strong><br>
  Data preparation is implemented, unreleased. The computation engine is not implemented yet.
</p>

<p align="center">
  <a href="https://flowdrivenml.github.io/spectra/"><strong>Documentation website</strong></a> ·
  <a href="https://flowdrivenml.github.io/spectra/proposal/executive-summary/">Proposal</a> ·
  <a href="https://flowdrivenml.github.io/spectra/features/sampling/laboratory/">Sampling laboratory</a> ·
  <a href="https://flowdrivenml.github.io/spectra/benchmarking/">Benchmarking</a> ·
  <a href="https://flowdrivenml.github.io/spectra/documentation/next/">Implementation documentation</a>
</p>

Spectra computes market microstructure quantities from recorded trades and order book updates. Its design rests on three rules: every value has a stated availability time, missing or unreliable data is never silently bridged, and shared intermediate work is computed once.

## Status

| Part | State |
| --- | --- |
| Data preparation: normalization, merging, currency conversion | Implemented as a Rust workspace with one program, `spectra`, unreleased |
| Computation engine: sampling, features, graph execution | **Not implemented** |
| Specifications and design proposal | Published on the [documentation website](https://flowdrivenml.github.io/spectra/) |
| Sampling and feature demonstrations | Reference code in [`docs/`](docs/) for the website, not the engine |
| Terminal and visualization | Prototypes on invented data |

Nothing has been released or independently verified. Individual components have one [recorded benchmark run](https://flowdrivenml.github.io/spectra/documentation/next/testing/measurements/) on a single machine; it is not a performance guarantee. No licence has been adopted for the repository yet; see the [open decisions](https://flowdrivenml.github.io/spectra/decisions/).

## What it does

| Stage | Behaviour | Documentation |
| --- | --- | --- |
| Normalization | Turns exchange-specific trade and depth recordings into canonical Parquet, driven by format profiles | [Normalization](https://flowdrivenml.github.io/spectra/documentation/next/normalization/) |
| Merging | Places several streams on one deterministic chronological or causal timeline | [Merging](https://flowdrivenml.github.io/spectra/documentation/next/merging/) |
| Conversion | Values events in a common quote currency using only strictly earlier reference trades | [Conversion](https://flowdrivenml.github.io/spectra/documentation/next/conversion/) |
| Integrity | Validates records and sequences, records violations, publishes manifests and checksums | [Integrity](https://flowdrivenml.github.io/spectra/documentation/next/normalization/integrity/) |

Normalization, merging and conversion are also usable as [components](https://flowdrivenml.github.io/spectra/documentation/next/components/architecture/) in memory, selected by type or from TOML, and tested and benchmarked with the [framework in `benchmarks/`](benchmarks/README.md).

```sh
cargo run -p spectra -- plan --config configs/offline/run.toml
cargo run -p spectra -- run  --config configs/offline/run.toml
```

The [example run](configs/offline/run.toml), described in [`configs/`](configs/README.md), prices two markets in USDT. [`spectra run`](https://flowdrivenml.github.io/spectra/documentation/next/reference/pipeline/) processes it in one process; the job commands `spectra normalize`, `merge` and `convert` handle historical archives with reconciliation and checkpoints. The components are [separate crates](https://flowdrivenml.github.io/spectra/documentation/next/reference/workspace/) a program can use on their own.

```sh
cargo build                  # libraries and the spectra program
cargo test --workspace       # a debug build of all tests can use tens of GB
```

The binaries are `spectra-normalize`, `spectra-merge` and `spectra-convert`. Start with [getting started](https://flowdrivenml.github.io/spectra/documentation/next/getting-started/). What needs rework and what is missing is listed under [current capabilities](https://flowdrivenml.github.io/spectra/proposal/capabilities/).

## Architecture

```mermaid
flowchart LR
    A[Recordings and feeds] --> B[Preparation]
    B --> C[Market state]
    B --> D[Sampling]
    C --> E[Features]
    D --> E
    E --> F[Research environments]
    E --> G[Visualization]
```

Acquisition, statistical selection, models and trading stay outside the engine. See the [proposed architecture](https://flowdrivenml.github.io/spectra/proposal/architecture/) and [canonical data design](https://flowdrivenml.github.io/spectra/canonical/).

## Sampling methodologies

A sampling rule decides when a row is emitted. The catalogue specifies 24 constructions:

| Family         | Constructions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standard       | [time](https://flowdrivenml.github.io/spectra/features/sampling/time-bars/), [tick](https://flowdrivenml.github.io/spectra/features/sampling/tick-bars/), [volume](https://flowdrivenml.github.io/spectra/features/sampling/volume-bars/), [dollar](https://flowdrivenml.github.io/spectra/features/sampling/dollar-bars/)                                                                                                                                                                                |
| Imbalance      | [tick](https://flowdrivenml.github.io/spectra/features/sampling/tick-imbalance-bars/), [volume](https://flowdrivenml.github.io/spectra/features/sampling/volume-imbalance-bars/), [dollar](https://flowdrivenml.github.io/spectra/features/sampling/dollar-imbalance-bars/)                                                                                                                                                                                                                               |
| Run            | [tick](https://flowdrivenml.github.io/spectra/features/sampling/tick-run-bars/), [volume](https://flowdrivenml.github.io/spectra/features/sampling/volume-run-bars/), [dollar](https://flowdrivenml.github.io/spectra/features/sampling/dollar-run-bars/)                                                                                                                                                                                                                                                 |
| Price movement | [range](https://flowdrivenml.github.io/spectra/features/sampling/range-bars/), [directional change](https://flowdrivenml.github.io/spectra/features/sampling/directional-change-bars/), [CUSUM](https://flowdrivenml.github.io/spectra/features/sampling/cusum-bars/)                                                                                                                                                                                                                                     |
| Absorption     | [absorption imbalance](https://flowdrivenml.github.io/spectra/features/sampling/absorption-imbalance-bars/), [absorption run](https://flowdrivenml.github.io/spectra/features/sampling/absorption-run-bars/)                                                                                                                                                                                                                                                                                              |
| Generalized    | [event count](https://flowdrivenml.github.io/spectra/features/sampling/event-count-bars/), [order flow imbalance](https://flowdrivenml.github.io/spectra/features/sampling/order-flow-imbalance-bars/), [price variation](https://flowdrivenml.github.io/spectra/features/sampling/price-variation-bars/), [liquidity turnover](https://flowdrivenml.github.io/spectra/features/sampling/liquidity-turnover-bars/), [surprisal](https://flowdrivenml.github.io/spectra/features/sampling/surprisal-bars/) |
| Experimental   | [two-sided volume](https://flowdrivenml.github.io/spectra/features/sampling/two-sided-volume-bars/), [spread recovery](https://flowdrivenml.github.io/spectra/features/sampling/spread-recovery-bars/), [liquidity cost](https://flowdrivenml.github.io/spectra/features/sampling/liquidity-cost-bars/), [cross-venue divergence](https://flowdrivenml.github.io/spectra/features/sampling/cross-venue-divergence-bars/)                                                                                  |

Absorption bars build on the [absorption impulse](https://flowdrivenml.github.io/spectra/features/sampling/absorption-impulse/). Start with the [overview](https://flowdrivenml.github.io/spectra/features/sampling/), or [define your own rule](https://flowdrivenml.github.io/spectra/features/sampling/custom-rules/).

## Features

Features are specified before they are coded: inputs, state, parameters, availability time and validity. The [features section](https://flowdrivenml.github.io/spectra/features/) covers [structural data](https://flowdrivenml.github.io/spectra/features/structural-data/), [spatial representations](https://flowdrivenml.github.io/spectra/features/spatial/), [order flow](https://flowdrivenml.github.io/spectra/features/order-flow/), [liquidity and market impact](https://flowdrivenml.github.io/spectra/features/liquidity-and-impact/), [toxicity](https://flowdrivenml.github.io/spectra/features/toxicity/) and [statistical operators](https://flowdrivenml.github.io/spectra/features/statistical-operators/), with formulas, worked examples and a [searchable catalogue](https://flowdrivenml.github.io/spectra/features/foundations/catalogue/). None of it is an engine implementation.

## Execution and performance

A proposed [computation graph](https://flowdrivenml.github.io/spectra/execution/computational-graph/) calculates shared upstream work once, for historical and incrementally supplied events, within a memory budget. Implementations of one contract are to be interchangeable, checked for correctness first and compared on measured performance second. See [execution](https://flowdrivenml.github.io/spectra/execution/), [performance engineering](https://flowdrivenml.github.io/spectra/performance/) and [benchmarking](https://flowdrivenml.github.io/spectra/benchmarking/). Nothing in them has been measured.

Computation across instruments and venues is described under [multi-stream architecture](https://flowdrivenml.github.io/spectra/multi-stream/) and [multi-venue features](https://flowdrivenml.github.io/spectra/multi-venue/features/).

## Terminal and visualization

```sh
cargo run -p spectra-examples --example terminal
cargo run --release -p spectra-examples --features visualization --example visualization
```

Both run on invented data with no engine behind them. The terminal screens can also be tried in the [web preview](https://flowdrivenml.github.io/spectra/terminal/preview/), and the proposed views in the [browser laboratory](https://flowdrivenml.github.io/spectra/visualization/laboratory/).

## Historical market data

The [acquisition scripts](scripts/acquisition/README.md) download original exchange archives of trades and L2 order book updates. A dataset is identified by exchange, instrument, event type, interval and file checksum; see [market data](https://flowdrivenml.github.io/spectra/documentation/next/tools/market-data/).

## Roadmap

Proposed order, without dates.

1. Review specifications and record decisions.
2. Run the first benchmark: shared intermediates with exact output parity.
3. Fix the canonical event, state and validity contracts.
4. Implement sampling and a first set of features, with reference tests.
5. Build the execution engine: graph, scheduling, memory limits, incremental parity.
6. Add replay and visualization.

## Development

[DEVELOPMENT.md](DEVELOPMENT.md) describes the working loop and [`docs/`](docs/README.md) the website. A local tool tracks which components have been read, which have not and which changed since:

```sh
./scripts/review/review status
./scripts/review/review pending --critical
```

It is a personal record, not proof of correctness; see the [review tool](https://flowdrivenml.github.io/spectra/documentation/next/tools/review/).
