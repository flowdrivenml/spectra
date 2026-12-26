"""Documentation checks, on the same throwaway repository."""
import unittest

from support import Fixture

ROOT = "docs/content/documentation/next"
PAGE = "---\ndescription: d\nstatus: implemented\n---\n\n# Page\n"


class Documentation(Fixture):
    def setUp(self):
        super().setUp()
        self.write("Cargo.toml", '[package]\nname = "x"\n[features]\nfast = []\n')
        self.write("src/bin/spectra-x.rs", 'match a { "--job" => (), }\n')
        self.write(f"{ROOT}/index.mdx", "---\ndescription: d\n---\n\n# Next\n")
        self.write(f"{ROOT}/all.mdx", PAGE)
        self.edit("governance/components/all.toml", 'paths = ["src/types/**"]',
                  f'paths = ["src/types/**"]\ndocumentation = ["{ROOT}/all.mdx"]')
        for cid in ("sampler", "clock", "config"):
            self.edit("governance/components/all.toml", f'paths = ["src/{cid}/**"]',
                      f'paths = ["src/{cid}/**"]\ndocumentation = ["{ROOT}/all.mdx"]')
        self.commit()

    def problems(self, body="", page=PAGE):
        self.write(f"{ROOT}/all.mdx", page + body)
        code, out = self.gov("docs")
        self.assertEqual(code, int("documentation: " in out), out)
        return out

    def assertReported(self, body, text):
        self.assertIn(text, self.problems(body))

    def test_a_complete_repository_passes(self):
        out = self.problems(
            "\nSee `src/types/a.rs` and [it](index.mdx). An example link `[a](gone.mdx)`.\n"
            "\n```toml\na = 1\n```\n"
            "\n```sh\ncargo run --features fast --bin spectra-x -- --job j.toml | cat\n```\n"
            "\n```rust file=src/types/a.rs\n// src/types/a.rs\n```\n"
        )
        self.assertIn("0 documentation problems", out)

    def test_a_component_without_a_page_is_missing_documentation(self):
        self.edit("governance/components/all.toml", f'documentation = ["{ROOT}/all.mdx"]', "documentation = []")
        self.assertIn("core.types: missing documentation", self.problems())
        self.assertEqual(self.gov("validate")[0], 1)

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
        self.assertIn("no authenticated review", self.problems(page=PAGE.replace("implemented", "verified")))
        self.assertIn("needs a status", self.problems(page=PAGE.replace("status: implemented\n", "")))
        self.write("docs/content/documentation/stable/x.mdx", PAGE)
        self.assertIn("no release is recorded", self.problems())

    def test_code_changed_without_its_page_is_drift(self):
        self.write("src/types/a.rs", "// changed\n")
        code, out = self.gov("docs", "--base", "HEAD")
        self.assertEqual(code, 1)
        self.assertIn("core.types: 1 code files changed without documentation", out)
        self.assertTrue(any("core.types" in m for m in self.diff()[1]["messages"]["documentation"]))
        self.write(f"{ROOT}/all.mdx", PAGE + "Changed too.\n")
        self.assertEqual(self.gov("docs", "--base", "HEAD")[0], 0)

    def test_a_page_naming_the_source_also_answers_drift(self):
        self.write(f"{ROOT}/other.mdx", PAGE.replace("status:", "source: src/types\nstatus:"))
        self.commit()
        self.write("src/types/a.rs", "// changed\n")
        self.write(f"{ROOT}/other.mdx", PAGE.replace("status:", "source: src/types\nstatus:") + "Changed.\n")
        self.assertEqual(self.gov("docs", "--base", "HEAD")[0], 0)


if __name__ == "__main__":
    unittest.main()
