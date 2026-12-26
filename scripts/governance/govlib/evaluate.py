"""Review state, freshness and release blockers, computed and never stored."""
from .reviews import enrolled_keys
from .tree import matches


def stale_dimensions(policy, component, reviewed, current):
    """Dimensions of a review that the changes since it make stale."""
    every = set(policy["dimensions"])
    table = policy["invalidation"]

    def spread(aspect):
        return every if table.get(aspect, "*") == "*" else set(table[aspect])

    stale = set()
    for aspect in ("source", "tests", "specifications", "definition", "build"):
        if reviewed[aspect] != current[aspect]:
            stale |= spread(aspect)
    before, after = reviewed["dependencies"], current["dependencies"]
    for dependency in set(before) | set(after):
        if before.get(dependency) != after.get(dependency):
            impact = component.get("dependency_impact", {}).get(dependency)
            stale |= set(impact) if impact is not None else spread("dependency")
    return stale


def combine(states):
    """One state from several dimension states that are all required."""
    states = list(states)
    if "changes_requested" in states:
        return "changes_requested"
    if states and all(s == "approved" for s in states):
        return "approved"
    for name, result in (("stale", "stale"), ("approved", "partial"), ("partial", "partial"), ("in_review", "in_review")):
        if name in states:
            return result
    return "unreviewed"


def review_of(registry, cid, records, reviewer, required, current):
    states, revision, fresh = {}, None, set()
    for record in records:
        if record["reviewer"] != reviewer or record["problem"]:
            continue
        revision = record["reviewed_revision"]
        stale = stale_dimensions(registry.policy, registry.components[cid], record["fingerprint"], current)
        for dimension in record["dimensions"]:
            outcome = record["outcome"]
            if outcome == "approved":
                states[dimension] = "stale" if dimension in stale else "approved"
            elif outcome == "changes_requested":
                states[dimension] = "changes_requested"
            elif outcome == "withdrawn":
                states.pop(dimension, None)
            elif states.get(dimension) != "approved":
                states[dimension] = "in_review"
    shown = {d: states.get(d, "unreviewed") for d in required} | states
    values = set(states.values())
    freshness = "stale" if "stale" in values else "current" if "approved" in values else "not_reviewed"
    return {"state": combine(shown[d] for d in required), "dimensions": shown, "reviewed_revision": revision, "freshness": freshness}


def overall(requirement, reviews):
    states = [r["state"] for r in reviews.values()]
    if requirement == "all":
        return "changes_requested" if "changes_requested" in states else combine(states)
    for state in ("changes_requested", "approved", "stale", "partial", "in_review"):
        if state in states:
            return state
    return "unreviewed"


def automation(registry, cid):
    component, files = registry.components[cid], registry.files[cid]
    if component.get("implementation") == "planned" or not files:
        return {"state": "not_applicable", "note": None}
    for entry in registry.policy.get("automation", []):
        if all(matches(p, entry["patterns"]) for p in files):
            return {"state": "ci", "note": entry["note"]}
    if registry.test_files[cid]:
        return {"state": "tests_present", "note": "Tests exist; no workflow runs them and no result is recorded."}
    return {"state": "none", "note": None}


def evaluate(registry, records):
    """{component id: evaluation}."""
    result = {}
    for cid in sorted(registry.components):
        component = registry.components[cid]
        level, escalations = registry.criticality(cid)
        group = component.get("group", False)
        implementation = component.get("implementation", "planned")
        if group:
            below = {c.get("implementation") for k, c in registry.components.items() if k.startswith(cid + ".")} - {None}
            implementation = "planned" if below <= {"planned"} else "implemented" if below == {"implemented"} else "partial"
        applicable = not group and implementation != "planned"
        requirement = registry.policy["levels"][level]["requirement"]
        required = [] if group else registry.required_dimensions(cid)
        history = records.by_component.get(cid, [])
        current = registry.fingerprint(cid) if applicable else None
        reviews = {}
        for reviewer in registry.maintainers:
            if applicable:
                review = review_of(registry, cid, history, reviewer, required, current)
                if requirement == "none" and review["state"] == "unreviewed":
                    review |= {"state": "exempt", "dimensions": {}}
            else:
                review = {"state": "not_applicable", "dimensions": {}, "reviewed_revision": None, "freshness": "not_reviewed"}
            reviews[reviewer] = review
        if not applicable:
            state = "not_applicable"
        elif requirement == "none":
            flagged = any(r["state"] == "changes_requested" for r in reviews.values())
            state = "changes_requested" if flagged else "exempt"
        else:
            state = overall(requirement, reviews)
        done = [d for d in required if (all if requirement == "all" else any)(
            r["dimensions"].get(d) == "approved" for r in reviews.values())]
        freshness = {r["freshness"] for r in reviews.values()}
        result[cid] = {
            "criticality": level,
            "escalations": escalations,
            "implementation": implementation,
            "requirement": requirement,
            "required_dimensions": required,
            "required_maintainers": sorted(registry.maintainers) if requirement != "none" and not group else [],
            "reviews": reviews,
            "overall": state,
            "freshness": "stale" if "stale" in freshness else "current" if "current" in freshness else "not_reviewed",
            "completed_dimensions": done if applicable else [],
            "outstanding_dimensions": [d for d in required if d not in done] if applicable and requirement != "none" else [],
            "automated_verification": automation(registry, cid) if not group else {"state": "not_applicable", "note": None},
            "fingerprints": current,
        }
    for cid, item in result.items():
        item["release"] = release(registry, result, cid)
    return result


def release(registry, result, cid):
    item = result[cid]
    if registry.components[cid].get("group") or item["implementation"] == "planned":
        return {"maturity": "planned" if item["implementation"] == "planned" else "development", "eligible_for_stable": False,
                "blockers": ["not implemented" if item["implementation"] == "planned" else "a grouping node; see its components"]}
    pending = ("unreviewed", "in_review", "partial", "stale", "changes_requested")
    blockers = []
    if item["overall"] in pending:
        blockers.append(f"{item['criticality']} human review {item['overall']}")
    if item["implementation"] != "implemented":
        blockers.append(f"implementation is {item['implementation']}")
    waiting = [d for d in registry.closure(cid) if result[d]["overall"] in pending]
    if waiting:
        blockers.append(f"{len(waiting)} dependencies await review")
    blockers.append("no automated verification result is recorded")
    if item["overall"] in pending:
        maturity = "development" if item["overall"] == "partial" else "experimental"
    else:
        maturity = "candidate"
    return {"maturity": maturity, "eligible_for_stable": False, "blockers": blockers}


def authentication(maintainers):
    keys = sum(len(enrolled_keys(m)) for m in maintainers.values())
    return {
        "mechanism": "ssh security-key signature (user presence) over a revision-bound record",
        "enrolled_keys": keys,
        "can_record_approval": keys > 0,
        "note": "No review key is enrolled, so no human approval can currently be recorded." if not keys
        else "Only maintainers with an enrolled security key can record approval.",
    }
