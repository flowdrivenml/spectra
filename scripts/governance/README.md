# gov

Python 3.11 or newer and git; `ssh-keygen` to verify signatures; `gh` only for
`project setup`. See [the governance guide](../../governance/README.md).

```sh
scripts/governance/gov status                      # summary
scripts/governance/gov status --critical           # R0 awaiting review
scripts/governance/gov status --unreviewed
scripts/governance/gov status --stale
scripts/governance/gov status --reviewer pavlo     # one maintainer's queue
scripts/governance/gov status --component normalization
scripts/governance/gov inventory                   # files and unclassified paths
scripts/governance/gov validate                    # exit 1 on invalid configuration
scripts/governance/gov docs --base main            # implementation documentation and drift
scripts/governance/gov diff --base main            # add --enforce to fail on violations
scripts/governance/gov report --format json        # or markdown
scripts/governance/gov snapshot                    # docs/data/governance/snapshot.json
scripts/governance/gov snapshot --check
scripts/governance/gov history merging.ordering
scripts/governance/gov prepare-review COMPONENT --reviewer ID --dimensions a,b
scripts/governance/gov approvals --author LOGIN --head SHA --reviews reviews.json
scripts/governance/gov project setup
```

Tests use temporary git repositories and invented reviewers:

```sh
python3 -m unittest discover -s scripts/governance/tests
```
