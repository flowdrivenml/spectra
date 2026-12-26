"""Create the Spectra Engineering project. Dry run unless --apply.

Uses `gh`, which needs the `project` scope. Nothing here runs in CI.
"""
import json
import shlex
import subprocess
import tomllib


def gh(*args, stdin=None):
    run = subprocess.run(["gh", *args], capture_output=True, text=True, input=stdin)
    if run.returncode:
        raise RuntimeError(f"gh {shlex.join(args)}: {run.stderr.strip()}")
    return json.loads(run.stdout) if run.stdout.strip() else None


def plan(config, existing_fields=(), existing_views=()):
    """Steps still missing, so that running it twice changes nothing."""
    fields = [f for f in config["fields"] if f["name"].lower() not in {n.lower() for n in existing_fields}]
    views = [v for v in config["views"] if v["name"].lower() not in {n.lower() for n in existing_views}]
    return fields, views


def setup(root, owner, apply, out=print):
    config = tomllib.loads((root / "governance/project.toml").read_text())
    title = config["title"]
    if not apply:
        fields, views = plan(config)
        out(f"Dry run. With --apply, as {owner}:")
        out(f"  create project {title!r} unless it exists")
        for f in fields:
            out(f"  field  {f['name']} ({f['type']}) {', '.join(f.get('options', []))}")
        for v in views:
            out(f"  view   {v['name']} ({v['layout']}) filter={v.get('filter', '')!r}")
        out("Set by hand: grouping, sorting and visible columns of each view.")
        return 0
    projects = gh("project", "list", "--owner", owner, "--format", "json", "--limit", "100")["projects"]
    found = next((p for p in projects if p["title"] == title), None)
    if found is None:
        found = gh("project", "create", "--owner", owner, "--title", title, "--format", "json")
    number = str(found["number"])
    have = gh("project", "field-list", number, "--owner", owner, "--format", "json", "--limit", "100")["fields"]
    user = gh("api", f"users/{owner}")
    base = f"orgs/{owner}" if user["type"] == "Organization" else f"users/{user['id']}"
    query = "query($id:ID!){node(id:$id){... on ProjectV2{views(first:50){nodes{name}}}}}"
    views = gh("api", "graphql", "-f", f"query={query}", "-f", f"id={found['id']}")["data"]["node"]["views"]["nodes"]
    fields, missing = plan(config, [f["name"] for f in have], [v["name"] for v in views])
    for f in fields:
        args = ["project", "field-create", number, "--owner", owner, "--name", f["name"], "--data-type", f["type"]]
        if f.get("options"):
            args += ["--single-select-options", ",".join(f["options"])]
        gh(*args)
        out(f"created field {f['name']}")
    for v in missing:
        body = {"name": v["name"], "layout": v["layout"]} | ({"filter": v["filter"]} if v.get("filter") else {})
        gh("api", "-X", "POST", f"{base}/projectsV2/{number}/views", "-H", "X-GitHub-Api-Version: 2026-03-10",
           "--input", "-", stdin=json.dumps(body))
        out(f"created view {v['name']}")
    out(f"Project {number} is configured. Grouping and columns are set by hand.")
    return 0
