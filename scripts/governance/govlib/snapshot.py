"""The deterministic dashboard snapshot."""
import json
from collections import Counter

from .evaluate import authentication, evaluate
from .registry import LEVELS, Registry, digest_json
from .reviews import Records
from .tree import git

SNAPSHOT = "docs/data/governance/snapshot.json"
PENDING = ("unreviewed", "in_review", "partial", "stale", "changes_requested")


def build(root, verifier=None):
    registry = Registry.load(root)
    records = Records(registry, verifier=verifier)
    result = evaluate(registry, records)
    components = [component(registry, records, result, cid) for cid in sorted(registry.components)]
    head = git(root, "log", "-1", "--format=%H%x00%ct", check=False)
    revision, when = (head.decode().strip().split("\0") if head else (None, None))
    warnings = list(registry.warnings)
    auth = authentication(registry.maintainers)
    if not auth["can_record_approval"]:
        warnings.append(auth["note"])
    warnings += [f"{m['name']}: maintainership is proposed, not accepted" for m in registry.maintainers.values() if m["status"] == "proposed"]
    warnings += [f"{r['path']}: not counted, {r['problem']}" for rs in records.by_component.values() for r in rs if r["problem"]]
    warnings.append("Fingerprints detect changed files, not changed meaning.")
    return {
        "schema_version": 1,
        "generated_by": "scripts/governance/gov snapshot",
        "generated_at": iso(when),
        "source": {"revision": revision, "content_fingerprint": digest_json([c["fingerprint"] for c in components])},
        "policy_version": registry.policy["policy_version"],
        "mode": registry.policy["mode"],
        "authentication": auth,
        "maintainers": [{"id": m["id"], "name": m["name"], "status": m["status"]} for _, m in sorted(registry.maintainers.items(), reverse=True)],
        "dimensions": [{"id": k, **v} for k, v in registry.policy["dimensions"].items()],
        "criticality_levels": [{"id": k, **{f: registry.policy["levels"][k][f] for f in ("name", "requirement", "description")}} for k in LEVELS],
        "components": components,
        "unclassified": registry.unclassified,
        "excluded": [{"pattern": p, "files": len(f), "reason": r} for p, r, f in registry.excluded if not p.startswith("docs/data/governance")],
        "metrics": metrics(registry, components),
        "warnings": warnings,
    }


def iso(seconds):
    if seconds is None:
        return None
    from datetime import datetime, timezone
    return datetime.fromtimestamp(int(seconds), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def component(registry, records, result, cid):
    c, item = registry.components[cid], result[cid]
    files = registry.files[cid]
    provenance = c.get("provenance", {})
    lines = 0
    for path in files:
        data = registry.tree.read(path)
        if b"\0" not in data:
            lines += data.count(b"\n")
    history = [{
        "id": r["id"], "reviewer": r["reviewer"], "outcome": r["outcome"], "role": r["role"], "date": r["date"],
        "reviewed_revision": r["reviewed_revision"], "dimensions": r["dimensions"], "evidence": r.get("evidence"),
        "pull_request": r.get("pull_request"), "observations": r.get("observations", []),
        "authenticated": r["problem"] is None, "problem": r["problem"],
    } for r in records.by_component.get(cid, [])]
    fingerprints = item["fingerprints"]
    ai = records.ai.get(cid, [])
    return {
        "id": cid, "name": c["name"], "parent": c.get("parent"), "group": c.get("group", False),
        "description": c["description"],
        "criticality": item["criticality"], "declared_criticality": c["criticality"], "escalations": item["escalations"],
        "implementation": item["implementation"],
        "paths": c.get("paths", []), "files": len(files), "lines": lines,
        "tests": c.get("tests", []), "test_files": len(registry.test_files[cid]),
        "specifications": c.get("specifications", []), "documentation": c.get("documentation", []),
        "dependencies": sorted(c.get("dependencies", [])), "dependents": registry.dependents(cid),
        "provenance": {
            "origin": provenance.get("origin", "original" if c.get("implementation") == "planned" else "unknown"),
            "method": provenance.get("method", "unknown"),
            **{k: provenance.get(k) for k in ("source_repository", "source_revision", "responsible", "note")},
        },
        "automated_verification": item["automated_verification"],
        "ai_review": {"state": "recorded" if ai else "none_recorded", "records": ai},
        **{k: item[k] for k in ("requirement", "required_dimensions", "required_maintainers", "reviews", "overall",
                                "freshness", "completed_dimensions", "outstanding_dimensions")},
        "history": history,
        "release": item["release"],
        "fingerprint": digest_json(fingerprints) if fingerprints else None,
        "issues": c.get("issues", []), "pull_requests": c.get("pull_requests", []),
        "limitations": c.get("limitations", []),
    }


def metrics(registry, components):
    leaves = [c for c in components if not c["group"]]
    built = [c for c in leaves if c["implementation"] != "planned"]
    count = lambda items: sum(1 for _ in items)
    pending = [c for c in built if c["overall"] in PENDING]
    return {
        "registered": len(leaves),
        "groups": len(components) - len(leaves),
        **{k: count(c for c in leaves if c["implementation"] == k) for k in ("planned", "implemented", "partial", "prototype")},
        "by_criticality": {level: count(c for c in leaves if c["criticality"] == level) for level in LEVELS},
        "by_overall_state": dict(sorted(Counter(c["overall"] for c in leaves).items())),
        "automated_checks_in_ci": count(c for c in built if c["automated_verification"]["state"] == "ci"),
        "automated_tests_present": count(c for c in built if c["automated_verification"]["state"] == "tests_present"),
        "automated_results_recorded": None,
        "reviewed_by": {m: count(c for c in built if c["reviews"][m]["state"] == "approved") for m in registry.maintainers},
        "reviewed_by_all": count(c for c in built if all(r["state"] == "approved" for r in c["reviews"].values())),
        "critical_awaiting_review": count(c for c in pending if c["criticality"] == "R0"),
        "awaiting_review": len(pending),
        "stale": count(c for c in built if c["freshness"] == "stale"),
        "ai_generated": count(c for c in built if c["provenance"]["method"] == "ai-generated"),
        "ai_method_unknown": count(c for c in built if c["provenance"]["method"] == "unknown"),
        "imported": count(c for c in built if c["provenance"]["origin"] == "imported"),
        "unknown_provenance": count(c for c in built if c["provenance"]["origin"] == "unknown"),
        "exempt": count(c for c in built if c["overall"] == "exempt"),
        "unclassified": len(registry.unclassified),
    }


def render(snapshot):
    return json.dumps(snapshot, indent=2, ensure_ascii=False) + "\n"


def comparable(snapshot):
    """Everything that depends on content rather than on which commit is HEAD."""
    return {k: v for k, v in snapshot.items() if k not in ("generated_at", "source")} | {
        "content_fingerprint": snapshot["source"]["content_fingerprint"]}
