"""Review states, derived from the inventory and the private record."""
import datetime
import hashlib
import json
import subprocess
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from .inventory import LEVELS, git

PENDING = ("changed", "unreviewed", "partial")
STATES = ("unreviewed", "reviewed", "changed", "partial", "exempt", "planned")
FILE_KINDS = ("source", "tests", "specifications")


@dataclass(frozen=True)
class Change:
    kind: str  # source, tests, specifications, dependencies or external
    name: str  # a path, or a crate for `external`
    old: str | None
    new: str | None
    via: str | None = None  # the dependency that owns the file

    @property
    def action(self):
        return "added" if self.old is None else "removed" if self.new is None else "modified"


@dataclass
class Item:
    id: str
    component: dict
    criticality: str
    state: str
    record: dict = field(default_factory=dict)
    changes: list = field(default_factory=list)

    @property
    def category(self):
        return self.id.split(".")[0]


def fingerprint(snapshot):
    return hashlib.sha256(json.dumps(snapshot, sort_keys=True).encode()).hexdigest()


def compare(old, new):
    changes = []

    def walk(kind, before, after, via=None):
        for name in sorted(set(before) | set(after)):
            if before.get(name) != after.get(name):
                changes.append(Change(kind, name, before.get(name), after.get(name), via))

    for kind in (*FILE_KINDS, "external"):
        walk(kind, old.get(kind, {}), new.get(kind, {}))
    before, after = old.get("dependencies", {}), new.get("dependencies", {})
    for dependency in sorted(set(before) | set(after)):
        walk("dependencies", before.get(dependency, {}), after.get(dependency, {}), dependency)
    return changes


def evaluate(inventory, cid, record):
    component = inventory.components[cid]
    record = record or {}
    criticality = inventory.criticality(cid)
    status = record.get("status")
    changes = []
    if component["implementation"] == "planned":
        state = "planned"
    elif status in ("reviewed", "partial"):
        changes = compare(record["snapshot"], inventory.snapshot(cid))
        chosen = set(record.get("files", []))
        if status == "partial" and chosen:
            changes = [c for c in changes if c.kind in ("dependencies", "external") or c.name in chosen]
        state = "changed" if changes else status
    elif status in ("exempt", "unreviewed"):
        state = status
    else:
        default = component.get("review") or ("exempt" if criticality in ("R2", "R3") else "required")
        state = "exempt" if default == "exempt" else "unreviewed"
    return Item(cid, component, criticality, state, record, changes)


def evaluate_all(inventory, records):
    return [evaluate(inventory, cid, records.get(cid)) for cid in sorted(inventory.components)]


def queue_order(item):
    return LEVELS.index(item.criticality), PENDING.index(item.state) if item.state in PENDING else 9, item.id


def summary(items):
    count = {state: sum(i.state == state for i in items) for state in STATES}
    applicable = len(items) - count["planned"] - count["exempt"]
    return count | {
        "registered": len(items),
        "implemented": len(items) - count["planned"],
        "applicable": applicable,
        "critical_pending": sum(i.criticality == "R0" and i.state in PENDING for i in items),
        "percent": 100 * count["reviewed"] / applicable if applicable else None,
    }


# -- marking -------------------------------------------------------------


def today():
    return datetime.date.today().isoformat()


def keep(record, **more):
    """A new record that carries the notes forward; notes are never dropped."""
    return ({"notes": record["notes"]} if record and record.get("notes") else {}) | more


def note(record, text):
    record.setdefault("notes", []).append({"date": today(), "text": text})


def mark(inventory, cid, record, partial=False, files=(), aspects=()):
    """The new record for a component reviewed as it is now."""
    snapshot = inventory.snapshot(cid, write=True)
    status = "partial" if partial else "reviewed"
    chosen = set()
    if partial and (files or aspects) and record and record.get("status") in ("reviewed", "partial"):
        # Adding to an earlier review must not silently accept later changes to
        # what was reviewed then: those parts keep their old baseline.
        old = record["snapshot"]
        covered = {p for k in FILE_KINDS for p in old.get(k, {})}
        previous = set(record.get("files", [])) or (covered if record["status"] == "reviewed" else set())
        for kind in FILE_KINDS:
            for path in previous - set(files):
                if path in old.get(kind, {}):
                    snapshot[kind][path] = old[kind][path]
                else:
                    snapshot[kind].pop(path, None)
        snapshot["dependencies"] = old.get("dependencies", {})
        snapshot["external"] = old.get("external", {})
        aspects = [*record.get("aspects", []), *aspects]
        chosen = previous | set(files) if files else set(record.get("files", []))
        if record["status"] == "reviewed" and {p for k in FILE_KINDS for p in snapshot[k]} <= previous | set(files):
            status, chosen = "reviewed", set()
    elif partial:
        chosen = set(files)
    new = keep(record, status=status, reviewed_at=today(), snapshot=snapshot, fingerprint=fingerprint(snapshot),
               revision=(git(inventory.root, "rev-parse", "--verify", "-q", "HEAD", check=False) or b"").decode().strip() or None,
               uncommitted=uncommitted(inventory, cid))
    if chosen:
        new["files"] = sorted(chosen)
    if status == "partial" and aspects:
        new["aspects"] = sorted(set(aspects))
    return new


def uncommitted(inventory, cid):
    """Whether anything the review covers differs from HEAD."""
    paths = set(inventory.source[cid]) | set(inventory.tests[cid]) | set(inventory.components[cid].get("specifications", []))
    for dependency in inventory.closure(cid):
        paths |= set(inventory.source[dependency])
    raw = git(inventory.root, "status", "--porcelain", "-z", "--untracked-files=all")
    dirty = {entry[3:] for entry in raw.decode("utf-8", "surrogateescape").split("\0") if entry}
    return bool(paths & dirty)


# -- differences ---------------------------------------------------------


def blob(root, object_id):
    return git(root, "cat-file", "blob", object_id, check=False)


def diff(root, changes, arguments=(), capture=False):
    """Run `git diff` between the reviewed and the current contents.

    Returns (git's output when captured, names whose old contents are gone).
    """
    missing = []
    with tempfile.TemporaryDirectory(prefix="spectra-review-") as directory:
        base = Path(directory)
        (base / "a").mkdir()
        (base / "b").mkdir()
        for change in changes:
            if change.kind == "external":
                continue
            old = blob(root, change.old) if change.old else None
            if change.old and old is None:
                missing.append(change.name)
                continue
            for side, content in (("a", old), ("b", (Path(root) / change.name).read_bytes() if change.new else None)):
                if content is not None:
                    target = base / side / change.name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(content)
        run = subprocess.run(["git", "diff", "--no-index", "--no-prefix", *arguments, "a", "b"],
                             cwd=base, capture_output=capture)
        if run.returncode > 1:
            raise RuntimeError("git diff failed")
    return (run.stdout.decode("utf-8", "replace") if capture else ""), missing


def line_counts(root, changes):
    """(added, removed, names that could not be compared)."""
    out, missing = diff(root, changes, ["--numstat", "-M"], capture=True)
    added = removed = 0
    for line in out.splitlines():
        a, r, _ = line.split("\t", 2)
        added += int(a) if a.isdigit() else 0
        removed += int(r) if r.isdigit() else 0
    return added, removed, missing
