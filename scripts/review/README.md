# Personal code review tracker

Answers four questions: what is implemented, what you have reviewed, what you
have not, and what changed since you did. Python 3.11 and git; works offline.

It is informational. It authenticates nobody, blocks nothing and proves nothing
about correctness.

```sh
./scripts/review/review status | cpout
```

Everyday use, storage, backup and the rules for change detection are documented
in [the review tool page](../../docs/content/documentation/next/tools/review.mdx).

- `components/*.toml`: component definitions, version controlled.
- `inventory.toml`: roots, ignored files and CI notes.
- `.spectra/reviews.json` (repository root): your private record, ignored by git.

```sh
python3 -m unittest discover -s scripts/review/tests
```
