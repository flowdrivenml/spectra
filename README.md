<p align="center">
  <img src="assets/readme-emblem.webp" width="420" alt="Spectra emblem: a serpent coiled around a candlestick inside a triangle, beneath a watching eye">
</p>

<h1 align="center">Spectra</h1>

<p align="center">
  <em>Vide quod latet</em> · See what the tape hides
</p>

<p align="center">
  <strong>A high-performance Rust engine for market microstructure computation, feature engineering and market visualization.</strong><br>
  Proposed architecture: the engine is not implemented yet. Data preparation code exists, unreleased.
</p>

<p align="center">
  <a href="https://flowdrivenml.github.io/spectra/"><strong>Documentation website</strong></a> ·
  <a href="https://flowdrivenml.github.io/spectra/proposal/executive-summary/">Proposal</a> ·
  <a href="https://flowdrivenml.github.io/spectra/features/sampling/laboratory/">Sampling laboratory</a> ·
  <a href="https://flowdrivenml.github.io/spectra/benchmarking/">Benchmarking</a> ·
  <a href="https://flowdrivenml.github.io/spectra/collaboration/start-here/">Start here to collaborate</a>
</p>

## Status

| Part                               | State                                                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Design proposal and specifications | Published on the [documentation website](https://flowdrivenml.github.io/spectra/), open for discussion      |
| Normalization, merge, conversion   | Rust crate, unreleased; see the [documentation](https://flowdrivenml.github.io/spectra/documentation/next/) |
| Proposed computation engine        | **Not implemented**                                                                                         |
| Sampling demonstrations            | Reference code in [`docs/`](docs/) for the website only, not the engine                                     |
| Earlier Python toolkit             | Kept as legacy in [`legacy/python-v1/`](legacy/python-v1/)                                                  |

No performance figure is claimed: nothing has been benchmarked. No license has been adopted for the repository yet; [Apache-2.0 is proposed](https://flowdrivenml.github.io/spectra/collaboration/licensing-and-independence/).

## Proposed architecture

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

Acquisition, statistical selection, models and trading stay outside the engine. See the [proposed architecture](https://flowdrivenml.github.io/spectra/proposal/architecture/).

## Existing engineering foundations

Spectra would not start from nothing, and most of it does not exist yet. Normalization, merge and conversion have been copied from FinThesis into the crate at the repository root ([provenance](PROVENANCE.md)).

| Source                                                                         | What it offers                                               | Proposed relationship   |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------ | ----------------------- |
| [FinThesis](https://github.com/flowdrivenml/finthesis)                         | Rust normalization, merge, order book and Parquet processing | Extract and adapt       |
| [Toxicflow](https://github.com/FaiyazEnayet/toxicflow), an independent project | Indicators, causal replay, gap handling, verification method | Reference and benchmark |
| [Legacy Spectra](legacy/python-v1/)                                            | Python feature experience and architecture lessons           | Redesign                |

Details: [component matrix](https://flowdrivenml.github.io/spectra/foundations/component-matrix/).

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

## Feature engineering

Features are specified before they are coded: inputs, state, parameters, availability time and validity. Planned families are [structural data](https://flowdrivenml.github.io/spectra/features/structural-data/), [spatial representations](https://flowdrivenml.github.io/spectra/features/spatial/), [order flow](https://flowdrivenml.github.io/spectra/features/order-flow/), [liquidity and market impact](https://flowdrivenml.github.io/spectra/features/liquidity-and-impact/), [toxicity](https://flowdrivenml.github.io/spectra/features/toxicity/) and [statistical operators](https://flowdrivenml.github.io/spectra/features/statistical-operators/).

## Execution engine

A proposed [computation graph](https://flowdrivenml.github.io/spectra/execution/computational-graph/) calculates shared upstream work once, for historical and incrementally supplied events, within a memory budget. Scheduler and hardware backend are [undecided](https://flowdrivenml.github.io/spectra/execution/). The first experiment is a [benchmark on Toxicflow's parameter grid](https://flowdrivenml.github.io/spectra/execution/benchmarking/).

## Visualization engine

A later, exploratory component for [replay and market views](https://flowdrivenml.github.io/spectra/visualization/) over events, book state, boundaries and features.

## Development roadmap

Proposed order, without dates. Each step depends on the [open decisions](https://flowdrivenml.github.io/spectra/decisions/).

1. Review specifications and record decisions.
2. Run the first benchmark: shared intermediates with exact output parity.
3. Fix the canonical event, state and validity contracts.
4. Implement sampling and a first set of features, with reference tests.
5. Build the execution engine: graph, scheduling, memory limits, incremental parity.
6. Add replay and visualization.

## Collaboration

Contributions to mathematics, data engineering, Rust performance, verification and visualization are welcome, as is disagreement with the proposal.

- [Start here](https://flowdrivenml.github.io/spectra/collaboration/start-here/): the immediate proposal on one page.
- [Open questions](https://flowdrivenml.github.io/spectra/decisions/): the decision register.
- [Collaboration and governance](https://flowdrivenml.github.io/spectra/collaboration/): a proposal, not an agreement.

## Legacy Python implementation

[`legacy/python-v1/`](legacy/python-v1/) holds the original market data aggregation toolkit: exchange adapters, price-level aggregation and cross-exchange synthesis. Its [README](legacy/python-v1/README.md) includes a postmortem of its fixed one-minute bars. It is separate from the proposed engine.

## Benchmarking and autotuning (proposed)

Implementations of one contract should be interchangeable, verified for correctness first and compared on measured performance second. The [proposal](https://flowdrivenml.github.io/spectra/benchmarking/) covers the component registry, workloads, optimization and an [explorer on illustrative data](https://flowdrivenml.github.io/spectra/benchmarking/explorer/). Nothing in it has been implemented or measured.

## Feature catalogue (specifications)

The [features section](https://flowdrivenml.github.io/spectra/features/) specifies several hundred features and operators with formulas, worked examples and browser demonstrations on illustrative data, a [searchable catalogue](https://flowdrivenml.github.io/spectra/features/foundations/catalogue/) and a [mathematical review](https://flowdrivenml.github.io/spectra/features/development/mathematical-review/) of the original drafts. None of it is an engine implementation.

The catalogue includes [spatial support and resistance](https://flowdrivenml.github.io/spectra/features/support-resistance/) with a causal [replay laboratory](https://flowdrivenml.github.io/spectra/features/support-resistance/laboratory/). Its readings are labelled hypotheses; none has been shown to predict anything.

Diagrams on the site share one style, drawn by `docs/components/diagrams/spectra.tsx`.

## The crate

The repository root holds one Rust crate, `spectra`, with the normalization, merge and conversion code copied from [FinThesis](https://github.com/flowdrivenml/finthesis) (see [PROVENANCE.md](PROVENANCE.md)). It is not the computation engine described by the proposal: features, sampling and execution planning are not implemented.

```sh
cargo build
cargo test   # a debug build of all tests can use tens of GB
```

The binaries are `spectra-normalize`, `spectra-merge` and `spectra-convert`.

## Terminal demonstration

A Ratatui prototype of the proposed Spectra Terminal, running on simulated data with no engine behind it:

```sh
cargo run --example terminal
```

The same screens can be tried in the [web preview](https://flowdrivenml.github.io/spectra/terminal/preview/). The proposed [canonical data architecture](https://flowdrivenml.github.io/spectra/canonical/) and [TOML configuration](https://flowdrivenml.github.io/spectra/configuration/) are design documents; the crate does not read that configuration yet.

## Visualization

The [visualization section](https://flowdrivenml.github.io/spectra/visualization/) proposes conventional and experimental views of market data, with a [browser laboratory](https://flowdrivenml.github.io/spectra/visualization/laboratory/) on invented data. A small native prototype draws a historical liquidity field with wgpu; its dependencies are only built when asked for:

```sh
cargo run --release --features visualization --example visualization
```

## Performance engineering (proposed)

The [performance engineering section](https://flowdrivenml.github.io/spectra/performance/) sets out how the engine should reach high throughput and low latency, and which experiments would test each choice. No measurements exist yet.

## Multi-stream and multi-venue (proposed)

The [multi-stream architecture](https://flowdrivenml.github.io/spectra/multi-stream/), [multi-venue features](https://flowdrivenml.github.io/spectra/multi-venue/features/) and [multi-venue sampling](https://flowdrivenml.github.io/spectra/multi-venue/sampling/) sections describe computation across instruments and venues, with causal alignment. Their examples use invented data.

## Experimental market data

You can already download real historical trades and order book updates with the [acquisition scripts](scripts/acquisition/README.md), which use FinThesis. They are working utilities, separate from the proposed Spectra engine.

## Working on the documentation

The website is in [`docs/`](docs/); see the [contributor guide](docs/README.md).
