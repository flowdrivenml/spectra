import unittest

from support import Repository

PATH = "scripts/review/components/all.toml"


class InventoryChecks(Repository):
    def problems(self):
        code, out = self.review("inventory")
        self.assertEqual(code, 1, out)
        return out

    def test_valid_definitions(self):
        out = self.ok("inventory")
        self.assertIn("5 components", out)
        self.assertIn("0 errors", out)

    def test_duplicate_id(self):
        self.edit(PATH, 'id = "config.load"', 'id = "core.types"')
        self.assertIn("duplicate component id", self.problems())

    def test_missing_source_and_specification(self):
        (self.root / "src/config/load.rs").unlink()
        (self.root / "docs/spec.md").unlink()
        out = self.problems()
        self.assertIn("config.load: marked implemented but no file matches", out)
        self.assertIn("referenced file 'docs/spec.md' does not exist", out)

    def test_invalid_and_cyclic_dependencies(self):
        self.edit(PATH, 'external = ["num"]', 'dependencies = ["merging.ordering", "nowhere"]')
        out = self.problems()
        self.assertIn("unknown dependency 'nowhere'", out)
        self.assertIn("dependency cycle", out)
        self.ok("status")  # a cycle must not stop the tracker

    def test_unknown_key_and_value(self):
        self.edit(PATH, 'criticality = "R1"', 'criticality = "R9"\nowner = "x"')
        out = self.problems()
        self.assertIn("criticality must be one of", out)
        self.assertIn("unknown key 'owner'", out)

    def test_unclassified_files_are_listed_without_blocking(self):
        self.write("src/new/thing.rs", "fn x() {}\n")
        self.write("outside-roots.bin", "")
        out = self.ok("inventory")
        self.assertIn("  src/new/thing.rs", out)
        self.assertNotIn("outside-roots.bin", out)

    def test_planned_components(self):
        self.assertEqual(self.state("execution.graph"), "planned")
        self.assertNotIn("execution.graph", self.ok("pending"))
        code, out = self.review("mark", "execution.graph")
        self.assertEqual(code, 1)
        self.assertIn("nothing to review", out)

    def test_unsafe_code_raises_priority(self):
        self.write("src/view/draw.rs", "fn draw() { unsafe {} }\n")
        self.assertIn("R0 (declared R2", self.ok("show", "terminal.view"))


if __name__ == "__main__":
    unittest.main()
