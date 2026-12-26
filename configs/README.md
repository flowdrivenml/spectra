# Configuration

The first line of each file says whether anything reads it:

- **supported**: the current code accepts it;
- **proposed**: a layout to review. Nothing reads it.

The venue profiles under `offline/normalization/profiles/` carry no such line.
They are supported, and editing their text changes their recorded fingerprints.

There is no new resolver, compiler or planner yet. Supported offline files are
read by the existing `spectra` commands.

## Offline: one folder per stage

```text
offline/
  run.toml           entry file; names one job
  jobs/              a job lists the profiles it composes
  inputs/            sources and instruments (data/ holds the example files)
  canonical/         decimal, compact-integer
  normalization/     field mappings; profiles/ has the venue layouts
  conversion/  merge/  integrity/  execution/  output/
  sampling/  features/   proposed
```

```sh
cargo run -p spectra -- plan --config configs/offline/run.toml
cargo run -p spectra -- run  --config configs/offline/run.toml
```

How composition works today:

- `run.toml` names the job with `pipeline = "jobs/<name>.toml"`. To keep a
  second selection, copy it to another file beside it.
- A job `include`s one profile per stage. All paths start from `offline/`.
- A job may not repeat a key that one of its profiles sets, and may not include
  two profiles that set the same key. It does override `run.toml`.
- For a single change, use `--set merge.implementation=linear_scan`.

`integrity/job-normalize.toml` and `execution/job-{merge,convert}.toml` are not
profiles. Each is a complete settings document for one job-engine command,
passed with `--config`; its first lines show how to check it.

`data/.config/engine/normalize` is a link to `offline/normalization`, which is
where the job commands look for venue profiles by default.

## Realtime: one file per component instance

```text
realtime/
  templates/                 one file per component, with its parameters
  templates/canonical/       one file per numerical profile
  instances/example/
    instance.toml            names the files of this instance
    graph.toml               connections only
    compiler.toml            fixed at build time
    memory.toml              bounds
    topology.toml            placement on threads
    components/<id>.toml     one per instance, with id and component
    runtime/                 instruments, sources, integrity, diagnostics
```

All of it is proposed. `component` is an identifier from
`spectra components list`.

## Shared parameters

A component's `[parameters]` use the same keys and units as the offline table
named in its first lines, so one schema serves both. Nothing checks this
automatically yet.

Numbers keep their current forms: decimals as text, times in nanoseconds in
canonical settings, job-engine bounds in the unit named by the key. Sampling
profiles keep the website's integer ticks, units and milliseconds.

## Extending

- **Another profile:** add a file to the stage folder and include it in a job.
- **Another instance of a component:** copy a template into `components/`, give
  it a unique `id` equal to the file name, then add it to `graph.toml` and
  `topology.toml`.
- **A new component:** define its keys once, in the offline table and the
  template. Mark it proposed until code reads it.

Old layouts are kept in [`migration/configs/`](../migration/README.md). Not
moved: benchmark definitions (`benchmarks/`) and test fixtures, including the
job engine's JSON job documents.
