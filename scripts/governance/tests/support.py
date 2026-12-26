"""A throwaway repository with invented reviewers. Nothing here is real evidence."""
import contextlib
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from govlib import cli, snapshot  # noqa: E402

REPOSITORY = HERE.parents[2]
FAKE_KEY = "sk-ssh-ed25519@openssh.com AAAAfixture"

MAINTAINERS = f"""
[[maintainers]]
id = "ada"
name = "Ada (fixture)"
status = "active"
github = "ada-fixture"
keys = [{{ public = "{FAKE_KEY}" }}]

[[maintainers]]
id = "bob"
name = "Bob (fixture)"
status = "active"
github = "bob-fixture"
keys = [{{ public = "{FAKE_KEY}" }}]
"""

COMPONENTS = """
[[components]]
id = "core.types"
name = "Types"
description = "Canonical types."
criticality = "R0"
implementation = "implemented"
paths = ["src/types/**"]
dimensions = ["temporal"]

[[components]]
id = "core.sampler"
name = "Sampler"
description = "Sampling."
criticality = "R0"
implementation = "implemented"
paths = ["src/sampler/**"]
tests = ["tests/sampler/**"]
specifications = ["docs/sampler.md"]
dependencies = ["core.types"]

[[components]]
id = "ui.clock"
name = "Clock"
description = "Terminal clock."
criticality = "R2"
implementation = "implemented"
paths = ["src/clock/**"]

[[components]]
id = "tools.config"
name = "Config"
description = "Configuration."
criticality = "R1"
implementation = "implemented"
paths = ["src/config/**"]
"""


def fake_verifier(record, data, signature, maintainer):
    return None if signature == b"fixture" and maintainer.get("keys") else "unsigned"


class Fixture(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.git("init", "-q", "-b", "main")
        (self.root / "governance").mkdir()
        shutil.copy(REPOSITORY / "governance/policy.toml", self.root / "governance/policy.toml")
        self.write("governance/maintainers.toml", MAINTAINERS)
        self.write("governance/components/all.toml", COMPONENTS)
        for path in ("src/types/a.rs", "src/sampler/a.rs", "src/clock/a.rs", "src/config/a.rs", "tests/sampler/t.rs", "docs/sampler.md"):
            self.write(path, f"// {path}\n")
        self.commit()

    def git(self, *args):
        base = ["git", "-C", str(self.root), "-c", "user.name=fixture", "-c", "user.email=fixture@invalid", "-c", "commit.gpgsign=false"]
        return subprocess.run([*base, *args], check=True, capture_output=True, text=True).stdout.strip()

    def write(self, path, text):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text)

    def edit(self, path, old, new):
        text = (self.root / path).read_text()
        self.assertIn(old, text)
        self.write(path, text.replace(old, new, 1))

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", "fixture")

    def gov(self, *args, verifier=fake_verifier):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = cli.main(["--root", str(self.root), *args], verifier=verifier)
        return code, out.getvalue() + err.getvalue()

    def review(self, component, reviewer, dimensions="implementation,testing,temporal", outcome="approved", signed=True):
        """Draft through the real command, then attach a fixture signature."""
        drafts = self.root / "governance/reviews" / component
        before = set(drafts.glob("*.toml"))
        code, out = self.gov("prepare-review", component, "--reviewer", reviewer, "--dimensions", dimensions, "--outcome", outcome)
        self.assertEqual(code, 0, out)
        (path,) = set(drafts.glob("*.toml")) - before
        # Unique, ordered names even when two drafts share a second.
        self.count = getattr(self, "count", 0) + 1
        final = drafts / f"{self.count:03}.toml"
        text = path.read_text().replace(f'id = "', f'id = "{self.count:03}-', 1)
        path.unlink()
        final.write_text(text)
        if signed:
            Path(f"{final}.sig").write_bytes(b"fixture")
        self.commit()
        return final

    def approve_all(self, component, dimensions="implementation,testing,temporal"):
        for reviewer in ("ada", "bob"):
            self.review(component, reviewer, dimensions)

    def data(self, verifier=fake_verifier):
        return snapshot.build(self.root, verifier)

    def component(self, cid, **kwargs):
        return next(c for c in self.data(**kwargs)["components"] if c["id"] == cid)

    def diff(self, base="HEAD"):
        code, out = self.gov("diff", "--base", base, "--format", "json")
        return code, json.loads(out)
