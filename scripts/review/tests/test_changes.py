import os
import unittest

from support import Repository

CID = "merging.ordering"


class ChangeDetection(Repository):
    def setUp(self):
        super().setUp()
        self.ok("mark", CID)
        self.ok("mark", "config.load")

    def assertChanged(self, *fragments):
        self.assertEqual(self.state(CID), "changed")
        out = self.ok("diff", CID)
        for fragment in fragments:
            self.assertIn(fragment, out)

    def test_modified_implementation_and_its_diff(self):
        self.edit("src/merge/core.rs", "fn two() {}", "fn two() { tie_break() }")
        self.assertChanged("-fn two() {}", "+fn two() { tie_break() }", "a/src/merge/core.rs")
        self.assertEqual(self.state("config.load"), "reviewed")
        self.commit()
        out = self.ok("changed")
        self.assertIn("1 changed (+1 -1): 1 source", out)
        self.assertIn("previous review", out)

    def test_unrelated_changes_and_commits_keep_the_review(self):
        self.write("docs/other.md", "new colours\n")
        self.write("src/view/draw.rs", "fn draw() { red() }\n")
        self.write("src/unrelated.rs", "fn u() {}\n")
        self.commit()
        self.assertEqual(self.state(CID), "reviewed")
        self.assertEqual(self.state("config.load"), "reviewed")

    def test_added_removed_and_renamed_files(self):
        self.write("src/merge/new.rs", "fn new() {}\n")
        self.assertChanged("+fn new() {}")
        os.unlink(self.root / "src/merge/new.rs")
        os.rename(self.root / "src/merge/core.rs", self.root / "src/merge/ordering.rs")
        self.assertChanged("rename from", "rename to b/src/merge/ordering.rs")
        os.unlink(self.root / "src/merge/ordering.rs")
        self.assertEqual(self.state(CID), "changed")

    def test_dependency_specification_tests_and_crates(self):
        for path, old, new, shown in (
            ("src/types/a.rs", "struct A;", "struct B;", "src/types/a.rs  "),
            ("docs/spec.md", "by time", "by sequence", "+order by sequence"),
            ("tests/merge/order.rs", "fn t", "fn u", "+#[test] fn u() {}"),
        ):
            original = (self.root / path).read_text()
            self.edit(path, old, new)
            self.assertEqual(self.state(CID), "changed", path)
            self.assertIn(shown.strip(), self.ok("diff", CID))
            self.write(path, original)
            self.assertEqual(self.state(CID), "reviewed", path)
        self.edit("Cargo.lock", "1.0.0", "1.0.1")
        self.assertChanged("crate num")

    def test_dependency_is_named(self):
        self.edit("src/types/a.rs", "struct A;", "struct B;")
        self.assertIn("src/types/a.rs [core.types]", self.ok("show", CID))

    def test_reverting_restores_the_review(self):
        self.edit("src/merge/core.rs", "one", "uno")
        self.commit()
        self.git("revert", "--no-edit", "HEAD")
        self.assertEqual(self.state(CID), "reviewed")

    def test_uncommitted_review_is_marked_and_still_comparable(self):
        self.edit("src/merge/core.rs", "one", "uno")
        out = self.ok("mark", CID)
        self.assertIn("uncommitted", out)
        self.assertTrue(self.record()[CID]["uncommitted"])
        self.assertEqual(self.state(CID), "reviewed")
        self.edit("src/merge/core.rs", "uno", "eins")
        self.assertChanged("-fn uno() {}", "+fn eins() {}")

    def test_unavailable_history_is_reported_not_hidden(self):
        self.edit(".spectra/reviews.json", self.record()[CID]["revision"], "0" * 40)
        record = self.record()[CID]["snapshot"]["source"]["src/merge/core.rs"]
        self.edit(".spectra/reviews.json", record, "1" * 40)
        self.assertEqual(self.state(CID), "changed")
        out = self.ok("diff", CID)
        self.assertIn("cannot be reconstructed", out)
        self.assertIn("src/merge/core.rs", out)
        self.assertIn("not in this repository", self.ok("show", CID))
        self.assertIn("previous contents unavailable", self.ok("changed"))

    def test_open_lists_the_right_files(self):
        self.assertIn("src/merge/core.rs", self.ok("open", CID, "--list"))
        self.assertIn("tests/merge/order.rs", self.ok("open", CID, "--tests", "--list"))
        self.assertIn("docs/spec.md", self.ok("open", CID, "--spec", "--list"))
        self.edit("src/merge/core.rs", "one", "uno")
        self.assertEqual(self.ok("open", CID, "--changed", "--list").strip(), "src/merge/core.rs")
        os.environ["REVIEW_EDITOR"] = "cat"
        self.assertIn("fn one() {}", self.ok("open", CID, "--previous"))


class Reporting(Repository):
    def figure(self, name):
        line = next(l for l in self.ok("status").splitlines() if l.startswith(name))
        return line[len(name):].strip()

    def test_completion_excludes_planned_and_exempt(self):
        self.assertEqual(self.figure("Review completion"), "0.0% (0 of 3 applicable)")
        self.ok("mark", "config.load")
        self.assertEqual(self.figure("Review completion"), "33.3% (1 of 3 applicable)")
        self.ok("exempt", CID)
        self.assertEqual(self.figure("Review completion"), "50.0% (1 of 2 applicable)")
        self.assertEqual(self.figure("Planned"), "1")
        self.assertEqual(self.figure("R0 awaiting review"), "1")

    def test_filters(self):
        critical = self.ok("pending", "--critical")
        self.assertIn(CID, critical)
        self.assertNotIn("config.load", critical)
        self.ok("mark", CID, "config.load")
        self.edit("src/merge/core.rs", "one", "uno")
        self.assertIn(CID, self.ok("changed"))
        self.assertNotIn("config.load", self.ok("changed"))
        self.assertIn("config.load", self.ok("reviewed"))
        listed = self.ok("list", "--category", "merging")
        self.assertIn(CID, listed)
        self.assertIn("1 components.", listed)


if __name__ == "__main__":
    unittest.main()
