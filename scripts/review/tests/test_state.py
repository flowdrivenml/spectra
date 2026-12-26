import json
import unittest

from support import Repository

LIVE = ".spectra/reviews.json"


class PersonalState(Repository):
    def test_missing_file_means_unreviewed_and_reading_creates_nothing(self):
        self.assertEqual(self.state("merging.ordering"), "unreviewed")
        self.assertEqual(self.state("terminal.view"), "exempt")
        self.ok("status")
        self.ok("pending")
        self.assertFalse((self.root / ".spectra").exists())

    def test_mark_and_persist(self):
        self.ok("mark", "merging.ordering", "--note", "checked ties")
        self.assertEqual(self.state("merging.ordering"), "reviewed")
        record = self.record()["merging.ordering"]
        self.assertEqual(record["revision"], self.git("rev-parse", "HEAD").strip())
        self.assertFalse(record["uncommitted"])
        self.assertNotIn(str(self.root), (self.root / LIVE).read_text())
        self.assertIn("checked ties", self.ok("show", "merging.ordering"))
        self.assertEqual(self.git("status", "--porcelain"), "")

    def test_partial_note_exempt_and_unmark(self):
        self.ok("mark", "merging.ordering", "--partial", "--aspect", "temporal", "--note", "ordering only")
        self.assertEqual(self.state("merging.ordering"), "partial")
        self.ok("note", "merging.ordering", "duplicate timestamps?")
        self.ok("exempt", "merging.ordering")
        self.assertEqual(self.state("merging.ordering"), "exempt")
        self.ok("unmark", "merging.ordering")
        self.assertEqual(self.state("merging.ordering"), "unreviewed")
        self.assertEqual([n["text"] for n in self.record()["merging.ordering"]["notes"]],
                         ["ordering only", "duplicate timestamps?"])

    def test_queueing_an_exempt_by_default_component(self):
        self.ok("unmark", "terminal.view")
        self.assertIn("terminal.view", self.ok("pending"))

    def test_partial_files_accumulate_without_accepting_later_changes(self):
        self.write("src/merge/heads.rs", "fn head() {}\n")
        self.commit()
        self.ok("mark", "merging.ordering", "--partial", "--file", "src/merge/core.rs")
        self.write("src/merge/heads.rs", "fn head() { changed() }\n")
        self.assertEqual(self.state("merging.ordering"), "partial")
        self.write("src/merge/core.rs", "fn one() { changed() }\n")
        self.assertEqual(self.state("merging.ordering"), "changed")
        self.ok("mark", "merging.ordering", "--partial", "--file", "src/merge/heads.rs")
        self.assertEqual(self.state("merging.ordering"), "changed")
        self.ok("mark", "merging.ordering", "--partial", "--file", "src/merge/core.rs")
        self.assertEqual(self.state("merging.ordering"), "partial")

    def test_partial_after_full_review_keeps_unread_changes(self):
        self.write("src/merge/heads.rs", "fn head() {}\n")
        self.commit()
        self.ok("mark", "merging.ordering")
        self.write("src/merge/core.rs", "x\n")
        self.write("src/merge/heads.rs", "y\n")
        self.ok("mark", "merging.ordering", "--partial", "--file", "src/merge/heads.rs")
        self.assertEqual(self.state("merging.ordering"), "changed")

    def test_a_mistyped_name_or_file_records_nothing(self):
        self.assertEqual(self.review("mark", "ordering")[0], 1)
        self.assertEqual(self.review("mark", "merging.ordering", "--partial", "--file", "src/types/a.rs")[0], 1)
        self.assertFalse((self.root / LIVE).exists())

    def test_malformed_record_is_never_overwritten(self):
        for text in ("{not json", '{"schema": 99, "components": {}}', '{"schema": 1, "components": {"a": 1}}'):
            self.write(LIVE, text)
            for command in (["status"], ["mark", "merging.ordering"], ["note", "merging.ordering", "x"]):
                code, out = self.review(*command)
                self.assertEqual(code, 2, out)
                self.assertIn("Nothing was changed", out)
            self.assertEqual((self.root / LIVE).read_text(), text)

    def test_records_of_removed_components_are_kept(self):
        self.ok("mark", "config.load")
        self.edit("scripts/review/components/all.toml", 'id = "config.load"', 'id = "config.renamed"')
        self.assertIn("unknown components (kept): config.load", self.ok("status"))
        self.ok("mark", "merging.ordering")
        self.assertIn("config.load", self.record())

    def test_backup_export_and_import(self):
        self.ok("note", "merging.ordering", "first")
        self.ok("note", "merging.ordering", "second")
        self.assertIn("first", (self.root / (LIVE + ".bak")).read_text())
        backup = self.root / ".spectra/export.json"
        self.ok("export", str(backup))
        self.assertIn("merging.ordering", json.loads(self.ok("export"))["components"])
        self.ok("note", "merging.ordering", "third")
        self.assertIn("Kept your current entry", self.ok("import", str(backup)))
        self.assertIn("third", self.ok("show", "merging.ordering"))
        (self.root / LIVE).unlink()
        self.ok("import", str(backup))
        self.assertIn("second", self.ok("show", "merging.ordering"))


if __name__ == "__main__":
    unittest.main()
