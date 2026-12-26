import unittest

from support import Fixture

from govlib.registry import Registry, unsafe_occurrences
from govlib.tree import matches

EXTRA = '\n[[components]]\nid = "{id}"\nname = "x"\ndescription = "x"\ncriticality = "{level}"\nimplementation = "planned"\n{more}\n'


class RegistryValidation(Fixture):
    def add(self, id="x.y", level="R1", more=""):
        self.write("governance/components/extra.toml", EXTRA.format(id=id, level=level, more=more))
        return self.gov("validate")

    def test_valid_registry(self):
        code, out = self.gov("validate")
        self.assertEqual(code, 0, out)

    def test_duplicate_identifier(self):
        code, out = self.add("core.types")
        self.assertEqual(code, 1)
        self.assertIn("duplicate component id", out)

    def test_missing_references(self):
        code, out = self.add(more='dependencies = ["no.such"]\nparent = "gone"\nspecifications = ["docs/none.md"]')
        self.assertEqual(code, 1)
        for text in ("unknown dependency", "unknown parent", "does not exist"):
            self.assertIn(text, out)

    def test_unknown_criticality_and_dimension(self):
        self.assertIn("is not one of", self.add(level="R9")[1])
        self.assertIn("unknown dimension", self.add(more='dimensions = ["vibes"]')[1])

    def test_dependency_cycle_is_reported_and_terminates(self):
        self.edit("governance/components/all.toml", 'dimensions = ["temporal"]', 'dimensions = ["temporal"]\ndependencies = ["core.sampler"]')
        code, out = self.gov("validate")
        self.assertEqual(code, 1)
        self.assertIn("dependency cycle", out)
        self.assertEqual(Registry.load(self.root).closure("core.types"), ["core.sampler"])

    def test_implemented_component_without_files(self):
        (self.root / "src/clock/a.rs").unlink()
        self.assertIn("no file matches", self.gov("validate")[1])

    def test_unclassified_critical_source_is_flagged(self):
        self.write("src/engine/new.rs", "fn main() {}\n")
        self.assertEqual(self.data()["unclassified"], [{"path": "src/engine/new.rs", "executable": True, "provisional_criticality": "R0"}])

    def test_unsafe_and_floors_escalate(self):
        self.write("src/clock/a.rs", "unsafe { go() }\n")
        clock = self.component("ui.clock")
        self.assertEqual((clock["declared_criticality"], clock["criticality"]), ("R2", "R0"))
        self.assertEqual(unsafe_occurrences('// unsafe\nlet s = "unsafe";'), 0)

    def test_globs(self):
        self.assertTrue(matches("a/b/c.rs", ["a/**"]))
        self.assertTrue(matches("a/c.rs", ["a/**/*.rs"]))
        self.assertFalse(matches("a/b/c.rs", ["a/*.rs"]))


if __name__ == "__main__":
    unittest.main()
