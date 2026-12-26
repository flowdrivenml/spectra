# Instructions for coding agents

Spectra is developed independently, largely with coding agents. The owner reads
the implementation over time and tracks that with a local tool. Your job is to
leave work that is correct, documented and easy to review.

## Repository

- `crates/`, `apps/spectra/`: the Rust workspace (normalization, merge,
  currency conversion) and its one program; `examples/`, `configs/`. See
  `PROVENANCE.md` for code notices. Feature, sampling and execution engines are
  not implemented.
- `benchmarks/`: suites, runner and studies; see `benchmarks/README.md`.
- `docs/`: the website (design proposal, implementation documentation and
  engineering pages); see `docs/README.md`.
- `scripts/review/`: component definitions and the personal review tracker.
- `scripts/docs/`: documentation checks and the public inventory.
- `legacy/`: retired Python code. Leave it alone.

A debug build of all Rust tests can use tens of GB.

## New components

Each comes with an implementation, a semantic contract, tests, a benchmark
definition where performance matters, documentation, an inventory entry and a
note on how to extend or replace it. Depend only on the crates used; keep
files, configuration and the command line out of component crates. Check a
performance claim by running the benchmark. Automated verification is not
personal review.

## Documentation is part of the implementation

Permanent requirement: whoever implements or modifies functionality immediately
writes or updates its documentation, as part of the same task. **An
implementation is incomplete until its documentation is updated.**

The page lives under `docs/content/documentation/next/`, starting from
`docs/templates/implementation-page.mdx`, and covers whatever applies:

- mathematical definitions and algorithms;
- configuration parameters and defaults;
- working usage examples;
- public APIs and Rustdoc;
- internal architecture and computational behaviour;
- limitations and edge cases;
- how to extend or replace the component;
- how to verify and benchmark it.

Describe what the code does, not what the proposal intends. Claim no
verification or release that is not recorded. List the page in the component's
`documentation`. Writing rules: `docs/README.md`. Check:

```sh
python3 scripts/docs/check --base main
```

## Working on a task

1. Identify the task and read the applicable specifications.
2. Run `scripts/review/review inventory` and find the components you will
   modify. Respect their boundaries.
3. Add or update definitions in `scripts/review/components/` so that all
   significant new code appears in the inventory.
4. Preserve mathematical contracts and existing work. Keep the change small
   enough to understand on its own; no unrelated refactoring or mixed tasks.
5. Add tests and write the documentation (above).
6. Run `scripts/review/review inventory` and
   `python3 scripts/docs/check --base main`.
7. Report: the components touched, significant architectural decisions,
   commands run and their results, important assumptions, unresolved questions
   and what needs the owner's personal attention. Claim performance only with
   measurements. Declare substantial AI-generated code in the component's
   `provenance`.

## Personal review belongs to the owner

Only the owner decides what they have reviewed. You may run the read-only
commands (`status`, `pending`, `changed`, `reviewed`, `list`, `show`, `diff`,
`inventory`) and recommend what to read.

Never:

- Run `mark`, `unmark`, `exempt`, `note` or `import` against the owner's record,
  or edit or delete anything in `.spectra/`. Tests use temporary repositories.
- Remove the owner's notes.
- Claim or fabricate that something was reviewed or verified.
- Treat passing tests, a build or an AI review as personal review.
- Lower a criticality, set `review = "exempt"`, narrow component paths or drop
  dependencies to take work out of the queue. Recommend it instead.
- Invent benchmark results or mark incomplete work as verified.

This is a convention, not an access control.
