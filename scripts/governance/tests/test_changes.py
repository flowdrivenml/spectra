import json
import unittest

from support import REPOSITORY, Fixture, fake_verifier

from govlib import changes, project, snapshot
from govlib.registry import Registry, load_schema
from govlib.schema import check


class Diff(Fixture):
    def test_affected_and_downstream(self):
        self.write("src/types/a.rs", "// x\n")
        code, report = self.diff()
        self.assertEqual(code, 0)
        self.assertEqual([a["id"] for a in report["affected"]], ["core.types"])
        self.assertEqual(report["downstream"], ["core.sampler"])
        self.assertEqual(report["highest_criticality"], "R0")

    def test_criticality_downgrade_is_a_violation_and_is_not_applied(self):
        self.edit("governance/components/all.toml", 'criticality = "R0"\nimplementation = "implemented"\npaths = ["src/types/**"]',
                  'criticality = "R2"\nimplementation = "implemented"\npaths = ["src/types/**"]')
        self.write("src/types/a.rs", "// x\n")
        code, report = self.diff()
        self.assertEqual(code, 0, "advisory")
        self.assertEqual(report["affected"][0]["criticality"], "R0")
        self.assertIn("lowered", " ".join(report["messages"]["blocking_violation"]))
        self.assertEqual(self.gov("diff", "--base", "HEAD", "--enforce")[0], 1)

    def test_removed_component_and_weakened_policy(self):
        self.write("governance/components/all.toml", "")
        self.edit("governance/policy.toml", 'requirement = "all"', 'requirement = "none"')
        violations = " ".join(self.diff()[1]["messages"]["blocking_violation"])
        self.assertIn("component removed", violations)
        self.assertIn("R0 requirement lowered", violations)

    def test_base_keys_are_trusted(self):
        self.edit("governance/maintainers.toml", 'keys = [{ public', 'keys = [] # [{ public')
        self.commit()
        self.git("branch", "trusted")
        self.edit("governance/maintainers.toml", 'keys = [] # [{ public', 'keys = [{ public')
        self.review("core.types", "ada")
        report = changes.analyse(self.root, "trusted", fake_verifier)
        self.assertNotIn("approved", [a["state"] for a in report["affected"]])

    def test_new_unsafe_and_unclassified(self):
        self.write("src/clock/a.rs", "unsafe { x() }\n")
        self.write("src/other/a.rs", "fn f() {}\n")
        report = self.diff()[1]
        self.assertEqual(report["highest_criticality"], "R0")
        self.assertEqual(report["unclassified"], ["src/other/a.rs"])

    def test_records_are_append_only(self):
        path = self.review("core.types", "ada")
        path.unlink()
        self.assertIn("append-only", " ".join(self.diff()[1]["messages"]["blocking_violation"]))

    def test_change_after_approval_is_reported_stale(self):
        self.approve_all("core.types")
        self.write("src/types/a.rs", "// later\n")
        self.assertIn("core.types: review becomes stale", self.diff()[1]["messages"]["outstanding_review"])


class MergeApproval(Fixture):
    def decide(self, reviews, author="ada-fixture"):
        return changes.merge_approval(Registry.load(self.root).maintainers, author, "head", reviews)

    def review_of(self, login, state="APPROVED", commit="head", at="1"):
        return {"user": {"login": login}, "state": state, "commit_id": commit, "submitted_at": at}

    def test_matrix(self):
        self.assertTrue(self.decide([self.review_of("bob-fixture")])["eligible"])
        self.assertFalse(self.decide([self.review_of("ada-fixture")])["eligible"], "no self approval")
        self.assertFalse(self.decide([self.review_of("bob-fixture")], author="outsider")["eligible"])
        self.assertTrue(self.decide([self.review_of("bob-fixture"), self.review_of("ada-fixture")], author="outsider")["eligible"])

    def test_missing_dismissed_and_outdated_evidence(self):
        self.assertFalse(self.decide(None)["eligible"])
        self.assertFalse(self.decide([])["eligible"])
        self.assertFalse(self.decide([self.review_of("bob-fixture", "DISMISSED")])["eligible"])
        self.assertFalse(self.decide([self.review_of("bob-fixture", commit="older")])["eligible"], "pushed after approval")
        later = [self.review_of("bob-fixture"), self.review_of("bob-fixture", "CHANGES_REQUESTED", at="2")]
        self.assertFalse(self.decide(later)["eligible"])

    def test_merge_approval_is_not_technical_review(self):
        self.decide([self.review_of("bob-fixture")])
        self.assertEqual(self.component("core.types")["overall"], "unreviewed")


class Dashboard(Fixture):
    def test_snapshot_is_deterministic_valid_and_checked(self):
        first = snapshot.render(self.data())
        self.assertEqual(first, snapshot.render(self.data()))
        self.assertEqual(check(json.loads(first), load_schema("snapshot")), [])
        self.assertEqual(self.gov("snapshot")[0], 0)
        self.commit()
        self.assertEqual(self.gov("snapshot", "--check")[0], 0, "a new commit alone changes nothing")
        self.write("src/types/a.rs", "// x\n")
        self.assertEqual(self.gov("snapshot", "--check")[0], 1)

    def test_aggregation(self):
        metrics = self.data()["metrics"]
        self.assertEqual(metrics["registered"], 4)
        self.assertEqual(metrics["by_criticality"], {"R0": 2, "R1": 1, "R2": 1, "R3": 0})
        self.assertEqual((metrics["critical_awaiting_review"], metrics["awaiting_review"], metrics["exempt"]), (2, 3, 1))
        self.assertIsNone(metrics["automated_results_recorded"])

    def test_commands(self):
        for args in (["status"], ["status", "--critical"], ["status", "--reviewer", "ada"], ["status", "--component", "core"],
                     ["status", "--component", "ui.clock"], ["inventory"], ["report"], ["history", "core.types"], ["project", "setup"]):
            if args[0] == "project":
                self.write("governance/project.toml", (REPOSITORY / "governance/project.toml").read_text())
            code, out = self.gov(*args)
            self.assertEqual(code, 0, f"{args}: {out}")

    def test_project_plan_is_idempotent(self):
        config = {"fields": [{"name": "Stage"}], "views": [{"name": "Stale reviews"}]}
        self.assertEqual(project.plan(config, ["stage"], ["Stale reviews"]), ([], []))


if __name__ == "__main__":
    unittest.main()
