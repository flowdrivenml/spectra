"""Implementation documentation: missing pages, broken references, invalid examples and drift.

The pages live under `[documentation].root` in the policy. Everything here is a
static check of text: it runs no example and judges no prose.
"""
import json
import posixpath
import re
import tomllib

from .reviews import Records
from .tree import matches

REPOSITORY_URL = "https://github.com/flowdrivenml/spectra/"
PREFIXES = ("src/", "tests/", "examples/", "scripts/", "docs/", "governance/", ".github/")
STATUSES = ("prototype", "implemented", "verified")
# Prose outside the site whose relative links must resolve.
PROSE = ["*.md", "scripts/**/*.md", "governance/**/*.md", "docs/README.md"]
FENCE = re.compile(r"^([ \t]*)(`{3,}|~{3,})([^\n]*)\n(.*?)^[ \t]*\2[ \t]*$", re.M | re.S)


def config(registry):
    """The policy section, or None where there is no implementation documentation."""
    section = registry.policy.get("documentation")
    if not section or not any(p.startswith(section["root"]) for p in registry.tree.files):
        return None
    return section


def required(registry, cid):
    """Whether this component must be described by an implementation page."""
    section, component = config(registry), registry.components[cid]
    if not section or component.get("group") or component.get("implementation") == "planned":
        return False
    return any(matches(p, section["required_for"]) for p in registry.files[cid])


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
    def __init__(self, registry, records=None):
        self.registry, self.tree = registry, registry.tree
        self.records = records
        self.errors = []
        self._targets = None

    def exists(self, path):
        """A file, a directory or a glob that matches something."""
        path = path.rstrip("/")
        if self.tree.exists(path) or (self.tree.root / path).exists():
            return True
        if "*" in path:
            return bool(self.tree.select([path]))
        return any(f.startswith(path + "/") for f in self.tree.files)

    def run(self):
        for path in self.tree.select(PROSE):
            self.links(path, self.tree.text(path))
        section = config(self.registry)
        if not section:
            return self.errors
        root = section["root"]
        base = posixpath.dirname(root.rstrip("/")) + "/"
        for path in self.tree.select([base + "**/*.md", base + "**/*.mdx"]):
            self.page(path, root, base)
        self.coverage(root)
        return self.errors

    def coverage(self, root):
        for cid, component in sorted(self.registry.components.items()):
            pages = component.get("documentation", [])
            if required(self.registry, cid) and not any(p.startswith(root) for p in pages):
                self.errors.append(f"{cid}: missing documentation; list its page under {root} in `documentation`")

    def page(self, path, root, base):
        meta, body = frontmatter(self.tree.text(path))
        index = posixpath.splitext(posixpath.basename(path))[0] == "index"
        if path.startswith(base + "stable/") and path != base + "stable/index.mdx":
            self.errors.append(f"{path}: no release is recorded, so Stable has only its landing page")
        status = meta.get("status")
        if status and status not in STATUSES:
            self.errors.append(f"{path}: status {status!r} is not one of {', '.join(STATUSES)}")
        if path.startswith(root) and not index and not status:
            self.errors.append(f"{path}: an implementation page needs a status")
        if status == "verified" and not self.reviewed(path):
            self.errors.append(f"{path}: says verified, but no authenticated review record covers it")
        for source in listed(meta.get("source", "")):
            if not self.exists(source):
                self.errors.append(f"{path}: source {source!r} does not exist")
        content = self.tree.select(["docs/content/**"])
        for slug in listed(meta.get("proposal", "")):
            options = {f"docs/content/{slug}{end}" for end in (".md", ".mdx", "/index.md", "/index.mdx")}
            if not options & set(content) or slug.startswith(("documentation/", "engineering/")):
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

    def reviewed(self, page):
        records = self.records or Records(self.registry)
        return any(
            not record["problem"]
            for cid, component in self.registry.components.items()
            if page in component.get("documentation", [])
            for record in records.by_component.get(cid, [])
        )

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
            if not self.tree.exists(source):
                self.errors.append(f"{where} names the missing file {source}")
            elif squeeze(text) not in squeeze(self.tree.text(source)):
                self.errors.append(f"{where} no longer matches {source}")
        if language in ("sh", "bash", "zsh", "shell", "console"):
            for line in text.replace("\\\n", " ").splitlines():
                self.command(where, line.strip().removeprefix("$ "))

    def targets(self):
        if self._targets is None:
            manifest = tomllib.loads(self.tree.text("Cargo.toml")) if self.tree.exists("Cargo.toml") else {}
            found = {kind: {t["name"] for t in manifest.get(kind, [])} for kind in ("bin", "example", "test")}
            found["features"] = set(manifest.get("features", {}))
            for kind, folder in (("bin", "src/bin"), ("example", "examples"), ("test", "tests")):
                for f in self.tree.select([f"{folder}/*.rs", f"{folder}/*/main.rs"]):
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
            words = words[words.index("--") + 1:] if binary and "--" in words else []
        elif posixpath.basename(words[0]).startswith("spectra-"):
            binary = posixpath.basename(words[0])
            if binary not in self.targets()["bin"]:
                self.errors.append(f"{where}: no binary {binary!r}")
                return
            words = words[1:]
        if binary and self.tree.exists(f"src/bin/{binary}.rs"):
            # Flags are accepted by the binary's own source or the library.
            sources = self.tree.select([f"src/bin/{binary}.rs", "src/**/*.rs"])
            for flag in (w.split("=")[0] for w in words if w.startswith("--") and len(w) > 2):
                name = flag[2:].replace("-", "_")
                derived = re.compile(rf'"{re.escape(flag)}"|long\s*=\s*"{re.escape(flag[2:])}"|\blong\b[^\n]*\]\s*(?:pub\s+)?{name}\s*:', re.S)
                if flag not in ("--help", "--version") and not any(derived.search(self.tree.text(s)) for s in sources):
                    self.errors.append(f"{where}: {binary} has no option {flag}")
            return
        if words[:2] == ["npm", "run"] and len(words) > 2 and self.tree.exists("docs/package.json"):
            if words[2] not in json.loads(self.tree.text("docs/package.json")).get("scripts", {}):
                self.errors.append(f"{where}: docs/package.json has no script {words[2]!r}")
        for word in words:
            name = word.removeprefix("./")
            if name.startswith(PREFIXES[:4]) and not re.search(r"[<>{}$*=:]|\.\.\.|…", name) and not self.exists(name):
                self.errors.append(f"{where}: {name} does not exist")


def check(registry, records=None):
    return Checker(registry, records).run()


def drift(registry, changed):
    """Components whose code changed while none of their documentation did."""
    section = config(registry)
    if not section:
        return []
    pages = {p: listed(frontmatter(registry.tree.text(p))[0].get("source", ""))
             for p in registry.tree.files if p.startswith(section["root"])}
    found = []
    for cid, component in sorted(registry.components.items()):
        if not required(registry, cid):
            continue
        code = [p for p in changed
                if matches(p, component.get("paths", [])) and not matches(p, component.get("exclude", []))
                and matches(p, section["required_for"]) and not p.endswith(".md")
                and not matches(p, component.get("tests", []))]
        if not code:
            continue
        documents = set(component.get("documentation", []))
        documents |= {page for page, sources in pages.items()
                      if any(f == s.rstrip("/") or f.startswith(s.rstrip("/") + "/") or matches(f, [s])
                             for f in code for s in sources)}
        if not documents & set(changed):
            where = ", ".join(sorted(documents)) or f"a new page under {section['root']}"
            found.append(f"{cid}: {len(code)} code files changed without documentation; update {where}")
    return found
