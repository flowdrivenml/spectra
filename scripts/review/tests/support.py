"""A throwaway git repository with a small component inventory."""
import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from reviewlib import cli  # noqa: E402

GIT_ENV = {"GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1", "GIT_AUTHOR_NAME": "t",
           "GIT_AUTHOR_EMAIL": "t@example.invalid", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.invalid"}

DEFINITIONS = """
[[components]]
id = "core.types"
name = "Types"
criticality = "R0"
implementation = "implemented"
paths = ["src/types/**"]
external = ["num"]

[[components]]
id = "merging.ordering"
name = "Ordering"
criticality = "R0"
implementation = "implemented"
paths = ["src/merge/**"]
tests = ["tests/merge/**"]
specifications = ["docs/spec.md"]
dependencies = ["core.types"]

[[components]]
id = "config.load"
name = "Configuration"
criticality = "R1"
implementation = "implemented"
paths = ["src/config/**"]

[[components]]
id = "terminal.view"
name = "View"
criticality = "R2"
implementation = "implemented"
paths = ["src/view/**"]

[[components]]
id = "execution.graph"
name = "Graph"
criticality = "R0"
implementation = "planned"
"""


class Repository(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        saved = dict(os.environ)
        self.addCleanup(lambda: (os.environ.clear(), os.environ.update(saved)))
        os.environ.update(GIT_ENV)
        self.git("init", "-q", "-b", "main")
        self.write("scripts/review/inventory.toml", 'roots = ["src", "tests", "docs", "scripts"]\nignore = [".gitignore"]\n')
        self.write("scripts/review/components/all.toml", DEFINITIONS)
        self.write(".gitignore", "/.spectra/\n")
        self.write("Cargo.toml", '[dependencies]\nnum = "1"\n')
        self.write("Cargo.lock", '[[package]]\nname = "num"\nversion = "1.0.0"\n')
        self.write("src/types/a.rs", "struct A;\n")
        self.write("src/merge/core.rs", "fn one() {}\nfn two() {}\n")
        self.write("src/config/load.rs", "fn load() {}\n")
        self.write("src/view/draw.rs", "fn draw() {}\n")
        self.write("tests/merge/order.rs", "#[test] fn t() {}\n")
        self.write("docs/spec.md", "order by time\n")
        self.write("docs/other.md", "unrelated\n")
        self.commit()

    def write(self, path, text):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text)

    def edit(self, path, old, new):
        text = (self.root / path).read_text()
        self.assertIn(old, text)
        self.write(path, text.replace(old, new))

    def git(self, *args):
        return subprocess.run(["git", "-C", self.root, *args], check=True, capture_output=True).stdout.decode()

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", "x")

    def review(self, *args):
        """(exit code, output) of the command line, including what git prints."""
        with tempfile.TemporaryFile() as captured:
            old = [os.dup(1), os.dup(2)]
            text = io.StringIO()
            try:
                os.dup2(captured.fileno(), 1)
                os.dup2(captured.fileno(), 2)
                with contextlib.redirect_stdout(text), contextlib.redirect_stderr(text):
                    try:
                        code = cli.main(["--root", str(self.root), *args])
                    except SystemExit as stop:
                        code = stop.code
                        if isinstance(code, str):
                            print(code)
                            code = 1
            finally:
                for target, saved in zip((1, 2), old):
                    os.dup2(saved, target)
                    os.close(saved)
            captured.seek(0)
            return code, text.getvalue() + captured.read().decode()

    def ok(self, *args):
        code, out = self.review(*args)
        self.assertEqual(code, 0, out)
        return out

    def state(self, cid):
        line = next(l for l in self.ok("show", cid).splitlines() if l.startswith("Review state"))
        return line.split()[-1]

    def record(self):
        return json.loads((self.root / ".spectra/reviews.json").read_text())["components"]
