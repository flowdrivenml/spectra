"""The component inventory: definitions, their files and their content hashes.

Reads only the repository. It never reads personal review state, so it is safe
to use for anything that gets published.
"""
import json
import re
import subprocess
import tomllib
from functools import cached_property, lru_cache
from pathlib import Path

CONFIG = "scripts/review/inventory.toml"
COMPONENTS = "scripts/review/components/*.toml"
LEVELS = ["R0", "R1", "R2", "R3"]  # highest priority first
IMPLEMENTATION = ["planned", "prototype", "partial", "implemented"]
LISTS = ["paths", "exclude", "tests", "specifications", "documentation", "dependencies", "external", "limitations"]
KEYS = {"id", "name", "description", "criticality", "implementation", "review", "provenance", *LISTS}


def git(root, *args, check=True, stdin=None):
    run = subprocess.run(["git", "-C", str(root), *args], capture_output=True, input=stdin)
    if check and run.returncode:
        raise RuntimeError(f"git {' '.join(args)}: {run.stderr.decode(errors='replace').strip()}")
    return run.stdout if run.returncode == 0 else None


def split(raw):
    return [p for p in raw.decode("utf-8", "surrogateescape").split("\0") if p]


@lru_cache(maxsize=None)
def glob_regex(pattern):
    """`**` crosses directories, `*` and `?` stay within one path segment."""
    out, i = "", 0
    while i < len(pattern):
        if pattern.startswith("**/", i):
            out, i = out + "(?:.*/)?", i + 3
        elif pattern.startswith("**", i):
            out, i = out + ".*", i + 2
        elif pattern[i] == "*":
            out, i = out + "[^/]*", i + 1
        elif pattern[i] == "?":
            out, i = out + "[^/]", i + 1
        else:
            out, i = out + re.escape(pattern[i]), i + 1
    return re.compile(out + r"\Z")


def matches(path, patterns):
    return any(glob_regex(p).match(path) for p in patterns)


def unsafe_occurrences(source):
    """`unsafe` keywords outside comments and string literals (approximate)."""
    stripped = re.sub(r'//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\])*"', " ", source, flags=re.S)
    return len(re.findall(r"\bunsafe\b", stripped))


class Inventory:
    def __init__(self, root):
        self.root = Path(root)
        self.errors, self.warnings = [], []
        try:
            self.config = tomllib.loads(self.text(CONFIG))
        except (OSError, tomllib.TOMLDecodeError) as error:
            raise RuntimeError(f"{CONFIG}: {error}") from None
        listed = split(git(root, "ls-files", "-z"))
        # Untracked files count only inside the declared roots.
        listed += split(git(root, "ls-files", "-z", "--others", "--exclude-standard", "--", *self.config["roots"]))
        self.files = sorted({p for p in listed if (self.root / p).is_file()})
        self._hashes = {}
        self.components = {}
        for path in self.select([COMPONENTS]):
            try:
                entries = tomllib.loads(self.text(path)).get("components", [])
            except tomllib.TOMLDecodeError as error:
                self.errors.append(f"{path}: {error}")
                continue
            for entry in entries:
                self._add(path, entry)
        self._resolve()

    def text(self, path):
        return (self.root / path).read_text(encoding="utf-8", errors="replace")

    def select(self, patterns, exclude=()):
        return [p for p in self.files if matches(p, patterns) and not matches(p, exclude)]

    def _add(self, path, entry):
        cid = entry.get("id")
        where = f"{path}: {cid or '?'}"
        problems = [f"{where}: missing {k!r}" for k in ("id", "name", "criticality", "implementation") if k not in entry]
        problems += [f"{where}: unknown key {k!r}" for k in sorted(set(entry) - KEYS)]
        if "criticality" in entry and entry["criticality"] not in LEVELS:
            problems.append(f"{where}: criticality must be one of {', '.join(LEVELS)}")
        if "implementation" in entry and entry["implementation"] not in IMPLEMENTATION:
            problems.append(f"{where}: implementation must be one of {', '.join(IMPLEMENTATION)}")
        if entry.get("review", "required") not in ("required", "exempt"):
            problems.append(f"{where}: review must be 'required' or 'exempt'")
        problems += [f"{where}: {k} must be a list of strings" for k in LISTS
                     if k in entry and not (isinstance(entry[k], list) and all(isinstance(v, str) for v in entry[k]))]
        if cid in self.components:
            problems.append(f"{where}: duplicate component id")
        self.errors += problems
        if not problems:
            self.components[cid] = entry

    def _resolve(self):
        ignored = self.select(self.config.get("ignore", []))
        self.source, self.tests, owned = {}, {}, set(ignored)
        for cid, c in self.components.items():
            self.source[cid] = [p for p in self.select(c.get("paths", []), c.get("exclude", [])) if p not in ignored]
            self.tests[cid] = self.select(c.get("tests", []))
            owned.update(self.source[cid], self.tests[cid], c.get("specifications", []), c.get("documentation", []))
            for dependency in c.get("dependencies", []):
                if dependency not in self.components:
                    self.errors.append(f"{cid}: unknown dependency {dependency!r}")
            for path in c.get("specifications", []) + c.get("documentation", []):
                if path not in self.files:
                    self.errors.append(f"{cid}: referenced file {path!r} does not exist")
            planned = c["implementation"] == "planned"
            if planned and self.source[cid]:
                self.warnings.append(f"{cid}: marked planned but {len(self.source[cid])} files match")
            elif not planned and not self.source[cid]:
                self.errors.append(f"{cid}: marked {c['implementation']} but no file matches its paths")
        self.unclassified = [p for p in self.files if p not in owned]
        self._find_cycles()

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

    def criticality(self, cid):
        """The declared level, raised to R0 where the component has unsafe Rust."""
        declared = self.components[cid]["criticality"]
        if declared != "R0" and any(
            unsafe_occurrences(self.text(p)) for p in self.source[cid]
            if p.endswith(".rs") and not p.startswith("tests/")
        ):
            return "R0"
        return declared

    # -- content ---------------------------------------------------------

    def hashes(self, paths, write=False):
        """Git blob ids of working tree files. `write` also stores the blobs,
        so that the exact contents can be shown again later."""
        wanted = [p for p in paths if write or p not in self._hashes]
        if wanted:
            flags = ["--no-filters"] + (["-w"] if write else [])
            out = git(self.root, "hash-object", *flags, "--stdin-paths",
                      stdin="".join(p + "\n" for p in wanted).encode("utf-8", "surrogateescape"))
            self._hashes.update(zip(wanted, out.decode().split()))
        return {p: self._hashes[p] for p in paths}

    @cached_property
    def _cargo(self):
        def load(name):
            return tomllib.loads(self.text(name)) if name in self.files else {}

        manifest, lock = load("Cargo.toml"), load("Cargo.lock")
        declared = manifest.get("workspace", {}).get("dependencies") or manifest.get("dependencies", {})
        return declared, lock.get("package", [])

    def external(self, cid):
        """Requirement and locked versions of the crates named in `external`, by
        this component or anything it depends on."""
        declared, locked = self._cargo
        names = {n for item in [cid, *self.closure(cid)] for n in self.components[item].get("external", [])}
        return {
            name: json.dumps([declared.get(name), sorted(p["version"] for p in locked if p["name"] == name)], sort_keys=True)
            for name in sorted(names)
        }

    def snapshot(self, cid, write=False):
        """Everything whose change should bring a component back for review."""
        def own(item):
            specifications = self.components[item].get("specifications", [])
            return self.source[item] + [p for p in specifications if p in self.files]

        c = self.components[cid]
        specifications = [p for p in c.get("specifications", []) if p in self.files]
        everything = sorted({p for item in [cid, *self.closure(cid)] for p in own(item)} | set(self.tests[cid]))
        ids = self.hashes(everything, write)
        return {
            "source": {p: ids[p] for p in self.source[cid]},
            "tests": {p: ids[p] for p in self.tests[cid] if p not in self.source[cid]},
            "specifications": {p: ids[p] for p in specifications},
            "dependencies": {d: {p: ids[p] for p in own(d)} for d in self.closure(cid)},
            "external": self.external(cid),
        }
