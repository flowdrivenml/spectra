"""Command line."""
import argparse
import datetime
import json
import subprocess
import sys
from pathlib import Path

from . import changes, docs, project, snapshot
from .registry import Registry, load_schema
from .reviews import NAMESPACE, Records
from .schema import check
from .tree import git

PENDING = snapshot.PENDING


def parser():
    top = argparse.ArgumentParser(prog="gov", description="Spectra engineering governance. Reports; never approves.")
    top.add_argument("--root", type=Path, help="repository (default: the one containing the current directory)")
    sub = top.add_subparsers(dest="command", required=True)
    status = sub.add_parser("status", help="review status of components")
    for flag in ("critical", "unreviewed", "stale", "all"):
        status.add_argument(f"--{flag}", action="store_true")
    status.add_argument("--reviewer", help="that maintainer's queue")
    status.add_argument("--component", help="details of a component or a whole group")
    sub.add_parser("inventory", help="components, files and unclassified paths")
    sub.add_parser("validate", help="check the registry, records and documentation")
    documentation = sub.add_parser("docs", help="check implementation documentation")
    documentation.add_argument("--base", help="also fail on code changed without documentation since this revision")
    diff = sub.add_parser("diff", help="what a change requires")
    diff.add_argument("--base", default="main")
    diff.add_argument("--format", choices=["markdown", "json"], default="markdown")
    diff.add_argument("--enforce", action="store_true", help="fail on blocking violations")
    report = sub.add_parser("report", help="full report")
    report.add_argument("--format", choices=["json", "markdown"], default="markdown")
    snap = sub.add_parser("snapshot", help=f"write {snapshot.SNAPSHOT}")
    snap.add_argument("--check", action="store_true", help="fail if the file is out of date")
    history = sub.add_parser("history", help="review records of a component")
    history.add_argument("component")
    review = sub.add_parser("prepare-review", help="draft an unsigned declaration; grants nothing")
    review.add_argument("component")
    review.add_argument("--reviewer", required=True)
    review.add_argument("--dimensions", required=True, help="comma separated")
    review.add_argument("--outcome", default="approved", choices=["approved", "changes_requested", "in_review", "withdrawn"])
    review.add_argument("--role", default="independent", choices=["author", "independent"])
    review.add_argument("--observation", action="append", default=[])
    review.add_argument("--pull-request", type=int)
    approvals = sub.add_parser("approvals", help="merge approval from GitHub reviews (not technical review)")
    approvals.add_argument("--author", required=True)
    approvals.add_argument("--head", required=True)
    approvals.add_argument("--reviews", type=Path, help="JSON of `gh api repos/O/R/pulls/N/reviews`")
    proj = sub.add_parser("project", help="GitHub project")
    proj.add_argument("action", choices=["setup"])
    proj.add_argument("--owner", default="flowdrivenml")
    proj.add_argument("--apply", action="store_true")
    return top


def main(argv=None, verifier=None):
    """`verifier` exists for tests only; no option or variable sets it."""
    args = parser().parse_args(argv)
    try:
        root = args.root or Path(git(Path.cwd(), "rev-parse", "--show-toplevel").decode().strip())
        return run(args, root.resolve(), verifier)
    except (RuntimeError, OSError, KeyError, ValueError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2


def run(args, root, verifier):
    command = args.command
    if command == "diff":
        report = changes.analyse(root, args.base, verifier)
        print(json.dumps(report, indent=2) if args.format == "json" else changes.markdown(report), end="")
        messages = report["messages"]
        enforcing = args.enforce or report["mode"] == "enforcing"
        return 1 if messages["invalid_configuration"] or enforcing and messages["blocking_violation"] else 0
    if command == "approvals":
        reviews = json.loads(args.reviews.read_text()) if args.reviews else None
        result = changes.merge_approval(Registry.load(root).maintainers, args.author, args.head, reviews)
        print(json.dumps(result, indent=2))
        return 0 if result["eligible"] else 1
    if command == "project":
        return project.setup(root, args.owner, args.apply)
    if command == "validate":
        return validate(root, verifier)
    if command == "docs":
        return documentation(root, args, verifier)
    if command == "prepare-review":
        return prepare(root, args)
    data = snapshot.build(root, verifier)
    if command == "snapshot":
        path = root / snapshot.SNAPSHOT
        if args.check:
            current = path.exists() and snapshot.comparable(json.loads(path.read_text())) == snapshot.comparable(data)
            print("snapshot is current" if current else "snapshot is out of date: run scripts/governance/gov snapshot")
            return 0 if current else 1
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(snapshot.render(data))
        print(f"wrote {snapshot.SNAPSHOT}: {data['metrics']['registered']} components")
        return 0
    if command == "report":
        print(snapshot.render(data) if args.format == "json" else report_markdown(data), end="")
        return 0
    if command == "inventory":
        return inventory(data)
    if command == "history":
        entry = find(data, args.component)[0]
        if not entry["history"]:
            print(f"{entry['id']}: no review records")
        for h in entry["history"]:
            flag = "counted" if h["authenticated"] else f"NOT counted: {h['problem']}"
            print(f"{h['date']}  {h['reviewer']}  {h['outcome']}  {','.join(h['dimensions'])}  {h['reviewed_revision'][:12]}  {flag}")
        return 0
    return status(data, args)


def find(data, name):
    found = [c for c in data["components"] if c["id"] == name or c["id"].startswith(name + ".")]
    if not found:
        raise KeyError(f"no component {name!r}")
    return found


def table(rows, header):
    widths = [max(len(str(r[i])) for r in [header, *rows]) for i in range(len(header))]
    for row in [header, *rows]:
        print("  ".join(str(v).ljust(w) for v, w in zip(row, widths)).rstrip())


def status(data, args):
    items = [c for c in data["components"] if not c["group"]]
    if args.component:
        items = [c for c in find(data, args.component) if not c["group"]]
        if len(items) == 1:
            details(items[0])
            return 0
    elif not (args.all or args.critical or args.unreviewed or args.stale or args.reviewer):
        summary(data)
        return 0
    if args.critical:
        items = [c for c in items if c["criticality"] == "R0" and c["overall"] in PENDING]
    if args.unreviewed:
        items = [c for c in items if c["overall"] in PENDING]
    if args.stale:
        items = [c for c in items if c["freshness"] == "stale"]
    if args.reviewer:
        if args.reviewer not in [m["id"] for m in data["maintainers"]]:
            raise KeyError(f"unknown reviewer {args.reviewer!r}")
        items = [c for c in items if c["reviews"][args.reviewer]["state"] in PENDING and c["overall"] != "approved"]
    items.sort(key=lambda c: (c["criticality"], c["id"]))
    ids = [m["id"] for m in data["maintainers"]]
    table([[c["id"], c["criticality"], c["implementation"], c["overall"], *[c["reviews"][m]["state"] for m in ids], c["freshness"]] for c in items],
          ["component", "level", "implementation", "overall", *ids, "freshness"])
    print(f"{len(items)} components")
    return 0


def summary(data):
    m = data["metrics"]
    print(f"Spectra governance ({data['mode']}), policy {data['policy_version']}")
    print(f"{m['registered']} components: {m['implemented']} implemented, {m['prototype']} prototype, {m['partial']} partial, {m['planned']} planned")
    print("criticality  " + "  ".join(f"{k} {v}" for k, v in m["by_criticality"].items()))
    print(f"awaiting human review {m['awaiting_review']} (R0: {m['critical_awaiting_review']}), stale {m['stale']}, "
          f"reviewed by all {m['reviewed_by_all']}, exempt {m['exempt']}, unclassified files {m['unclassified']}")
    print(data["authentication"]["note"])
    print("Try --critical, --unreviewed, --stale, --reviewer ID, --component ID or --all.")


def details(c):
    print(f"{c['id']}  {c['name']}\n{c['description']}")
    rows = [("criticality", f"{c['criticality']} (declared {c['declared_criticality']}) {'; '.join(c['escalations'])}"),
            ("implementation", c["implementation"]), ("files", f"{c['files']} ({c['lines']} lines)"),
            ("test files", c["test_files"]), ("automated", c["automated_verification"]["state"]),
            ("provenance", f"{c['provenance']['origin']}, {c['provenance']['method']}"),
            ("depends on", ", ".join(c["dependencies"]) or "-"), ("used by", ", ".join(c["dependents"]) or "-"),
            ("required", ", ".join(c["required_dimensions"]) or "-"), ("outstanding", ", ".join(c["outstanding_dimensions"]) or "-"),
            ("overall", c["overall"]), *[(m, r["state"]) for m, r in c["reviews"].items()],
            ("release", f"{c['release']['maturity']}: {'; '.join(c['release']['blockers'])}")]
    for key, value in rows:
        print(f"  {key:15}{value}")


def inventory(data):
    table([[c["id"], c["criticality"], c["implementation"], c["files"], c["lines"], c["test_files"]] for c in data["components"] if not c["group"]],
          ["component", "level", "implementation", "files", "lines", "tests"])
    print(f"\n{len(data['unclassified'])} unclassified files")
    for entry in data["unclassified"]:
        print(f"  {entry['provisional_criticality']}  {entry['path']}")
    for entry in data["excluded"]:
        print(f"excluded {entry['pattern']} ({entry['files']} files): {entry['reason']}")
    return 0


def report_markdown(data):
    m = data["metrics"]
    lines = ["# Governance report", "", f"Revision {data['source']['revision']}, policy {data['policy_version']}.", "",
             data["authentication"]["note"], "", "| Metric | Value |", "| --- | --- |"]
    lines += [f"| {k} | {'unavailable' if v is None else v} |" for k, v in m.items() if not isinstance(v, dict)]
    lines += ["", "| Component | Level | Implementation | Overall | Freshness |", "| --- | --- | --- | --- | --- |"]
    lines += [f"| {c['id']} | {c['criticality']} | {c['implementation']} | {c['overall']} | {c['freshness']} |" for c in data["components"] if not c["group"]]
    return "\n".join(lines) + "\n"


def validate(root, verifier):
    registry = Registry.load(root)
    records = Records(registry, verifier=verifier)
    errors = registry.errors + records.errors
    errors += docs.check(registry, records)
    if not errors:
        errors += [f"snapshot {e}" for e in check(snapshot.build(root, verifier), load_schema("snapshot"))]
    warnings = list(registry.warnings)
    warnings += [f"{r['path']}: not counted, {r['problem']}" for rs in records.by_component.values() for r in rs if r["problem"]]
    warnings += [f"unclassified: {u['path']}" for u in registry.unclassified if u["executable"]]
    for text in warnings:
        print(f"warning: {text}")
    for text in errors:
        print(f"invalid: {text}")
    print(f"{len(errors)} errors, {len(warnings)} warnings")
    return 1 if errors else 0


def documentation(root, args, verifier):
    registry = Registry.load(root)
    errors = docs.check(registry, Records(registry, verifier=verifier))
    if args.base:
        changed = changes.changed_files(registry.tree.root, args.base, registry.policy["inventory"]["roots"])[1]
        errors += docs.drift(registry, changed)
    for text in errors:
        print(f"documentation: {text}")
    print(f"{len(errors)} documentation problems")
    return 1 if errors else 0


def prepare(root, args):
    registry = Registry.load(root)
    cid = args.component
    component = registry.components.get(cid)
    if component is None or component.get("group") or not registry.files[cid]:
        raise KeyError(f"{cid!r} is not a component with files")
    if args.reviewer not in registry.maintainers:
        raise KeyError(f"unknown reviewer {args.reviewer!r}")
    dimensions = [d.strip() for d in args.dimensions.split(",") if d.strip()]
    unknown = [d for d in dimensions if d not in registry.policy["dimensions"]]
    if unknown or not dimensions:
        raise KeyError(f"unknown dimensions {unknown}")
    revision = git(root, "rev-parse", "HEAD").decode().strip()
    fingerprint = registry.fingerprint(cid)
    if Registry.load(root, revision).fingerprint(cid) != fingerprint:
        raise RuntimeError("uncommitted changes affect this component; a review must name a commit")
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    identifier = f"{now.replace(':', '')}-{args.reviewer}"
    record = {"schema_version": 1, "id": f"{identifier}-{cid}", "component": cid, "reviewer": args.reviewer,
              "outcome": args.outcome, "role": args.role, "date": now, "reviewed_revision": revision,
              "policy_version": registry.policy["policy_version"], "dimensions": dimensions, "observations": args.observation}
    if args.pull_request:
        record["pull_request"] = args.pull_request
    lines = [f"{k} = {json.dumps(v)}" for k, v in record.items()]
    lines += ["", "[fingerprint]"] + [f"{k} = {json.dumps(v)}" for k, v in fingerprint.items() if k != "dependencies"]
    lines += ["", "[fingerprint.dependencies]"] + [f"{json.dumps(k)} = {json.dumps(v)}" for k, v in fingerprint["dependencies"].items()]
    path = root / "governance/reviews" / cid / f"{identifier}.toml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n")
    print(f"""Draft written to {path.relative_to(root)}
It is NOT an approval and changes no status.

If you are the maintainer named in it and have personally done this review,
read the file, then sign it yourself by touching your security key:

  ssh-keygen -Y sign -n {NAMESPACE} -f ~/.ssh/spectra_review_sk {path.relative_to(root)}

Coding agents must not run the signing command.""")
    return 0
