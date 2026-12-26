# Moving to the workspace layout

The single crate became a workspace: libraries under `crates/`, the program in
`apps/spectra`, examples in `examples/`. [coverage-map.md](coverage-map.md)
records where each test file went.

| Before | Now |
| --- | --- |
| `spectra-normalize <options>` | `spectra normalize <options>` |
| `spectra-merge <options>` | `spectra merge <options>` |
| `spectra-convert <options>` | `spectra convert <options>` |
| `spectra-components <command>` | `spectra components <command>` |
| | `spectra run`, `validate`, `plan`, `config` (new) |
| `cargo run --example NAME` | `cargo run -p spectra-examples --example NAME` |
| `cargo test --test historical_merge` | `cargo test -p spectra-historical --test merge` |
| `use spectra::merge::…` | the crate that owns it, such as `spectra_merge` |

Options, job documents and dataset formats are unchanged. The library's single
`spectra` crate no longer exists; callers name the component crates.

Not moved: the job engine stays one crate, `spectra-historical`.
`spectra run` does not yet do what the job commands do: overlap
reconciliation, checkpoints, coverage evidence, XLSX and scalar snapshot
sources.

## Old configurations

[`configs/`](../configs/README.md) replaces these. They are kept unchanged:

| Folder | What it is | State |
| --- | --- | --- |
| `configs/crypto-example` | the first project layout | obsolete; still runs, and tests use it |
| `configs/components` | component selection for `spectra components` | its schema differs from the project's; that command still reads it |

To bring one back, express its settings as profiles under `configs/offline/`.
