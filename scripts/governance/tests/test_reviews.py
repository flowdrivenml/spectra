import unittest

from support import Fixture


class HumanReview(Fixture):
    def test_nothing_is_reviewed_to_begin_with(self):
        item = self.component("core.sampler")
        self.assertEqual(item["overall"], "unreviewed")
        self.assertEqual(self.component("ui.clock")["overall"], "exempt")

    def test_partial_then_complete(self):
        self.review("core.types", "ada", "implementation")
        item = self.component("core.types")
        self.assertEqual((item["overall"], item["reviews"]["ada"]["state"]), ("partial", "partial"))
        self.assertIn("temporal", item["outstanding_dimensions"])
        self.review("core.types", "ada", "testing,temporal")
        item = self.component("core.types")
        self.assertEqual(item["reviews"]["ada"]["state"], "approved")
        self.assertEqual(item["overall"], "partial", "R0 needs both")
        self.review("core.types", "bob")
        item = self.component("core.types")
        self.assertEqual((item["overall"], item["freshness"]), ("approved", "current"))
        self.assertEqual(self.data()["metrics"]["reviewed_by_all"], 1)

    def test_r1_needs_one(self):
        self.review("tools.config", "bob", "implementation,testing")
        self.assertEqual(self.component("tools.config")["overall"], "approved")

    def test_unsigned_draft_grants_nothing(self):
        self.review("core.types", "ada", signed=False)
        item = self.component("core.types")
        self.assertEqual(item["overall"], "unreviewed")
        self.assertFalse(item["history"][0]["authenticated"])

    def test_real_verifier_rejects_the_fixture_signature(self):
        self.review("core.types", "ada")
        self.assertEqual(self.component("core.types", verifier=None)["overall"], "unreviewed")

    def test_unknown_or_automated_reviewer_is_invalid(self):
        path = self.review("core.types", "ada")
        path.write_text(path.read_text().replace('reviewer = "ada"', 'reviewer = "claude"'))
        code, out = self.gov("validate")
        self.assertEqual(code, 1)
        self.assertIn("unknown reviewer", out)
        self.assertEqual(self.component("core.types")["overall"], "unreviewed")

    def test_ai_review_is_listed_but_never_counts(self):
        self.write("governance/reviews/ai/one.toml", 'component = "core.types"\nreviewer = "ada"\noutcome = "approved"\n')
        item = self.component("core.types")
        self.assertEqual(item["ai_review"]["state"], "recorded")
        self.assertEqual(item["overall"], "unreviewed")

    def test_invalid_record(self):
        self.write("governance/reviews/core.types/bad.toml", 'component = "core.types"\n')
        self.assertEqual(self.gov("validate")[0], 1)

    def test_forged_fingerprint_does_not_count(self):
        path = self.review("core.types", "ada")
        self.write("src/types/a.rs", "// changed\n")
        self.commit()
        current = self.component("core.types")
        text = path.read_text()
        import re
        path.write_text(re.sub(r'source = "\w+"', 'source = "0"', text))
        self.assertEqual(current["reviews"]["ada"]["state"], "stale")
        self.assertIn("do not match", self.component("core.types")["history"][0]["problem"])

    def test_changes_requested_and_withdrawal(self):
        self.approve_all("core.types")
        self.review("core.types", "bob", "temporal", "changes_requested")
        self.assertEqual(self.component("core.types")["overall"], "changes_requested")
        self.review("core.types", "bob", "temporal", "withdrawn")
        item = self.component("core.types")
        self.assertEqual(item["overall"], "partial")
        self.assertEqual(len(item["history"]), 4, "history is preserved")

    def test_prepare_refuses_uncommitted_changes(self):
        self.write("src/types/a.rs", "// dirty\n")
        code, out = self.gov("prepare-review", "core.types", "--reviewer", "ada", "--dimensions", "testing")
        self.assertEqual(code, 2)
        self.assertIn("uncommitted", out)


class Freshness(Fixture):
    ALL = "implementation,testing,temporal"

    def setUp(self):
        super().setUp()
        self.approve_all("core.sampler")

    def states(self):
        item = self.component("core.sampler")
        return item["overall"], item["reviews"]["ada"]["dimensions"]

    def test_unrelated_change_keeps_the_review(self):
        self.write("src/clock/a.rs", "// new colours\n")
        self.commit()
        self.assertEqual(self.states()[0], "approved")

    def test_source_change(self):
        self.write("src/sampler/a.rs", "// synchronisation changed\n")
        overall, dims = self.states()
        self.assertEqual((overall, set(dims.values())), ("stale", {"stale"}))
        item = self.component("core.sampler")
        self.assertEqual(item["history"][0]["outcome"], "approved", "historical review preserved")
        self.assertTrue(item["history"][0]["authenticated"])

    def test_dependency_change(self):
        self.write("src/types/a.rs", "// timestamp semantics\n")
        self.assertEqual(self.states()[1]["temporal"], "stale")

    def test_test_change_is_selective(self):
        self.write("tests/sampler/t.rs", "// more\n")
        dims = self.states()[1]
        self.assertEqual((dims["testing"], dims["implementation"]), ("stale", "approved"))

    def test_specification_change(self):
        self.write("docs/sampler.md", "new definition\n")
        self.assertEqual(self.states()[1]["implementation"], "stale")

    def test_added_removed_and_renamed_files(self):
        self.write("src/sampler/b.rs", "// b\n")
        self.assertEqual(self.states()[0], "stale")
        (self.root / "src/sampler/b.rs").unlink()
        self.assertEqual(self.states()[0], "approved")
        (self.root / "src/sampler/a.rs").rename(self.root / "src/sampler/c.rs")
        self.assertEqual(self.states()[0], "stale")
        (self.root / "src/sampler/c.rs").unlink()
        self.write("src/sampler/z.rs", "// src/sampler/a.rs\n")
        self.assertEqual(self.states()[0], "stale")

    def test_narrowed_dependency_impact(self):
        self.edit("governance/components/all.toml", 'dependencies = ["core.types"]', 'dependencies = ["core.types"]\ndependency_impact = { "core.types" = ["temporal"] }')
        self.commit()
        self.approve_all("core.sampler")
        self.write("src/types/a.rs", "// x\n")
        dims = self.states()[1]
        self.assertEqual((dims["temporal"], dims["implementation"]), ("stale", "approved"))


if __name__ == "__main__":
    unittest.main()
