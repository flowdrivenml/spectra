# Instructions for coding agents

## Repository

- `src/`, `tests/`: the Rust crate (normalization, merge, currency conversion),
  adapted from FinThesis (`PROVENANCE.md`). Feature, sampling and execution
  engines are not implemented.
- `docs/`: the website (design proposal, implementation documentation and
  engineering pages); see `docs/README.md`.
- `governance/`, `scripts/governance/`: components, review policy and tooling.
- `legacy/`: retired Python code. Leave it alone.

A debug build of all Rust tests can use tens of GB.

## Documentation is part of the implementation

Permanent requirement, for every developer and coding agent: whoever implements
or modifies functionality immediately writes or updates its documentation, as
part of the same task. **An implementation is incomplete until its documentation
is updated.**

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
`documentation`. Writing rules: `docs/README.md`. Checks:

```sh
scripts/governance/gov docs --base main
```

## Working on a task

1. Identify the engineering task and read the applicable specifications.
2. Run `scripts/governance/gov inventory` and find the affected components.
   Respect their boundaries; add a definition for anything new
   (`governance/templates/component.toml`).
3. Preserve mathematical contracts and the user's existing work. Keep the change
   small enough to review; no unrelated refactoring or mixed tasks.
4. Add tests and write the documentation (above).
5. Run `scripts/governance/gov diff --base main`,
   `scripts/governance/gov docs --base main` and
   `scripts/governance/gov validate`.
6. Report: substantial AI-generated code (set `provenance.method`), the
   criticality you recommend, commands run and their results, unresolved
   assumptions, and what needs human judgement. Claim performance only with
   measurements.

## Never

- Claim that a person reviewed something without an authenticated record.
- Sign, write or edit a review record for a maintainer, run a signing command,
  touch a maintainer's security key or enrol a key. `gov prepare-review` only
  drafts an unsigned declaration.
- Use a maintainer's account or credentials to approve, merge or imitate a human
  decision, or bypass branch protections.
- Treat a passing build, tests or another AI's review as human verification.
- Lower a criticality, remove a review dimension, narrow component paths or
  change policy to make a check pass. Recommend escalations; never downgrade.
- Delete or rewrite review history, or alter verification tooling to hide a
  failure.
- Invent benchmark results or mark incomplete work as verified.

Independent AI reviews are welcome. Keep their findings in
`governance/reviews/ai/`, apart from human evidence.
