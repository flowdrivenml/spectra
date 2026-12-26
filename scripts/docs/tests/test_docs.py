"""Documentation checks and the public inventory, on a throwaway repository."""
import json
import subprocess
import sys
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[2]
sys.dont_write_bytecode = True
sys.path.insert(0, str(SCRIPTS / "review" / "tests"))

from support import Repository  # noqa: E402

ROOT = "docs/content/documentation/next"
PAGE = "---\ndescription: d\nstatus: implemented\n---\n\n# Page\n"
DEFINITIONS = "scripts/review/components/all.toml"


class Documentation(Repository):
    def setUp(self):
        super().setUp()
        self.write("Cargo.toml", '[package]\nname = "x"\n[features]\nfast = []\n')
        self.write("src/bin/spectra-x.rs", 'match a { "--job" => (), }\n')
        self.write(f"{ROOT}/index.mdx", "---\ndescription: d\n---\n\n# Next\n")
        self.write(f"{ROOT}/all.mdx", PAGE)
        for folder in ("types", "merge", "config", "view"):
            self.edit(DEFINITIONS, f'paths = ["src/{folder}/**"]',
                      f'paths = ["src/{folder}/**"]\ndocumentation = ["{ROOT}/all.mdx"]')
        self.commit()

    def run_tool(self, name, *args):
        run = subprocess.run([sys.executable, SCRIPTS / "docs" / name, "--root", self.root, *args],
                             capture_output=True, text=True)
        return run.returncode, run.stdout + run.stderr

    def problems(self, body="", page=PAGE):
        self.write(f"{ROOT}/all.mdx", page + body)
        code, out = self.run_tool("check")
        self.assertEqual(code, int("documentation: " in out), out)
        return out

    def assertReported(self, body, text):
        self.assertIn(text, self.problems(body))

    def test_a_complete_repository_passes(self):
        out = self.problems(
            "\nSee `src/types/a.rs` and [it](index.mdx). An example link `[a](gone.mdx)`.\n"
            "\n```toml\na = 1\n```\n"
            "\n```sh\ncargo run --features fast --bin spectra-x -- --job j.toml | cat\n```\n"
            "\n```rust file=src/types/a.rs\nstruct A;\n```\n"
        )
        self.assertIn("0 documentation problems", out)

    def test_a_component_without_a_page_is_missing_documentation(self):
        self.edit(DEFINITIONS, f'paths = ["src/config/**"]\ndocumentation = ["{ROOT}/all.mdx"]',
                  'paths = ["src/config/**"]')
        self.assertIn("config.load: missing documentation", self.problems())

    def test_broken_references(self):
        self.assertReported("[x](gone.mdx)", "broken link gone.mdx")
        self.assertReported("`src/gone.rs`", "`src/gone.rs`, which does not exist")
        self.assertReported("[x](https://github.com/flowdrivenml/spectra/blob/main/src/gone.rs)", "broken repository link")
        self.assertIn("source 'src/gone'", self.problems(page=PAGE.replace("status:", "source: src/gone\nstatus:")))
        self.assertIn("proposal 'nowhere'", self.problems(page=PAGE.replace("status:", "proposal: nowhere\nstatus:")))

    def test_invalid_examples(self):
        for body, text in (
            ("```toml\na =\n```", "does not parse"),
            ("```json\n{,}\n```", "does not parse"),
            ("```rust file=src/types/a.rs\nfn invented() {}\n```", "no longer matches"),
            ("```sh\ncargo run --bin spectra-y\n```", "no bin target 'spectra-y'"),
            ("```sh\ncargo test --features slow\n```", "no cargo feature 'slow'"),
            ("```sh\nspectra-x --invented\n```", "has no option --invented"),
            ("```sh\npython3 scripts/gone.py\n```", "scripts/gone.py does not exist"),
        ):
            self.assertReported(f"\n{body}\n", text)

    def test_status_and_release_claims_need_evidence(self):
        verified = PAGE.replace("implemented", "verified")
        self.assertIn("names no `evidence`", self.problems(page=verified))
        self.assertIn("0 documentation problems",
                      self.problems(page=verified.replace("status:", "evidence: tests/merge/order.rs\nstatus:")))
        self.assertIn("needs a status", self.problems(page=PAGE.replace("status: implemented\n", "")))
        self.write("docs/content/documentation/stable/x.mdx", PAGE)
        self.assertIn("no release is recorded", self.problems())

    def test_code_changed_without_its_page_is_drift(self):
        self.write("src/types/a.rs", "// changed\n")
        code, out = self.run_tool("check", "--base", "HEAD")
        self.assertEqual(code, 1)
        self.assertIn("core.types: 1 code files changed without documentation", out)
        self.write(f"{ROOT}/all.mdx", PAGE + "Changed too.\n")
        self.assertEqual(self.run_tool("check", "--base", "HEAD")[0], 0)

    def test_a_page_naming_the_source_also_answers_drift(self):
        other = PAGE.replace("status:", "source: src/types\nstatus:")
        self.write(f"{ROOT}/other.mdx", other)
        self.commit()
        self.write("src/types/a.rs", "// changed\n")
        self.write(f"{ROOT}/other.mdx", other + "Changed.\n")
        self.assertEqual(self.run_tool("check", "--base", "HEAD")[0], 0)

    def test_public_inventory_contains_nothing_private(self):
        self.ok("mark", "merging.ordering", "--note", "SECRET-NOTE")
        code, out = self.run_tool("inventory")
        self.assertEqual(code, 0, out)
        text = (self.root / "docs/data/inventory.json").read_text()
        for private in ("SECRET-NOTE", "reviewed", "snapshot", "notes", ".spectra"):
            self.assertNotIn(private, text)
        data = json.loads(text)
        self.assertEqual(data["metrics"]["registered"], 5)
        (self.root / ".spectra/reviews.json").write_text("{broken")
        self.assertEqual(self.run_tool("inventory")[0], 0)


if __name__ == "__main__":
    unittest.main()
