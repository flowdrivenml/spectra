"""Implementation documentation: missing pages, broken references, invalid examples and drift.

The pages live under docs/content/documentation/next/. Everything here is a
static check of text: it runs no example and judges no prose.
"""
import json
import posixpath
import re
import tomllib

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "review"))

from reviewlib.inventory import git, matches, split  # noqa: E402

REPOSITORY_URL = "https://github.com/flowdrivenml/spectra/"
PREFIXES = ("src/", "tests/", "examples/", "scripts/", "crates/", "apps/", "configs/", "docs/", ".github/")
STATUSES = ("prototype", "implemented", "verified")
# Prose outside the site whose relative links must resolve.
PROSE = ["*.md", "scripts/**/*.md", "docs/README.md"]
ROOT = "docs/content/documentation/next/"
# Components with files matching these need a page under ROOT.
REQUIRED_FOR = ["src/**", "crates/**", "apps/**", "scripts/**", "examples/**"]
FENCE = re.compile(r"^([ \t]*)(`{3,}|~{3,})([^\n]*)\n(.*?)^[ \t]*\2[ \t]*$", re.M | re.S)


def enabled(inventory):
    """False where there is no implementation documentation at all."""
    return any(p.startswith(ROOT) for p in inventory.files)


def required(inventory, cid):
    """Whether this component must be described by an implementation page."""
    if not enabled(inventory) or inventory.components[cid]["implementation"] == "planned":
        return False
    return any(matches(p, REQUIRED_FOR) for p in inventory.source[cid])


def frontmatter(text):
    block = re.match(r"---\n(.*?)\n---\n", text, re.S)
    meta = {}
    for line in block[1].split("\n") if block else []:
        key, colon, value = line.partition(":")
        if colon:
            meta[key.strip()] = value.strip()
    return meta, text[block.end():] if block else text


def listed(value):
    return [item.strip() for item in value.split(",") if item.strip()]


class Checker:
    def __init__(self, inventory):
        self.inventory = inventory
        self.files = set(inventory.files)
        self.errors = []
        self._targets = None

    def exists(self, path):
        """A file, a directory or a glob that matches something."""
        path = path.rstrip("/")
        if path in self.files or (self.inventory.root / path).exists():
            return True
        if "*" in path:
            return bool(self.inventory.select([path]))
        return any(f.startswith(path + "/") for f in self.files)

    def run(self):
        for path in self.inventory.select(PROSE):
            self.links(path, self.inventory.text(path))
        if not enabled(self.inventory):
            return self.errors
        base = posixpath.dirname(ROOT.rstrip("/")) + "/"
        for path in self.inventory.select([base + "**/*.md", base + "**/*.mdx"]):
            self.page(path, base)
        self.coverage()
        return self.errors

    def coverage(self):
        for cid, component in sorted(self.inventory.components.items()):
            pages = component.get("documentation", [])
            if required(self.inventory, cid) and not any(p.startswith(ROOT) for p in pages):
                self.errors.append(f"{cid}: missing documentation; list its page under {ROOT} in `documentation`")

    def page(self, path, base):
        meta, body = frontmatter(self.inventory.text(path))
        index = posixpath.splitext(posixpath.basename(path))[0] == "index"
        if path.startswith(base + "stable/") and path != base + "stable/index.mdx":
            self.errors.append(f"{path}: no release is recorded, so Stable has only its landing page")
        status = meta.get("status")
        if status and status not in STATUSES:
            self.errors.append(f"{path}: status {status!r} is not one of {', '.join(STATUSES)}")
        if path.startswith(ROOT) and not index and not status:
            self.errors.append(f"{path}: an implementation page needs a status")
        evidence = listed(meta.get("evidence", ""))
        if status == "verified" and not evidence:
            self.errors.append(f"{path}: says verified, but names no `evidence`; a personal review is not evidence")
        for name, paths in (("source", listed(meta.get("source", ""))), ("evidence", evidence)):
            for item in paths:
                if not self.exists(item):
                    self.errors.append(f"{path}: {name} {item!r} does not exist")
        content = set(self.inventory.select(["docs/content/**"]))
        for slug in listed(meta.get("proposal", "")):
            options = {f"docs/content/{slug}{end}" for end in (".md", ".mdx", "/index.md", "/index.mdx")}
            if not options & content or slug.startswith(("documentation/", "engineering/")):
                self.errors.append(f"{path}: proposal {slug!r} is not a design proposal page")
        self.links(path, body)
        prose = FENCE.sub("", body)
        for name in re.findall(r"`([^`\n]+)`", prose):
            if name.startswith(PREFIXES) and not re.search(r"[<>{}$ ]|\.\.\.|…", name):
                if not self.exists(name.split("::")[0].split("#")[0].split(":")[0]):
                    self.errors.append(f"{path}: refers to `{name}`, which does not exist")
        for match in FENCE.finditer(body):
            language, _, info = match[3].strip().partition(" ")
            indent = len(match[1])
            text = "".join(line[indent:] if line[:indent].isspace() else line for line in match[4].splitlines(True))
            self.example(path, language, info, text)

    def links(self, path, text):
        # Links quoted as code are illustrations, not references.
        text = re.sub(r"`[^`\n]*`", "``", FENCE.sub("", text))
        for target in re.findall(r"\]\(\s*<?([^)\s>]+)", text):
            url = target.split("#")[0].split("?")[0]
            if url.startswith(REPOSITORY_URL):
                part = re.match(r"(?:blob|tree)/main/(.+)", url[len(REPOSITORY_URL):])
                if part and not self.exists(part[1]):
                    self.errors.append(f"{path}: broken repository link {target}")
            elif url and not re.match(r"[a-z]+:|/", url, re.I):
                if not self.exists(posixpath.normpath(posixpath.join(posixpath.dirname(path), url))):
                    self.errors.append(f"{path}: broken link {target}")

    # -- examples --------------------------------------------------------

    def example(self, path, language, info, text):
        where = f"{path}: {language or 'text'} example"
        try:
            if language == "toml":
                tomllib.loads(text)
            elif language == "json":
                json.loads(text)
        except ValueError as error:
            self.errors.append(f"{where} does not parse: {error}")
        copied = re.search(r"\bfile=(\S+)", info)
        if copied:
            source = copied[1].strip("\"'")
            squeeze = lambda t: "\n".join(line.rstrip() for line in t.strip("\n").splitlines())
            if not source in self.files:
                self.errors.append(f"{where} names the missing file {source}")
            elif squeeze(text) not in squeeze(self.inventory.text(source)):
                self.errors.append(f"{where} no longer matches {source}")
        if language in ("sh", "bash", "zsh", "shell", "console"):
            for line in text.replace("\\\n", " ").splitlines():
                self.command(where, line.strip().removeprefix("$ "))

    def targets(self):
        """Names of every package's binaries, examples, tests and features."""
        if self._targets is None:
            found = {kind: set() for kind in ("bin", "example", "test", "features")}
            self._packages = {}
            for path in self.inventory.select(["Cargo.toml", "**/Cargo.toml"]):
                manifest = tomllib.loads(self.inventory.text(path))
                base = posixpath.dirname(path)
                under = lambda name: posixpath.join(base, name)
                package = manifest.get("package", {}).get("name")
                if package:
                    self._packages[package] = base
                    if under("src/main.rs") in self.files:
                        found["bin"].add(package)
                for kind in ("bin", "example", "test"):
                    found[kind] |= {t["name"] for t in manifest.get(kind, []) if "name" in t}
                found["features"] |= set(manifest.get("features", {}))
                for kind, folder in (("bin", "src/bin"), ("example", "examples"), ("test", "tests")):
                    folder = under(folder)
                    for f in self.inventory.select([f"{folder}/*.rs", f"{folder}/*/main.rs"]):
                        name = posixpath.relpath(f, folder).split("/")[0].removesuffix(".rs")
                        found[kind].add(name)
            self._targets = found
        return self._targets

    def command(self, where, line):
        command = re.split(r"\s(?:\||&&|;|#|>)\s?", line)[0]
        words = command.split()
        if not words or words[0] == "#":
            return
        binary = None
        if words[0] == "cargo":
            own = words[: words.index("--")] if "--" in words else words
            for i, word in enumerate(own[:-1]):
                kind = {"--bin": "bin", "--example": "example", "--test": "test"}.get(word)
                if kind and own[i + 1] not in self.targets()[kind]:
                    self.errors.append(f"{where}: no {kind} target {own[i + 1]!r}")
                if kind == "bin":
                    binary = own[i + 1]
                if word in ("--features", "-F"):
                    for feature in own[i + 1].split(","):
                        if feature not in self.targets()["features"]:
                            self.errors.append(f"{where}: no cargo feature {feature!r}")
            if not binary and "run" in own and "--" in words:
                for i, word in enumerate(own[:-1]):
                    if word in ("-p", "--package") and own[i + 1] in self.targets()["bin"]:
                        binary = own[i + 1]
            words = words[words.index("--") + 1:] if binary and "--" in words else []
        elif posixpath.basename(words[0]).startswith("spectra-"):
            binary = posixpath.basename(words[0])
            if binary not in self.targets()["bin"]:
                self.errors.append(f"{where}: no binary {binary!r}")
                return
            words = words[1:]
        base = self._packages.get(binary) if binary and self.targets() else None
        if binary and (base is not None or f"src/bin/{binary}.rs" in self.files):
            # Flags are accepted by the binary's own sources or a library.
            own = [f"{base}/src/**/*.rs"] if base else []
            sources = self.inventory.select([f"src/bin/{binary}.rs", "src/**/*.rs", "crates/**/*.rs", *own])
            for flag in (w.split("=")[0] for w in words if w.startswith("--") and len(w) > 2):
                name = flag[2:].replace("-", "_")
                derived = re.compile(rf'"{re.escape(flag)}"|long\s*=\s*"{re.escape(flag[2:])}"|\blong\b[^\n]*\]\s*(?:pub\s+)?{name}\s*:', re.S)
                if flag not in ("--help", "--version") and not any(derived.search(self.inventory.text(s)) for s in sources):
                    self.errors.append(f"{where}: {binary} has no option {flag}")
            return
        if words[:2] == ["npm", "run"] and len(words) > 2 and "docs/package.json" in self.files:
            if words[2] not in json.loads(self.inventory.text("docs/package.json")).get("scripts", {}):
                self.errors.append(f"{where}: docs/package.json has no script {words[2]!r}")
        for word in words:
            name = word.removeprefix("./")
            if name.startswith(PREFIXES[:7]) and not re.search(r"[<>{}$*=:]|\.\.\.|…", name) and not self.exists(name):
                self.errors.append(f"{where}: {name} does not exist")


def check(inventory):
    return Checker(inventory).run()


def changed_files(root, base, roots):
    """Paths differing between the merge base and the working tree."""
    merge_base = git(root, "merge-base", base, "HEAD").decode().strip()
    changed = split(git(root, "diff", "--name-only", "--no-renames", "-z", merge_base))
    changed += split(git(root, "ls-files", "-z", "--others", "--exclude-standard", "--", *roots))
    return sorted(set(changed))


def drift(inventory, changed):
    """Components whose code changed while none of their documentation did."""
    if not enabled(inventory):
        return []
    pages = {p: listed(frontmatter(inventory.text(p))[0].get("source", ""))
             for p in inventory.files if p.startswith(ROOT)}
    found = []
    for cid, component in sorted(inventory.components.items()):
        if not required(inventory, cid):
            continue
        code = [p for p in changed
                if matches(p, component.get("paths", [])) and not matches(p, component.get("exclude", []))
                and matches(p, REQUIRED_FOR) and not p.endswith(".md")
                and not matches(p, component.get("tests", []))]
        if not code:
            continue
        documents = set(component.get("documentation", []))
        documents |= {page for page, sources in pages.items()
                      if any(f == s.rstrip("/") or f.startswith(s.rstrip("/") + "/") or matches(f, [s])
                             for f in code for s in sources)}
        if not documents & set(changed):
            where = ", ".join(sorted(documents)) or f"a new page under {ROOT}"
            found.append(f"{cid}: {len(code)} code files changed without documentation; update {where}")
    return found
