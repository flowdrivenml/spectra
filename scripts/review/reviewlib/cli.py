"""Command line. Only the person running it decides what has been reviewed."""
import argparse
import os
import shlex
import subprocess
import sys
import tempfile
from pathlib import Path

from .inventory import LEVELS, Inventory, git
from .state import LOCATION, StateError, Store
from .tracker import (FILE_KINDS, PENDING, STATES, blob, diff, evaluate, evaluate_all, keep, line_counts, mark,
                      note, queue_order, summary)

ASPECTS = ["mathematics", "implementation", "numerical", "temporal", "concurrency", "memory", "tests", "performance"]
REMINDER = "A personal record of what you have read. It is not proof of correctness."


def parser():
    top = argparse.ArgumentParser(
        prog="review",
        description="Track which parts of Spectra you have reviewed. Works offline; "
                    f"state stays in {LOCATION}, which is not committed.",
    )
    top.add_argument("--root", type=Path, help="repository (default: the one containing the current directory)")
    top.add_argument("--state", type=Path, help=f"review record (default: {LOCATION})")
    sub = top.add_subparsers(dest="command", required=True, metavar="command")

    def command(name, help, component=None):
        p = sub.add_parser(name, help=help, description=help)
        if component:
            p.add_argument("component", nargs=component, help="component id (see `review list`)")
        return p

    command("status", "summary of review progress")
    pending = command("pending", "components awaiting review, most critical first")
    pending.add_argument("--critical", action="store_true", help="only R0")
    command("changed", "reviewed components that changed since")
    command("reviewed", "components whose review is current")
    listing = command("list", "all components, with filters")
    listing.add_argument("--category", help="id prefix, such as normalization")
    listing.add_argument("--criticality", choices=LEVELS)
    listing.add_argument("--state", choices=STATES, dest="only")
    command("show", "everything about one component", component=None).add_argument("component")
    marking = command("mark", "record that you reviewed the current implementation", component="+")
    marking.add_argument("--partial", action="store_true", help="only some of it")
    marking.add_argument("--file", action="append", default=[], help="with --partial: a reviewed file (repeatable)")
    marking.add_argument("--aspect", action="append", default=[], choices=ASPECTS, help="with --partial (repeatable)")
    marking.add_argument("--note")
    noting = command("note", "add a personal note")
    noting.add_argument("component")
    noting.add_argument("text")
    command("unmark", "return a component to the review queue (notes are kept)", component="+")
    command("exempt", "decide that a component needs no manual review", component="+").add_argument("--note")
    differences = command("diff", "what changed since your last review")
    differences.add_argument("component")
    differences.add_argument("--stat", action="store_true", help="per file line counts only")
    differences.add_argument("--only", choices=[*FILE_KINDS, "dependencies"])
    opening = command("open", "open a component's files in nvim (or $REVIEW_EDITOR)")
    opening.add_argument("component")
    which = opening.add_mutually_exclusive_group()
    which.add_argument("--changed", action="store_true", help="files changed since the last review")
    which.add_argument("--previous", action="store_true", help="the reviewed versions of changed files")
    which.add_argument("--tests", action="store_true")
    which.add_argument("--spec", action="store_true", help="mathematical specification")
    which.add_argument("--docs", action="store_true", help="implementation documentation")
    opening.add_argument("--list", action="store_true", dest="print_only", help="print the paths instead")
    command("inventory", "registry problems and unclassified files")
    command("export", "print the review record, for backup").add_argument("file", nargs="?", type=Path)
    importing = command("import", "restore entries from an exported record")
    importing.add_argument("file", type=Path)
    importing.add_argument("--replace", action="store_true", help="also overwrite entries that already exist")
    return top


class Tool:
    def __init__(self, args):
        start = args.root or Path.cwd()
        self.root = Path(git(start, "rev-parse", "--show-toplevel").decode().strip())
        self.inventory = Inventory(self.root)
        self.store = Store(self.root, args.state)
        self.args = args

    def records(self):
        return self.store.read()["components"]

    def require(self, cid):
        if cid not in self.inventory.components:
            near = [c for c in sorted(self.inventory.components) if cid in c]
            hint = f" Did you mean: {', '.join(near[:6])}?" if near else " See `review list`."
            raise SystemExit(f"unknown component {cid!r}.{hint}")
        return cid

    def item(self, cid):
        return evaluate(self.inventory, self.require(cid), self.records().get(cid))

    def built(self, cid):
        if self.inventory.components[self.require(cid)]["implementation"] == "planned":
            raise SystemExit(f"{cid} is planned: there is nothing to review yet.")
        return cid


def table(items):
    width = max((len(i.id) for i in items), default=0)
    for i in items:
        print(f"{i.criticality}  {i.state:<10}  {i.id:<{width}}  {i.component['name']}")


def counts(inventory, item):
    added, removed, missing = line_counts(inventory.root, item.changes)
    kinds = {}
    for change in item.changes:
        label = f"dependency {change.via}" if change.via else {"source": "source", "tests": "test",
                                                              "specifications": "specification",
                                                              "external": "crate"}[change.kind]
        kinds[label] = kinds.get(label, 0) + 1
    text = f"{len(item.changes)} changed (+{added} -{removed}): " + ", ".join(f"{n} {k}" for k, n in kinds.items())
    if missing:
        text += f"; {len(missing)} with previous contents unavailable, not counted"
    return text


def revision_label(root, record):
    revision = record.get("revision")
    if not revision:
        return "no commit"
    known = git(root, "cat-file", "-e", f"{revision}^{{commit}}", check=False) is not None
    return revision[:12] + ("" if known else " (not in this repository)") + \
        (" + uncommitted changes" if record.get("uncommitted") else "")


def cmd_status(tool):
    records = tool.records()
    items = evaluate_all(tool.inventory, records)
    s = summary(items)
    head = (git(tool.root, "rev-parse", "--short=12", "HEAD", check=False) or b"none").decode().strip()
    percent = "n/a" if s["percent"] is None else f"{s['percent']:.1f}%"
    rows = [
        ("Revision", head),
        ("Registered components", s["registered"]),
        ("Implemented (incl. partial, prototype)", s["implemented"]),
        ("Planned", s["planned"]),
        ("Reviewed", s["reviewed"]),
        ("Unreviewed", s["unreviewed"]),
        ("Changed since review", s["changed"]),
        ("Partially reviewed", s["partial"]),
        ("Exempt", s["exempt"]),
        ("R0 awaiting review", s["critical_pending"]),
        ("Unclassified files", len(tool.inventory.unclassified)),
        ("Review completion", f"{percent} ({s['reviewed']} of {s['applicable']} applicable)"),
    ]
    for name, value in rows:
        print(f"{name:<40}{value}")
    orphans = sorted(set(records) - set(tool.inventory.components))
    if orphans:
        print(f"\nRecords for unknown components (kept): {', '.join(orphans)}")
    if tool.inventory.errors:
        print(f"\n{len(tool.inventory.errors)} registry errors: run `review inventory`.")
    print(f"\n{REMINDER}")


def cmd_pending(tool):
    items = [i for i in evaluate_all(tool.inventory, tool.records()) if i.state in PENDING]
    if tool.args.critical:
        items = [i for i in items if i.criticality == "R0"]
    table(sorted(items, key=queue_order))
    print(f"{len(items)} awaiting review.")


def cmd_changed(tool):
    items = sorted((i for i in evaluate_all(tool.inventory, tool.records()) if i.state == "changed"), key=queue_order)
    head = (git(tool.root, "rev-parse", "--short=12", "HEAD", check=False) or b"none").decode().strip()
    for i in items:
        print(f"{i.criticality}  {i.id}: {i.component['name']}")
        print(f"    previous review {i.record['reviewed_at']} at {revision_label(tool.root, i.record)}; now {head}")
        print(f"    {counts(tool.inventory, i)}")
    print(f"{len(items)} changed since review." + (" Inspect with `review diff <id>`." if items else ""))


def cmd_reviewed(tool):
    items = [i for i in evaluate_all(tool.inventory, tool.records()) if i.state == "reviewed"]
    for i in sorted(items, key=queue_order):
        print(f"{i.criticality}  {i.record['reviewed_at']}  {revision_label(tool.root, i.record)}  {i.id}")
    print(f"{len(items)} reviewed and unchanged.")


def cmd_list(tool):
    a = tool.args
    items = [i for i in evaluate_all(tool.inventory, tool.records())
             if (not a.category or i.id == a.category or i.id.startswith(a.category + "."))
             and (not a.criticality or i.criticality == a.criticality)
             and (not a.only or i.state == a.only)]
    table(items)
    print(f"{len(items)} components.")


def cmd_show(tool):
    item = tool.item(tool.args.component)
    c, inv, cid = item.component, tool.inventory, item.id
    raised = f" (declared {c['criticality']}, raised for unsafe code)" if item.criticality != c["criticality"] else ""
    print(f"{cid}: {c['name']}")
    if c.get("description"):
        print(c["description"])
    print(f"\nCriticality      {item.criticality}{raised}")
    print(f"Implementation   {c['implementation']}")
    print(f"Review state     {item.state}")
    record = item.record
    if record.get("snapshot"):
        print(f"Last reviewed    {record['reviewed_at']} at {revision_label(tool.root, record)}")
        if record.get("aspects"):
            print(f"Aspects          {', '.join(record['aspects'])}")
    for title, values in (
        ("Source files", inv.source[cid]),
        ("Tests", inv.tests[cid]),
        ("Specifications", c.get("specifications", [])),
        ("Documentation", c.get("documentation", [])),
        ("Depends on", c.get("dependencies", [])),
        ("Used by", inv.dependents(cid)),
        ("Reviewed files", record.get("files", [])),
        ("Known limitations", c.get("limitations", [])),
    ):
        if values:
            print(f"\n{title} ({len(values)})")
            for value in values:
                print(f"  {value}")
    if c.get("provenance"):
        print("\nProvenance: " + ", ".join(f"{k}={v}" for k, v in c["provenance"].items()))
    if item.changes:
        print(f"\nSince the last review: {counts(inv, item)}")
        for change in item.changes:
            via = f" [{change.via}]" if change.via else ""
            print(f"  {change.action:<8} {change.name}{via}")
    if record.get("notes"):
        print("\nNotes")
        for entry in record["notes"]:
            print(f"  {entry['date']}  {entry['text']}")


def cmd_mark(tool):
    a, inventory = tool.args, tool.inventory
    if (a.file or a.aspect) and not a.partial:
        raise SystemExit("--file and --aspect need --partial.")
    if a.file and len(a.component) > 1:
        raise SystemExit("--file applies to one component at a time.")
    ids = [tool.built(c) for c in a.component]
    files = []
    for name in a.file:
        path = name
        if path not in inventory.files and Path(name).exists():
            path = os.path.relpath(Path(name).resolve(), tool.root)
        cid = ids[0]
        if path not in {*inventory.source[cid], *inventory.tests[cid], *inventory.components[cid].get("specifications", [])}:
            raise SystemExit(f"{name} is not a file of {cid} (see `review show {cid}`).")
        files.append(path)
    if inventory.errors:
        print(f"Warning: the registry has {len(inventory.errors)} errors (`review inventory`).", file=sys.stderr)
    with tool.store.update() as records:
        for cid in ids:
            records[cid] = mark(inventory, cid, records.get(cid), a.partial, files, a.aspect)
            if a.note:
                note(records[cid], a.note)
            record = records[cid]
            print(f"{cid}: {record['status']} at {revision_label(tool.root, record)}")
            if record["uncommitted"]:
                print("  Includes uncommitted changes. Later changes are still detected; to keep the diff\n"
                      "  reconstructable beyond git's cleanup of unused objects, commit and mark again.")


def cmd_note(tool):
    cid = tool.require(tool.args.component)
    with tool.store.update() as records:
        if cid not in records:
            records[cid] = {"status": evaluate(tool.inventory, cid, None).state}
            if records[cid]["status"] == "planned":
                records[cid]["status"] = "unreviewed"
        note(records[cid], tool.args.text)
    print(f"{cid}: note added.")


def set_status(tool, status, text=None):
    ids = [tool.require(c) for c in tool.args.component]
    with tool.store.update() as records:
        for cid in ids:
            records[cid] = keep(records.get(cid), status=status)
            if text:
                note(records[cid], text)
            print(f"{cid}: {'returned to the queue' if status == 'unreviewed' else status}.")


def cmd_unmark(tool):
    set_status(tool, "unreviewed")


def cmd_exempt(tool):
    set_status(tool, "exempt", tool.args.note)


def reviewed_item(tool):
    item = tool.item(tool.args.component)
    if not item.record.get("snapshot"):
        raise SystemExit(f"{item.id} has no recorded review to compare with.")
    return item


def cmd_diff(tool):
    item = reviewed_item(tool)
    changes = [c for c in item.changes if not tool.args.only or c.kind == tool.args.only]
    if not changes:
        print(f"{item.id}: no changes since the review of {item.record['reviewed_at']}.")
        return
    for change in changes:
        if change.kind == "external":
            print(f"crate {change.name}: {change.old} -> {change.new}")
    sys.stdout.flush()
    _, missing = diff(tool.root, changes, ["-M", "--stat"] if tool.args.stat else ["-M"])
    if missing:
        print(f"\nThe diff cannot be reconstructed for {len(missing)} files: the reviewed contents are no longer\n"
              "in this git repository. They did change.", file=sys.stderr)
        for name in missing:
            print(f"  {name}", file=sys.stderr)


def cmd_open(tool):
    a, inv = tool.args, tool.inventory
    cid = tool.require(a.component)
    c = inv.components[cid]
    with tempfile.TemporaryDirectory(prefix="spectra-previous-") as directory:
        if a.changed or a.previous:
            item = reviewed_item(tool)
            changes = [x for x in item.changes if x.kind != "external"]
            if a.changed:
                paths = [x.name for x in changes if x.new]
            else:
                paths = []
                for x in changes:
                    content = blob(tool.root, x.old) if x.old else None
                    if content is None:
                        if x.old:
                            print(f"previous contents unavailable: {x.name}", file=sys.stderr)
                        continue
                    target = Path(directory) / x.name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(content)
                    paths.append(str(target))
        else:
            paths = inv.tests[cid] if a.tests else c.get("specifications", []) if a.spec else \
                c.get("documentation", []) if a.docs else inv.source[cid]
        if not paths:
            print(f"{cid}: no such files.")
        elif a.print_only:
            print("\n".join(paths))
        else:
            editor = shlex.split(os.environ.get("REVIEW_EDITOR", "nvim"))
            flags = ["-R"] if a.previous and Path(editor[0]).name in ("nvim", "vim") else []
            try:
                subprocess.run([*editor, *flags, "--", *paths], cwd=tool.root, check=False)
            except FileNotFoundError:
                raise SystemExit(f"{editor[0]} not found; set REVIEW_EDITOR or use --list.") from None


def cmd_inventory(tool):
    inv = tool.inventory
    for title, lines in (("Errors", inv.errors), ("Warnings", inv.warnings), ("Unclassified files", inv.unclassified)):
        if lines:
            print(f"{title} ({len(lines)})")
            for line in lines:
                print(f"  {line}")
    print(f"{len(inv.components)} components, {len(inv.unclassified)} unclassified files, {len(inv.errors)} errors.")
    return 1 if inv.errors else 0


def cmd_export(tool):
    data = tool.store.read()
    if tool.args.file:
        if tool.args.file.resolve() == tool.store.path.resolve():
            raise SystemExit("choose a file other than the live record.")
        Store(tool.root, tool.args.file).write(data)
        print(f"Wrote {len(data['components'])} entries to {tool.args.file}. It contains your notes.")
    else:
        import json

        print(json.dumps(data, indent=2, sort_keys=True))


def cmd_import(tool):
    incoming = tool.store.read(tool.args.file)["components"]
    added, skipped = 0, []
    with tool.store.update() as records:
        for cid, record in incoming.items():
            if cid in records and records[cid] != record and not tool.args.replace:
                skipped.append(cid)
                continue
            added += records.get(cid) != record
            records[cid] = record
    print(f"Imported {added} entries.")
    if skipped:
        print(f"Kept your current entry for: {', '.join(sorted(skipped))}. Use --replace to overwrite.")
    print("Note: diffs need the reviewed file contents, which only the original git repository may hold.")


def main(argv=None):
    args = parser().parse_args(argv)
    try:
        return globals()["cmd_" + args.command](Tool(args)) or 0
    except (StateError, RuntimeError) as error:
        print(f"review: {error}", file=sys.stderr)
        return 2
    except BrokenPipeError:
        os.dup2(os.open(os.devnull, os.O_WRONLY), sys.stdout.fileno())
        return 0
