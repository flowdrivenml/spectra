# Developing Spectra

No issue, pull request or approval is required for a task. Issues are optional,
for planning, bugs, ideas and technical debt.

## The loop

1. Implement a component, with tests.
2. Write or update its documentation in the same change. The required content is
   in [`AGENTS.md`](AGENTS.md#documentation-is-part-of-the-implementation) and the
   writing rules in
   [`docs/README.md`](docs/README.md#document-an-implementation).
3. Keep its definition in `scripts/review/components/` current.
4. Read it when you have time, and record that:

   ```sh
   ./scripts/review/review pending | cpout
   ./scripts/review/review mark <component> | cpout
   ```

5. When it changes, it returns to the queue.

The tracker is described on the
[review tool page](docs/content/documentation/next/tools/review.mdx). Its record
is private, local and proves nothing about correctness.

## Checks

```sh
./scripts/review/review inventory
python3 scripts/docs/check --base main
python3 -m unittest discover -s scripts/review/tests
python3 -m unittest discover -s scripts/docs/tests
python3 -m unittest discover -s scripts/acquisition/tests
cargo test --workspace
cd docs && npm run verify
```

CI runs the inventory and documentation checks, the tool tests and the site
build. No workflow runs the Rust or acquisition tests.

## AI assistance

A large part of Spectra is written with coding agents. A component definition
may record the `method` (`human`, `ai-assisted`, `ai-generated`, `mixed`,
`unknown`) in `provenance`. Never record prompts, credentials or personal data.
Coding agents follow [`AGENTS.md`](AGENTS.md).

## Licence

No licence has been adopted for the repository as a whole; see decision D017 in
[the decision register](docs/content/decisions/index.mdx) and
[`PROVENANCE.md`](PROVENANCE.md).
