"""What a change touches, what it requires and what it tries to lower."""
import json
import re
import tomllib

from . import docs
from .evaluate import evaluate
from .registry import LEVELS, Registry, highest, unsafe_occurrences
from .reviews import Records
from .tree import Tree, git, matches


def changed_files(root, base, roots):
    """Paths differing between the merge base and the working tree."""
    merge_base = git(root, "merge-base", base, "HEAD").decode().strip()
    raw = git(root, "diff", "--name-status", "--no-renames", "-z", merge_base).decode("utf-8", "surrogateescape").split("\0")
    changed = {raw[i + 1]: raw[i] for i in range(0, len(raw) - 1, 2)}
    untracked = git(root, "ls-files", "-z", "--others", "--exclude-standard", "--", *roots).decode("utf-8", "surrogateescape")
    changed |= {p: "A" for p in untracked.split("\0") if p}
    return merge_base, dict(sorted(changed.items()))


def reductions(old, new):
    """Requirements present at the base that the change lowers."""
    found = []
    for cid, before in old.components.items():
        after = new.components.get(cid)
        if after is None:
            if not before.get("group"):
                found.append(f"{cid}: component removed")
            continue
        was, now = old.criticality(cid)[0], after["criticality"]
        if LEVELS.index(after["criticality"]) > LEVELS.index(before["criticality"]):
            found.append(f"{cid}: criticality lowered from {before['criticality']} to {now} (effective was {was})")
        lost = set(before.get("dimensions", [])) - set(after.get("dimensions", []))
        if lost:
            found.append(f"{cid}: review dimensions removed: {', '.join(sorted(lost))}")
        dropped = [p for p in old.files[cid] if new.tree.exists(p) and p not in new.files[cid]]
        if dropped:
            found.append(f"{cid}: {len(dropped)} existing files no longer owned, e.g. {dropped[0]}")
        cut = set(before.get("dependencies", [])) - set(after.get("dependencies", []))
        if cut:
            found.append(f"{cid}: dependencies removed: {', '.join(sorted(cut))}")
        narrowed = after.get("dependency_impact", {})
        if narrowed != before.get("dependency_impact", {}):
            found.append(f"{cid}: dependency impact changed")
    for level, before in old.policy["levels"].items():
        after = new.policy["levels"].get(level, {})
        order = ["none", "one", "all"]
        if order.index(after.get("requirement", "none")) < order.index(before["requirement"]):
            found.append(f"policy: {level} requirement lowered")
        if set(before["dimensions"]) - set(after.get("dimensions", [])):
            found.append(f"policy: {level} dimensions removed")
    for key in ("floors", "invalidation", "rules", "inventory", "documentation"):
        if old.policy.get(key) != new.policy.get(key):
            found.append(f"policy: [{key}] changed; confirm nothing is weakened")
    if old.policy["mode"] == "enforcing" and new.policy["mode"] != "enforcing":
        found.append("policy: enforcement turned off")
    return found


def new_dependencies(root, merge_base, changed):
    found = []
    for path, read, keys in (
        ("Cargo.toml", tomllib.loads, ("dependencies", "dev-dependencies", "build-dependencies")),
        ("docs/package.json", json.loads, ("dependencies", "devDependencies")),
    ):
        if path not in changed or changed[path] == "D":
            continue
        raw = git(root, "show", f"{merge_base}:{path}", check=False)
        before = read(raw.decode()) if raw else {}
        after = read((root / path).read_text())
        for key in keys:
            found += [f"{path}: new dependency {n}" for n in sorted(set(after.get(key, {})) - set(before.get(key, {})))]
    return found


def analyse(root, base, verifier=None):
    head = Registry.load(root)
    merge_base, changed = changed_files(head.tree.root, base, head.policy["inventory"]["roots"])
    messages = {k: [] for k in ("invalid_configuration", "blocking_violation", "outstanding_review", "documentation", "info")}
    trusted = None
    if Tree(root, merge_base).exists("governance/policy.toml"):
        trusted = Registry.load(root, merge_base)
    else:
        messages["info"].append("The base has no governance policy: this change introduces it and is judged by itself.")

    records = Records(head, trusted=trusted, verifier=verifier)
    result = evaluate(head, records)
    messages["invalid_configuration"] += head.errors + records.errors

    messages["documentation"] += docs.drift(head, changed) + docs.check(head, records)

    touched = {}
    for registry in filter(None, (trusted, head)):  # base ownership still applies
        for cid in registry.components:
            paths = sorted({p for p in changed if p in registry.files[cid] or matches(p, registry.components[cid].get("tests", []))
                            or p in registry.components[cid].get("specifications", [])
                            or matches(p, registry.components[cid].get("paths", [])) and not matches(p, registry.components[cid].get("exclude", []))})
            if paths:
                entry = touched.setdefault(cid, {"paths": set(), "criticality": "R3", "notes": []})
                entry["paths"].update(paths)
                entry["criticality"] = highest(entry["criticality"], registry.criticality(cid)[0])

    for path, status in changed.items():
        if not path.endswith(".rs") or status == "D" or path.startswith("tests/"):
            continue
        before = git(head.tree.root, "show", f"{merge_base}:{path}", check=False)
        if unsafe_occurrences((head.tree.root / path).read_text(errors="replace")) > unsafe_occurrences((before or b"").decode(errors="replace")):
            owners = [c for c, e in touched.items() if path in e["paths"]]
            for cid in owners:
                touched[cid]["criticality"] = "R0"
                touched[cid]["notes"].append(f"new unsafe code in {path}")
            messages["outstanding_review"].append(f"{path}: new unsafe code requires R0 review")

    for path, status in changed.items():
        if path.startswith("governance/reviews/") and path.endswith((".toml", ".sig")) and status != "A":
            messages["blocking_violation"].append(f"{path}: review records are append-only")
    if trusted:
        messages["blocking_violation"] += [f"reduction needs explicit human authorization: {r}" for r in reductions(trusted, head)]

    affected = []
    for cid, entry in sorted(touched.items()):
        if head.components.get(cid, {}).get("group"):
            continue
        item = result.get(cid)
        level = highest(entry["criticality"], item["criticality"] if item else "R3")
        requirement = (trusted or head).policy["levels"][level]["requirement"]
        state = item["overall"] if item else "removed"
        affected.append({"id": cid, "criticality": level, "requirement": requirement, "state": state,
                         "files": len(entry["paths"]), "dimensions": item["required_dimensions"] if item else [], "notes": entry["notes"]})
        if requirement != "none" and state != "approved":
            messages["outstanding_review"].append(f"{cid} ({level}): {state}, needs {'every' if requirement == 'all' else 'one'} maintainer")

    seen = {a["id"] for a in affected}
    downstream = sorted({k for k in head.components if set(head.closure(k)) & seen} - seen)
    unclassified = [u["path"] for u in head.unclassified if u["path"] in changed]
    messages["outstanding_review"] += [f"unclassified: {p} needs a component" for p in unclassified]
    governance = [p for p in changed if p.startswith(("governance/", "scripts/governance/", ".github/"))]
    if governance:
        messages["outstanding_review"].append(f"governance or CI infrastructure changed ({len(governance)} files): R0 verification")
    messages["info"] += new_dependencies(head.tree.root, merge_base, changed)
    if trusted:
        old = evaluate(trusted, Records(trusted, verifier=verifier))
        newly = [c for c in result if result[c]["freshness"] == "stale" and old.get(c, {}).get("freshness") != "stale"]
        messages["outstanding_review"] += [f"{c}: review becomes stale" for c in newly]
    return {
        "base": merge_base, "mode": head.policy["mode"], "changed_files": len(changed),
        "highest_criticality": highest(*[a["criticality"] for a in affected]) if affected else None,
        "affected": affected, "downstream": downstream, "unclassified": unclassified, "messages": messages,
    }


def markdown(report):
    lines = ["## Governance summary", "",
             f"Mode: **{report['mode']}**. {report['changed_files']} files changed. Highest criticality: {report['highest_criticality'] or 'none'}.", "",
             "| Component | Level | Requirement | Review state |", "| --- | --- | --- | --- |"]
    lines += [f"| {a['id']} | {a['criticality']} | {a['requirement']} | {a['state']} |" for a in report["affected"]]
    if report["downstream"]:
        lines += ["", "Downstream components: " + ", ".join(report["downstream"])]
    titles = {"invalid_configuration": "Invalid configuration", "blocking_violation": "Blocking policy violations",
              "outstanding_review": "Outstanding technical review",
              "documentation": "Documentation to update", "info": "Information"}
    for key, title in titles.items():
        if report["messages"][key]:
            lines += ["", f"### {title}", ""] + [f"- {m}" for m in report["messages"][key]]
    lines += ["", "This summary is advisory. It runs no tests and records no approval."]
    return "\n".join(lines) + "\n"


def merge_approval(maintainers, author, head_sha, reviews):
    """Mutual consent for integration, from GitHub's pull request reviews.

    This is merge approval only. It is never human technical review.
    """
    if reviews is None:
        return {"eligible": False, "needed": [], "approved": [], "reason": "review evidence unavailable"}
    by_login = {m["github"].lower(): m["id"] for m in maintainers.values() if m.get("github")}
    author_id = by_login.get(author.lower())
    needed = sorted(m for m in maintainers if m != author_id)
    latest = {}
    for review in sorted(reviews, key=lambda r: r.get("submitted_at") or ""):
        who = by_login.get((review.get("user") or {}).get("login", "").lower())
        if who and review.get("state") in ("APPROVED", "CHANGES_REQUESTED", "DISMISSED"):
            latest[who] = review
    approved = sorted(w for w, r in latest.items() if w != author_id and r["state"] == "APPROVED" and r.get("commit_id") == head_sha)
    blocked = sorted(w for w, r in latest.items() if r["state"] == "CHANGES_REQUESTED")
    missing = sorted(set(needed) - set(approved))
    reason = f"changes requested by {', '.join(blocked)}" if blocked else f"missing approval on the head commit: {', '.join(missing)}" if missing else "mutual approval present"
    return {"eligible": not missing and not blocked, "needed": needed, "approved": approved, "reason": reason}
