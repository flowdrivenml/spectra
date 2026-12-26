# Contributing to Spectra

Changes to `main` are meant to be agreed by both principal maintainers. The
collaboration is still a
[proposal](https://flowdrivenml.github.io/spectra/collaboration/); nothing is
enforced by repository settings.

## Workflow

1. Open an issue using the closest form.
2. Work on a short-lived branch.
3. Add tests and update documentation.
4. Check what your change requires:

   ```sh
   scripts/governance/gov diff --base main
   scripts/governance/gov validate
   ```

5. Open a pull request and fill in the template.

## Two separate agreements

**Merge approval** is consent to integrate:

| Author | Approval needed |
| --- | --- |
| Pavlo | Faiyaz |
| Faiyaz | Pavlo |
| External contributor, separate bot or agent identity | both |

GitHub does not let an author approve their own pull request. An agent working
under a maintainer's account counts as that maintainer to GitHub.

**Technical review** is a person examining an implementation. It depends on the
component's level (R0 both maintainers, R1 one, R2 and R3 none), whoever or
whatever wrote the code, and is recorded as described in
[`governance/README.md`](governance/README.md).

While the project has one active maintainer, outstanding reviews stay visibly
outstanding and block nothing. No second approval is invented.

## Checks

```sh
python3 -m unittest discover -s scripts/governance/tests
python3 -m unittest discover -s scripts/acquisition/tests
cargo test
cd docs && npm run verify
```

Only the documentation checks and the advisory governance checks run in CI; no
workflow runs the Rust or acquisition tests.

AI assistance is welcome; declare it as described in
[`governance/ai-policy.md`](governance/ai-policy.md). Coding agents also follow
[`AGENTS.md`](AGENTS.md).

No licence has been adopted for the repository as a whole; see
[licensing](https://flowdrivenml.github.io/spectra/collaboration/licensing-and-independence/).
