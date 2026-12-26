"""Policy, maintainers and components, as found in one tree."""
import hashlib
import json
import re
import tomllib
from pathlib import Path

from .schema import check
from .tree import Tree, matches

LEVELS = ["R0", "R1", "R2", "R3"]  # highest first
SCHEMAS = Path(__file__).resolve().parents[3] / "governance" / "schemas"


def highest(*levels):
    return min(levels, key=LEVELS.index)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def digest_json(value):
    return digest(json.dumps(value, sort_keys=True, separators=(",", ":")).encode())


def load_schema(name):
    return json.loads((SCHEMAS / f"{name}.schema.json").read_text())


def read_policy(root):
    return tomllib.loads((Path(root) / "governance/policy.toml").read_text())


class Registry:
    def __init__(self, tree):
        self.tree, self.errors, self.warnings = tree, [], []
        self.policy = tomllib.loads(tree.text("governance/policy.toml"))
        self.maintainers = {m["id"]: m for m in tomllib.loads(tree.text("governance/maintainers.toml"))["maintainers"]}
        self.components = {}
        schema = load_schema("component")
        for path in tree.select(["governance/components/*.toml"]):
            try:
                entries = tomllib.loads(tree.text(path)).get("components", [])
            except tomllib.TOMLDecodeError as error:
                self.errors.append(f"{path}: {error}")
                continue
            for entry in entries:
                problems = check(entry, schema, where=f"{path}:{entry.get('id', '?')}")
                self.errors += problems
                if "id" not in entry or entry.get("criticality") not in LEVELS:
                    continue
                if entry["id"] in self.components:
                    self.errors.append(f"{path}: duplicate component id {entry['id']!r}")
                    continue
                self.components[entry["id"]] = entry
        self._resolve()

    @classmethod
    def load(cls, root, rev=None):
        roots = () if rev else read_policy(root)["inventory"]["roots"]
        return cls(Tree(root, rev, roots))

    # -- files -----------------------------------------------------------

    def _resolve(self):
        inventory = self.policy["inventory"]
        self.excluded = [(e["pattern"], e["reason"], self.tree.select([e["pattern"]])) for e in inventory.get("exclude", [])]
        hidden = {p for _, _, files in self.excluded for p in files}
        self.files, self.test_files, owned = {}, {}, set()
        for cid, c in self.components.items():
            self.files[cid] = [p for p in self.tree.select(c.get("paths", []), c.get("exclude", [])) if p not in hidden]
            self.test_files[cid] = self.tree.select(c.get("tests", []))
            owned.update(self.files[cid], self.test_files[cid], c.get("specifications", []), c.get("documentation", []))
            self._validate_component(cid, c)
        self.unclassified = []
        for path in self.tree.files:
            if path in owned or path in hidden:
                continue
            executable = path in inventory.get("executable_names", []) or path.endswith(tuple(inventory["executable_suffixes"]))
            levels = [r["level"] for r in self.policy.get("floors", []) + self.policy.get("rules", []) if matches(path, [r["pattern"]])]
            if levels and not executable:
                continue  # classified by a path rule
            # Unknown code is treated cautiously until someone classifies it.
            level = "R0" if path.startswith("src/") else "R1"
            self.unclassified.append({"path": path, "executable": executable, "provisional_criticality": highest(level, *levels)})
        self._find_cycles()

    def _validate_component(self, cid, c):
        dimensions = self.policy["dimensions"]
        for name in c.get("dimensions", []) + [d for ds in c.get("dependency_impact", {}).values() for d in ds]:
            if name not in dimensions:
                self.errors.append(f"{cid}: unknown dimension {name!r}")
        if "parent" in c and c["parent"] not in self.components:
            self.errors.append(f"{cid}: unknown parent {c['parent']!r}")
        for dependency in c.get("dependencies", []):
            if dependency not in self.components:
                self.errors.append(f"{cid}: unknown dependency {dependency!r}")
        for path in c.get("specifications", []) + c.get("documentation", []):
            if not self.tree.exists(path):
                self.errors.append(f"{cid}: referenced file {path!r} does not exist")
        if c.get("group"):
            return
        implementation = c.get("implementation")
        if implementation is None:
            self.errors.append(f"{cid}: implementation is required")
        elif implementation == "planned" and self.files[cid]:
            self.warnings.append(f"{cid}: marked planned but {len(self.files[cid])} files match")
        elif implementation != "planned" and not self.files[cid]:
            self.errors.append(f"{cid}: marked {implementation} but no file matches its paths")

    def _find_cycles(self):
        state, stack = {}, []

        def visit(cid):
            if state.get(cid) == 2:
                return
            if state.get(cid) == 1:
                self.errors.append("dependency cycle: " + " -> ".join(stack[stack.index(cid):] + [cid]))
                return
            state[cid] = 1
            stack.append(cid)
            for dependency in self.components[cid].get("dependencies", []):
                if dependency in self.components:
                    visit(dependency)
            stack.pop()
            state[cid] = 2

        for cid in sorted(self.components):
            visit(cid)

    # -- relations -------------------------------------------------------

    def closure(self, cid):
        """Transitive dependencies; safe even when a cycle exists."""
        seen, todo = set(), list(self.components[cid].get("dependencies", []))
        while todo:
            item = todo.pop()
            if item in self.components and item not in seen and item != cid:
                seen.add(item)
                todo += self.components[item].get("dependencies", [])
        return sorted(seen)

    def dependents(self, cid):
        return sorted(k for k, c in self.components.items() if cid in c.get("dependencies", []))

    # -- policy ----------------------------------------------------------

    def unsafe_count(self, cid):
        return sum(unsafe_occurrences(self.tree.text(p)) for p in self.files[cid] if p.endswith(".rs") and not p.startswith("tests/"))

    def criticality(self, cid):
        """Declared level raised by path floors and unsafe code. Never lowered."""
        declared, notes = self.components[cid]["criticality"], []
        level = declared
        for floor in self.policy.get("floors", []):
            if any(matches(p, [floor["pattern"]]) for p in self.files[cid]) and highest(level, floor["level"]) != level:
                level = highest(level, floor["level"])
                notes.append(f"{floor['level']}: {floor['reason']}")
        if level != "R0" and self.unsafe_count(cid):
            level = "R0"
            notes.append("R0: contains unsafe code")
        return level, notes

    def required_dimensions(self, cid):
        level = self.policy["levels"][self.criticality(cid)[0]]
        wanted = set(level["dimensions"]) | set(self.components[cid].get("dimensions", []))
        return [d for d in self.policy["dimensions"] if d in wanted]

    # -- fingerprints ----------------------------------------------------

    def hash_files(self, paths):
        lines = [f"{p}\0{digest(self.tree.read(p))}\n" for p in sorted(set(paths))]
        return digest("".join(lines).encode("utf-8", "surrogateescape"))

    def build_fingerprint(self, cid):
        """Compiler features, edition and the locked versions of declared crates."""
        if not any(p.endswith(".rs") for p in self.files[cid]) or not self.tree.exists("Cargo.toml"):
            return digest_json(None)
        manifest = tomllib.loads(self.tree.text("Cargo.toml"))
        locked = tomllib.loads(self.tree.text("Cargo.lock")).get("package", []) if self.tree.exists("Cargo.lock") else []
        external = self.components[cid].get("external", [])
        dependencies = manifest.get("dependencies", {})
        return digest_json({
            "edition": manifest.get("package", {}).get("edition"),
            "features": manifest.get("features", {}),
            "external": {n: [sorted(p["version"] for p in locked if p["name"] == n), dependencies.get(n)] for n in sorted(external)},
        })

    def content(self, cid):
        c = self.components[cid]
        return {
            "source": self.hash_files(self.files[cid]),
            "specifications": self.hash_files([p for p in c.get("specifications", []) if self.tree.exists(p)]),
            "build": self.build_fingerprint(cid),
        }

    def fingerprint(self, cid):
        c = self.components[cid]
        definition = {k: c.get(k) for k in ("paths", "exclude", "tests", "specifications", "dependencies", "dependency_impact", "external")}
        definition |= {"criticality": self.criticality(cid)[0], "dimensions": self.required_dimensions(cid)}
        return self.content(cid) | {
            "tests": self.hash_files(self.test_files[cid]),
            "definition": digest_json(definition),
            "dependencies": {d: digest_json(self.content(d)) for d in self.closure(cid)},
        }


def unsafe_occurrences(source):
    """`unsafe` keywords outside comments and string literals (approximate)."""
    stripped = re.sub(r'//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\])*"', " ", source, flags=re.S)
    return len(re.findall(r"\bunsafe\b", stripped))
