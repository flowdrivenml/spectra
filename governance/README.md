# Engineering governance

What exists, what has been checked, and by whom. A registry and one Python
script; no service or database.

| Path | Content |
| --- | --- |
| `policy.toml` | Levels R0 to R3, dimensions, invalidation, path floors |
| `maintainers.toml` | Maintainers and their review keys |
| `components/` | The component registry |
| `reviews/` | Append-only human review records (none yet) |
| `schemas/`, `templates/` | Machine-readable formats |
| `project.toml` | Proposed GitHub project |
| `ai-policy.md` | AI assistance and provenance |
| `../scripts/governance/` | The CLI and its tests |

## Separate facts

Implementation status, automated verification, AI review, human technical
review, merge approval and release readiness are recorded or computed
separately. None is inferred from another. A passing test, a merge, an
assignment or commit authorship never becomes a human review.

## Criticality

| Level | Human verification | Examples |
| --- | --- | --- |
| R0 Critical | every principal maintainer | ordering, merging, numerics, unsafe code, oracles, review tooling, privileged CI |
| R1 Important | at least one | configuration, job model, acquisition, command lines, progress |
| R2 Standard | functional verification | terminal rendering, site components |
| R3 Cosmetic | automated | styles, logos, images |

Rules:

- Behaviour and consequences decide, not directory or language.
- Several classifications: the highest applies.
- Floors in `policy.toml` and `unsafe` code raise a component's effective level.
- Unowned code is listed as unclassified (R0 under `src/`, otherwise R1).
- A new dependency is reported; escalate to R0 if it computes results.
- Tools may recommend escalation. A reduction needs a human decision with a
  `justification`; `gov diff` reports every reduction as a violation.
- Policy changes are R0.

Ambiguous cases: a terminal widget that deletes data or changes what runs is
not R2. A progress module containing `unsafe` is R0. Editing a formula in the
documentation is a specification change (R1), not cosmetic. A colour change to a
stylesheet is R3.

## Review states

`unknown`, `unreviewed`, `in_review`, `partial`, `approved`,
`changes_requested`, `stale`, `exempt`, `not_applicable`. They are computed per
maintainer and per dimension from records and current files. No overall
approval flag is stored anywhere.

## Freshness

A record pins fingerprints of the component's files, tests, specifications,
definition, locked external crates and every transitive dependency. Unrelated
commits change none of them.

| What changed | Becomes stale |
| --- | --- |
| Source, definition, build inputs, a dependency | all reviewed dimensions |
| Specification | mathematics, implementation, temporal, numerical, data integrity, architecture, testing, functional, reproducibility |
| Tests | testing, reproducibility |

A component can narrow one edge with `dependency_impact`. The default is
deliberately broad. Fingerprints are of bytes: a formatting change invalidates a
review, and a behaviour change through an undeclared dependency does not.

## Recording a review

An account or a local command proves nothing: agents can use both. A record
counts only when all of these hold.

1. Its detached signature verifies with a **security key** (`sk-ssh-ed25519` or
   `sk-ecdsa`) listed for that reviewer in the trusted `maintainers.toml`.
2. The signature has the user-presence flag: the key was touched.
3. Its fingerprints reproduce from the commit it names.

**Today no key is enrolled, so nobody can record an approval.** Everything stays
outstanding until a maintainer enrols one.

### Enrolling a review key

On your own machine, with a FIDO2 security key, not in an agent session:

```sh
ssh-keygen -t ed25519-sk -O verify-required -f ~/.ssh/spectra_review_sk
```

Add `keys = [{ public = "sk-ssh-ed25519@openssh.com AAAA...", added = "YYYY-MM-DD" }]`
to your entry in `maintainers.toml`, without the comment field. This is an R0
change: the other maintainer should confirm the key with you directly. Retire a
key by adding `revoked = "YYYY-MM-DD"`; its records stop counting.

### Reviewing

```sh
scripts/governance/gov prepare-review merging.ordering --reviewer pavlo \
  --dimensions temporal,testing --role author
ssh-keygen -Y sign -n spectra-review -f ~/.ssh/spectra_review_sk \
  governance/reviews/merging.ordering/<file>.toml
```

Commit the record and its `.sig`. Partial reviews accumulate. Requested changes
use `--outcome changes_requested`, withdrawal `--outcome withdrawn`, open points
`--observation "..."`. `--role author` is an author's attestation, `independent`
the other person's review; R0 needs each maintainer's own.

### Limits

- Touching the key proves presence, not that the person read the code. Never
  touch it for a prompt you did not start.
- The signed file names the review, but the key's touch prompt does not show it.
- Someone who can change `maintainers.toml` on `main` can enrol a key.
  A software authenticator could produce an `sk-` key, which is why enrolment
  is confirmed between people.
- Without trusted base configuration, a local run trusts the working tree.
- A reviewed commit that disappears (squash merge, force push, shallow clone)
  leaves its record uncounted. Merge reviewed branches with merge commits.
- GitHub pull request reviews are read only as merge approval
  (`gov approvals`). Because an agent may hold the account, they are not
  technical review evidence.

## Enforcement

Currently **advisory**, and nothing is configured on GitHub.

1. Inventory (done).
2. Baseline: enrol keys, review by priority.
3. Report outstanding review on pull requests (workflow added, active once pushed).
4. Require review for new R0 code (`mode = "enforcing"`).
5. Require it for materially changed R0 components.
6. Require release-level verification.

Steps 4 to 6 need both maintainers' agreement. While there is one active
maintainer, the second R0 review is simply outstanding.

Later, a maintainer may configure a ruleset requiring pull requests, one
approval, dismissal of stale approvals, code owner review and this workflow as a
status check. CODEOWNERS is satisfied by **any one** listed owner, so it cannot
require both; authors cannot approve their own pull request; administrators can
edit or bypass rules; a skipped job reports success; and a pull request can edit
its own workflow file, so a required check needs code owner review of
`.github/` to mean anything. Requiring both maintainers needs a GitHub App or
equivalent that evaluates reviews from trusted code.

## Documentation

`[documentation]` in the policy says which components need an implementation
page: those with files under `src/`, `scripts/` or `examples/`. Their
`documentation` lists it. `gov validate` and `gov docs` fail on a missing page,
broken reference or invalid example; `gov diff` and `gov docs --base` report code
changed without its documentation. The check is mechanical: a passing result says
nothing about whether a page is right.

## Release readiness

`planned`, `experimental` (review outstanding), `development` (partly
reviewed), `candidate` (required reviews current), `verified`, `stable`. The last
two are never assigned automatically. A stable release is proposed to need all
R0 and R1 reviews current, no open critical defect, recorded passing automated,
numerical and historical/incremental checks, documentation, and explicit
agreement. No automated result is recorded yet, so nothing is eligible. To keep
a release's status, commit that release's snapshot beside its tag.

## GitHub project

Not created. To create it, a maintainer runs:

```sh
gh auth refresh -s project
scripts/governance/gov project setup            # dry run
scripts/governance/gov project setup --apply
```

The script creates the project, fields and views that are missing (matched by
name), using `gh project` and the
[project views endpoint](https://docs.github.com/en/rest/projects/views). By
hand: link the project to the repository; adjust grouping, sorting, columns and
roadmap dates in each view (existing views are not updated); enable the built-in
workflows you want. Review fields are **not** synchronised automatically; `gov
status` is authoritative and a hand-edited field proves nothing. The script has
not been run against GitHub; verify its output on first use.

## Open decisions

Whether the collaboration and this policy are accepted; level assignments;
authorisation of a criticality reduction; who reviews the backlog first; release
requirements; whether to require security keys or add another mechanism.
