"""Read repository files from the working tree or from a git revision."""
import re
import subprocess
from functools import lru_cache
from pathlib import Path


def git(root, *args, check=True):
    run = subprocess.run(["git", "-C", str(root), *args], capture_output=True)
    if check and run.returncode:
        raise RuntimeError(f"git {' '.join(args)}: {run.stderr.decode(errors='replace').strip()}")
    return run.stdout if run.returncode == 0 else None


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


class Tree:
    """Files of the working tree (`rev=None`) or of a commit."""

    def __init__(self, root, rev=None, roots=()):
        self.root, self.rev = Path(root), rev
        self._cache = {}
        if rev is None:
            listed = self._split(git(root, "ls-files", "-z"))
            if roots:
                # Untracked files count only inside the declared roots.
                listed += self._split(git(root, "ls-files", "-z", "--others", "--exclude-standard", "--", *roots))
            self.files = sorted({p for p in listed if (self.root / p).is_file()})
        else:
            self.files = sorted(self._split(git(root, "ls-tree", "-r", "-z", "--name-only", rev)))
        self._set = set(self.files)

    @staticmethod
    def _split(raw):
        return [p for p in raw.decode("utf-8", "surrogateescape").split("\0") if p]

    def exists(self, path):
        return path in self._set

    def select(self, patterns, exclude=()):
        return [p for p in self.files if matches(p, patterns) and not matches(p, exclude)]

    def read(self, path):
        if path not in self._cache:
            if self.rev is None:
                self._cache[path] = (self.root / path).read_bytes()
            else:
                self._cache[path] = git(self.root, "cat-file", "blob", f"{self.rev}:{path}")
        return self._cache[path]

    def text(self, path):
        return self.read(path).decode("utf-8", "replace")
