"""Analysis with artificial measurements, and the whole path with real trials.

No test depends on one implementation being faster than another.
"""

import json
import sys

import polars as pl
import pytest

from spectra_bench import IncompatibleError, ResumeError, Runner, Store, Study, StudyError
from spectra_bench.runner import RunnerError
from spectra_bench import comparison, parameters
from spectra_bench.cli import main

MACHINE = {"cpu": "test"}
BUILD = dict.fromkeys(
    ("executable_sha256", "source_diff_sha256", "git_commit", "rustc", "profile",
     "opt_level", "target", "rustflags"),
    "x",
) | {"count_allocations": False, "dirty": False}
SUITE = {
    "id": "fake", "reference": "a", "implementations": ["a", "b", "broken"],
    "test_only": False, "workloads": [],
    "parameters": [
        {"name": "size", "kind": "workload"},
        {"name": "buffer", "kind": "implementation"},
        {"name": "threshold", "kind": "computation"},
    ],
}


class Fake(Runner):
    """Deterministic records instead of processes."""

    def __init__(self):
        super().__init__(["unused"])
        self.build = dict(BUILD)
        self.machine = dict(MACHINE)

    def suites(self, include_test_only=False):
        return {"fake": SUITE}

    def run(self, request, timeout):
        name, values = request["implementation"], request["parameters"]
        base = {"a": 100, "b": 50, "broken": 1}[name]
        record = {
            "trial_id": request["trial_id"], "suite": "fake", "implementation": name,
            "status": "incorrect" if name == "broken" else "verified", "reason": None,
            "build": dict(self.build), "environment": dict(self.machine),
            "parameters": {"size": 1, **values},
            "parameter_kinds": {"size": "workload", "buffer": "implementation"},
            "verification": {"policy": "exact"},
            "workload": {"input_sha256": f"input-{values.get('size', 1)}"},
            "work": {"events": 10, "operations": 10, "bytes": 80},
            "measurement": None if name == "broken" else {
                "samples_ns": [base, base + 1, base + 2],
                **{k: {"unavailable": "fake"} for k in
                   ("cpu_ns", "peak_rss_bytes", "allocations", "allocated_bytes")},
            },
        }
        return record, ""


def fake_study(tmp_path, **options):
    study = Study("t", store=tmp_path, runner=Fake())
    study.suite("fake").repetitions(options.get("repetitions", 6))
    return study


def test_parameter_spaces():
    assert parameters.values("n", {"low": 1, "high": 7, "step": 3}) == [1, 4, 7]
    assert parameters.values("n", {"low": 1, "high": 16, "count": 5, "log": True}) == [1, 2, 4, 8, 16]
    assert parameters.values("x", {"low": 0.0, "high": 1.0, "step": 0.5}) == [0.0, 0.5, 1.0]
    space = {"mode": ["a", "b"], "extra": {"values": [1, 2], "when": {"mode": "b"}}}
    assert parameters.grid(space) == [{"mode": "a"}, {"mode": "b", "extra": 1},
                                      {"mode": "b", "extra": 2}]
    assert parameters.grid(space, [{"extra": 2}])[-1] == {"mode": "b", "extra": 1}
    big = {"n": {"low": 0, "high": 99}}
    assert parameters.sample(big, 5, seed=1) == parameters.sample(big, 5, seed=1)
    assert parameters.sample(big, 5, seed=1) != parameters.sample(big, 5, seed=2)
    with pytest.raises(parameters.ParameterError):
        parameters.values("x", {"low": 0.0, "high": 1.0})


def test_statistics_and_verdicts():
    described = comparison.describe([1.0, 2.0, 3.0, 4.0])
    assert (described["median"], described["iqr"], described["min"]) == (2.5, 1.5, 1.0)
    base = {i: 100.0 + i % 3 for i in range(8)}
    faster = {i: value / 2 for i, value in base.items()}
    assert comparison.judge(base, faster, "minimize", 0.03)["verdict"] == "improvement"
    assert comparison.judge(faster, base, "minimize", 0.03)["verdict"] == "regression"
    slightly = {i: value * 0.99 for i, value in base.items()}
    assert comparison.judge(base, slightly, "minimize", 0.03)["verdict"] == "below threshold"
    noisy = {i: 100.0 + (30 if i % 2 else -30) for i in range(8)}
    assert comparison.judge(base, noisy, "minimize", 0.03)["verdict"] == "inconclusive"
    assert comparison.judge({0: 2.0}, {0: 1.0}, "minimize", 0.0)["verdict"] == "inconclusive"
    assert comparison.metrics({"status": "failed", "measurement": None}) == {}


def test_failed_candidates_are_visible_and_never_ranked(tmp_path):
    results = fake_study(tmp_path).run()
    [group] = results.summary()["groups"]
    broken = group["implementations"]["broken"]
    assert not broken["correct"] and broken["statistics"] is None and "comparison" not in broken
    assert group["implementations"]["b"]["comparison"]["verdict"] == "improvement"
    frame = results.to_polars()
    assert frame.filter(pl.col("implementation") == "broken")["ns_per_event"].null_count() == 6
    assert "FAIL: incorrect" in results.compare()


def test_exports_baselines_and_incompatibility(tmp_path):
    results = fake_study(tmp_path).parameter("size", [1, 2]).run()
    for name in ("r.json", "r.md", "r.csv", "r.parquet"):
        assert results.export(tmp_path / name).stat().st_size > 0
    assert pl.read_parquet(tmp_path / "r.parquet").height == 36
    assert results.report().is_file()
    results.save_baseline("first")
    with pytest.raises(FileExistsError):
        results.save_baseline("first")
    again = fake_study(tmp_path).parameter("size", [1, 2]).run()
    assert {f["verdict"] for f in again.against_baseline("first")} == {"inconclusive"}
    study = fake_study(tmp_path).parameter("size", [1, 2])
    study.runner.machine = {"cpu": "another"}
    with pytest.raises(IncompatibleError, match="machine"):
        study.run().against_baseline("first")


def test_interrupted_studies_resume_without_rewriting(tmp_path):
    study = fake_study(tmp_path, repetitions=2)
    partial = study.run(limit=2)
    first = {r["trial_id"]: r for r in partial.records()}
    assert len(first) == 2
    complete = study.resume(partial.study_id)
    assert len(complete.records()) == 6
    store = Store(tmp_path)
    assert sum(count for *_, count in store.status()) == 6
    store.reindex()
    assert sum(count for *_, count in store.status()) == 6
    study.runner.build["executable_sha256"] = "changed"
    interrupted = fake_study(tmp_path, repetitions=2).run(limit=1)
    with pytest.raises(ResumeError, match="build changed"):
        study.resume(interrupted.study_id)


def test_definitions_are_validated_and_toml_matches_the_api(tmp_path):
    file = tmp_path / "s.toml"
    file.write_text(
        '[study]\nname="t"\nsuite="fake"\nrepetitions=3\n[candidates]\nimplementations=["a","b"]\n'
        '[parameters]\nsize=[1,2]\n[comparison]\nbaseline="b"\n'
    )
    loaded = Study.from_toml(file, store=tmp_path, runner=Fake())
    built = fake_study(tmp_path, repetitions=3).implementations(["a", "b"])
    built.parameter("size", [1, 2]).compare_to("b")
    assert loaded.definition() == built.definition()
    for change in (
        lambda s: s.suite("nope"),
        lambda s: s.implementations(["nope"]),
        lambda s: s.parameter("nope", 1),
        lambda s: s.parameter("threshold", [1, 2]),
        lambda s: s.compare_to("nope"),
        lambda s: s.search("annealing"),
    ):
        study = fake_study(tmp_path)
        change(study)
        with pytest.raises(StudyError):
            study.definition()
    file.write_text("[surprise]\n")
    with pytest.raises(StudyError):
        Study.from_toml(file)


@pytest.mark.parametrize(
    "script, status, reason",
    [
        ("print('not json')", "failed", "not a trial record"),
        ("import sys; sys.exit(7)", "failed", "exited with 7"),
        ("import time; time.sleep(30)", "timed_out", "exceeded"),
        ("print('{\"status\": \"incorrect\"}')", "failed", "contradicts"),
    ],
)
def test_subprocess_failures_become_records(script, status, reason):
    record, _ = Runner([sys.executable, "-c", script]).run({"suite": "s"}, timeout=1)
    assert record["status"] == status and reason in record["reason"]
    assert record["measurement"] is None


def test_optimizer_never_selects_a_wrong_candidate(tmp_path):
    pytest.importorskip("optuna")
    results = fake_study(tmp_path, repetitions=1).optimize(trials=12)
    assert results.best["params"]["implementation"] != "broken"


def test_real_runner_end_to_end(tmp_path, capsys):
    study = (
        Study("e2e", store=tmp_path)
        .suite("framework.selftest")
        .implementations(["copy", "drops_last", "panics"])
        .repetitions(2)
        .measurement(warmup=0, iterations=2)
    )
    results = study.run()
    status = dict(zip(*results.to_polars().select("implementation", "status").to_dict().values()))
    assert status == {"copy": "verified", "drops_last": "incorrect", "panics": "failed"}
    merge = (
        Study("e2e-merge", store=tmp_path)
        .suite("merge.head_selection")
        .parameter("streams", [2, 4])
        .parameter("events_per_stream", 50)
        .repetitions(2)
        .measurement(iterations=2)
        .run()
    )
    assert merge.to_polars()["status"].unique().to_list() == ["verified"]
    assert "linear_scan" in merge.report().read_text()
    assert main(["--results", str(tmp_path), "reproduce", merge.records()[0]["trial_id"]]) == 0
    assert json.loads(capsys.readouterr().out)["status"] == "verified"


def test_equal_configurations_in_two_studies_have_distinct_trials(tmp_path):
    first = fake_study(tmp_path, repetitions=2).run()
    second = fake_study(tmp_path, repetitions=2).seed(7).run()
    third = fake_study(tmp_path, repetitions=2).run()
    ids = [r["trial_id"] for s in (first, second, third) for r in s.records()]
    assert len(set(ids)) == len(ids)
    store = Store(tmp_path)
    assert all(store.find_trial(r["trial_id"]) == third.study_id for r in third.records())


@pytest.mark.parametrize(
    "change, field",
    [
        ({"contract": "fake.v2"}, "contract"),
        ({"workload": {"input_sha256": "input-1", "generator_version": 2}}, "workload"),
        ({"measurement_settings": {"iterations": 99}}, "measurement"),
    ],
)
def test_comparisons_reject_and_explain_other_identities(tmp_path, change, field):
    record = fake_study(tmp_path, repetitions=1).run().records()[0]
    with pytest.raises(IncompatibleError, match=field):
        comparison.check_comparable(
            comparison.identity(record), comparison.identity({**record, **change})
        )
    assert comparison.identity(record) == comparison.identity(
        {**record, "build": {**record["build"], "git_commit": "later"}}
    )


def test_a_tuned_baseline_is_still_compared(tmp_path):
    study = fake_study(tmp_path).implementations(["a", "b"]).parameter("buffer", [0, 64])
    results = study.compare_to("a").run()
    (group,) = results.summary()["groups"]
    assert group["baseline"] == "a[buffer=0]"
    compared = {n for n, e in group["implementations"].items() if "comparison" in e}
    assert compared == {"a[buffer=64]", "b[buffer=0]", "b[buffer=64]"}


def test_an_explicit_runner_must_be_executable(tmp_path, monkeypatch):
    monkeypatch.setenv("SPECTRA_BENCH", str(tmp_path / "missing"))
    with pytest.raises(RunnerError, match="not an executable"):
        Runner()


def test_resume_refuses_a_changed_contract(tmp_path):
    study = fake_study(tmp_path, repetitions=2)
    partial = study.run(limit=1)
    run = study.runner.run
    study.runner.run = lambda request, timeout: (
        {**run(request, timeout)[0], "contract": "fake.v2"},
        "",
    )
    with pytest.raises(ResumeError, match="contract"):
        study.resume(partial.study_id)
