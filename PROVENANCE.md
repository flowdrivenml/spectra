# Provenance

The Rust crate at the repository root (`Cargo.toml`, `src/`, `tests/`,
`data/.config/`) is copied and adapted from the FinThesis engine.

- Source repository: FinThesis (same owner), branch `origin/main`
- Source commit: `e8e191bbcfffab3726f6df478be170bd51e1e2dc` (2026-12-25)
- Source licence: Apache License 2.0 (FinThesis `LICENSE`; no `NOTICE` file).
  Spectra has not yet chosen a licence, and this file does not choose one. If the
  code is distributed, Apache 2.0 section 4 asks for a copy of the licence, a
  statement that files were changed, and retention of existing notices.

FinThesis files were modified as described below.

## Path mapping

| FinThesis | Spectra |
| --- | --- |
| `engine/src/lab/normalize/` (without `benchmark/`) | `src/normalize/` |
| `engine/src/shared/normalization/` | `src/normalize/schema/` |
| `engine/src/lab/normalize/benchmark/measure.rs` (part) | `src/normalize/progress/measure.rs` |
| `engine/src/lab/merge/` | `src/merge/` |
| `engine/src/shared/merge/` (was crate `finthesis-merge-core`) | `src/merge/heads/` |
| `engine/src/lab/convert/` | `src/convert/` |
| `engine/src/shared/conversion/` | `src/convert/values/` |
| `engine/src/lab/config/` | `src/config/` |
| `engine/src/lab/job/` | `src/job/` |
| `engine/src/shared/historical/` | `src/runtime/` |
| `engine/src/shared/{domain,error,formats,io,persistence,validation}/` | `src/{domain,error,formats,io,persistence,validation}/` |
| `engine/src/shared/workspace.rs` | `src/workspace.rs` |
| `engine/src/bin/finthesis-{normalize,merge,convert}.rs` | `src/bin/spectra-{normalize,merge,convert}.rs` |
| `engine/tests/` | `tests/` |
| `data/.config/engine/normalize/profiles/` | the same path |
| `docs/content/examples/{catalogue,bring-your-own-data}/` (not the Markdown) | `tests/fixtures/examples/` |

## What changed

Algorithms and numerics were not rewritten.

- One package, `spectra`. `lib.rs` is new, and the upstream alias paths
  (`shared::`, `historical::`, `storage::`, `book`, `process` and so on) are gone.
  Imports were rewritten to match, then formatted with `rustfmt`.
- The `historical` and `parquet` features were removed: that code is always
  built. `normalization-test-hooks`, `historical-real-tests` and
  `historical-full-tests` are kept.
- The `monitor-tui` feature and all code behind it were removed. The binaries
  behave like upstream built without it; `--tui` is refused.
- `spectra-normalize` no longer has `--inspect-source` or `--clean-source`.
- Binaries and their usage text were renamed.
- Workspace discovery looks for `data/.config/engine` instead of the FinThesis
  checkout layout.
- Tests resolve paths from the repository root. Absolute paths of a developer
  machine in JSON fixtures and one test were replaced with `/srv/recorded`.
- `chrono-tz` and `dbn` were dropped, and `tempfile` is a development dependency.
- `Cargo.lock` started from the upstream lock file.

## Not copied

- `engine/src/lab/clean/` (import of users' own files)
- Benchmark harnesses and their binaries, including `build.rs`
- `engine/src/tui/`, `engine/src/shared/terminal/` (except as listed under
  "Terminal demonstration")
- `engine/src/research/` (normalize, merge and convert do not depend on it)
- `engine/examples/`
- Tests for the above; tests that need FinThesis' Python front end; the check of
  its published profile schema; and one depth test that used the benchmark
  verifier

## Terminal demonstration

`examples/terminal/` is a simulated interface and is not part of the library.
From the same source commit:

| FinThesis | Spectra | Change |
| --- | --- | --- |
| `engine/src/shared/terminal/guard.rs` and `interrupt.rs` | `examples/terminal/guard.rs` | Merged into one file; adapted |

Its palette module, panel helper and dictionary encoding of exported cells follow
ideas of `palette.rs`, `widgets.rs` and `engine/src/tui/frames.rs`; that code was
written for Spectra.

## Names

The error type is `SpectraError`, and environment variables, console headings and
temporary names use the `spectra` prefix. The `finthesis_one_instrument` job field,
the `marketforge_*` fields and identity strings in `src/config/wire.rs`, and the
depth book fingerprint version are kept: they are part of the persisted format.

The upstream licence text is reproduced in `LICENSES/FinThesis-Apache-2.0.txt`. It covers the code copied from FinThesis. It does not decide the licence of Spectra as a whole.
