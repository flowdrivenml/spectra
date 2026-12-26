"""Define, run, resume and summarize an experiment."""

from __future__ import annotations

import hashlib
import json
import random
import secrets
import tomllib
from datetime import datetime, timezone
from pathlib import Path

import polars as pl

from . import comparison, parameters, reporting
from .runner import SCHEMA_VERSION, Runner
from .storage import ResumeError, Store, write_json

DEFAULTS = {
    "name": "study",
    "suite": None,
    "workload": None,
    "manifest": None,
    "implementations": None,
    "parameters": {},
    "exclude": [],
    "repetitions": 7,
    "seed": 42,
    "warmup": 2,
    "iterations": 10,
    "timeout_seconds": 120,
    "baseline": None,
    "metric": "ns_per_event",
    "direction": None,
    "min_improvement": 0.03,
    "strategy": "grid",
    "trials": 20,
}
# TOML section -> key in the file -> definition key.
SECTIONS = {
    "study": {
        "name": "name",
        "suite": "suite",
        "workload": "workload",
        "manifest": "manifest",
        "repetitions": "repetitions",
        "seed": "seed",
    },
    "candidates": {"implementations": "implementations"},
    "measurement": {
        "warmup": "warmup",
        "iterations": "iterations",
        "timeout_seconds": "timeout_seconds",
    },
    "comparison": {
        "baseline": "baseline",
        "metric": "metric",
        "direction": "direction",
        "min_improvement": "min_improvement",
    },
    "search": {"strategy": "strategy", "trials": "trials", "exclude": "exclude"},
}


class StudyError(ValueError):
    pass


def digest(value: object) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()[:16]


class Study:
    """An experiment. Setters return the study so calls can be chained."""

    def __init__(self, name: str = "study", *, store=None, runner: Runner | None = None):
        self._definition = {**DEFAULTS, "name": name, "parameters": {}, "exclude": []}
        self.store = store if isinstance(store, Store) else Store(store)
        self.runner = runner or Runner()

    @classmethod
    def from_toml(cls, path, **options) -> "Study":
        path = Path(path)
        document = tomllib.loads(path.read_text())
        study = cls(**options)
        for section, content in document.items():
            if section == "parameters":
                study._definition["parameters"] = content
                continue
            if section not in SECTIONS:
                raise StudyError(f"unknown section [{section}]")
            for key, value in content.items():
                if key not in SECTIONS[section]:
                    raise StudyError(f"unknown key {section}.{key}")
                study._definition[SECTIONS[section][key]] = value
        if study._definition["manifest"]:
            manifest = path.parent / study._definition["manifest"]
            study._definition["manifest"] = manifest.read_text()
        return study

    def _set(self, **changes) -> "Study":
        self._definition.update(changes)
        return self

    def suite(self, name: str) -> "Study":
        return self._set(suite=name)

    def implementations(self, names: list[str]) -> "Study":
        return self._set(implementations=list(names))

    def workload(self, name: str) -> "Study":
        return self._set(workload=name)

    def parameter(self, name: str, space) -> "Study":
        self._definition["parameters"][name] = space
        return self

    def exclude(self, **condition) -> "Study":
        self._definition["exclude"].append(condition)
        return self

    def repetitions(self, count: int) -> "Study":
        return self._set(repetitions=count)

    def seed(self, seed: int) -> "Study":
        return self._set(seed=seed)

    def measurement(self, *, warmup=None, iterations=None, timeout_seconds=None) -> "Study":
        changes = dict(warmup=warmup, iterations=iterations, timeout_seconds=timeout_seconds)
        return self._set(**{k: v for k, v in changes.items() if v is not None})

    def compare_to(self, baseline: str, *, metric=None, min_improvement=None) -> "Study":
        changes = dict(baseline=baseline, metric=metric, min_improvement=min_improvement)
        return self._set(**{k: v for k, v in changes.items() if v is not None})

    def search(self, strategy: str, trials: int | None = None) -> "Study":
        self._definition["strategy"] = strategy
        return self._set(trials=trials) if trials else self

    def definition(self) -> dict:
        """Validated against what the runner reports, with defaults filled in."""
        definition = json.loads(json.dumps(self._definition))
        suites = self.runner.suites(include_test_only=True)
        info = suites.get(definition["suite"])
        if info is None:
            visible = ", ".join(sorted(self.runner.suites()))
            raise StudyError(f"unknown suite {definition['suite']!r}; available: {visible}")
        implementations = definition["implementations"] or info["implementations"]
        unknown = set(implementations) - set(info["implementations"])
        if unknown:
            raise StudyError(f"unknown implementations {sorted(unknown)}")
        definition["implementations"] = implementations
        definition["baseline"] = definition["baseline"] or (
            info["reference"] if info["reference"] in implementations else implementations[0]
        )
        if definition["baseline"] not in implementations:
            raise StudyError("the baseline must be one of the implementations")
        specs = {spec["name"]: spec for spec in info["parameters"]}
        for name, space in definition["parameters"].items():
            if name not in specs:
                raise StudyError(f"unknown parameter {name}; available: {sorted(specs)}")
            if specs[name]["kind"] == "computation" and len(parameters.values(name, space)) > 1:
                raise StudyError(f"{name} changes what is computed and must be fixed")
        workloads = [w["id"] for w in info["workloads"]]
        if definition["manifest"] is None:
            if definition["workload"] is None:
                definition["workload"] = workloads[0] if workloads else None
            elif definition["workload"] not in workloads:
                raise StudyError(f"unknown workload; available: {workloads}")
        if definition["metric"] not in comparison.METRICS:
            raise StudyError(f"unknown metric; available: {sorted(comparison.METRICS)}")
        definition["direction"] = comparison.METRICS[definition["metric"]]
        if definition["strategy"] not in ("grid", "random", "optuna"):
            raise StudyError("strategy must be grid, random or optuna")
        if definition["repetitions"] < 1 or definition["iterations"] < 1:
            raise StudyError("repetitions and iterations must be positive")
        return definition

    @staticmethod
    def configurations(definition: dict) -> list[dict]:
        space, exclude = definition["parameters"], definition["exclude"]
        if definition["strategy"] == "random":
            return parameters.sample(space, definition["trials"], definition["seed"], exclude)
        return parameters.grid(space, exclude)

    @staticmethod
    def request(
        definition: dict, configuration: dict, implementation: str, rep: int, study_id: str
    ) -> dict:
        # The study is part of the identifier, so equal configurations in two
        # studies never share one. Studies from before that keep their scheme.
        key = [configuration, implementation, rep]
        if definition.get("trial_id_scheme") == 2:
            key = [study_id, *key]
        return {
            "schema_version": SCHEMA_VERSION,
            "trial_id": f"{implementation}-r{rep:03}-{digest(key)}",
            "suite": definition["suite"],
            "implementation": implementation,
            "workload": None if definition["manifest"] else definition["workload"],
            "manifest": definition["manifest"],
            "parameters": configuration,
            # Every candidate and repetition gets the same input.
            "seed": definition["seed"],
            "warmup": definition["warmup"],
            "iterations": definition["iterations"],
        }

    def plan(self, definition: dict, study_id: str) -> list[dict]:
        """One process per configuration, repetition and implementation, with
        candidate order shuffled reproducibly in each round."""
        order = random.Random(definition["seed"])
        requests = []
        for rep in range(definition["repetitions"]):
            for configuration in self.configurations(definition):
                names = list(definition["implementations"])
                order.shuffle(names)
                requests += [
                    self.request(definition, configuration, n, rep, study_id) for n in names
                ]
        return requests

    def run(self, *, limit: int | None = None) -> "Results":
        """Start a new study; `limit` stops after that many trials."""
        definition = {**self.definition(), "trial_id_scheme": 2}
        if definition["strategy"] == "optuna":
            raise StudyError("use optimize() for the optuna strategy")
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        study_id = f"{definition['name']}-{stamp}-{secrets.token_hex(2)}"
        self.store.create(study_id, definition)
        return self._continue(study_id, definition, limit)

    def resume(self, study_id: str, *, limit: int | None = None) -> "Results":
        """Run the trials without a result. Recorded ones are never replaced."""
        definition = self.store.definition(study_id)
        self._definition = definition
        return self._continue(study_id, definition, limit)

    def _continue(self, study_id: str, definition: dict, limit: int | None) -> "Results":
        done = 0
        earlier = [r for r in self.store.records(study_id) if "build" in r]
        for request in self.plan(definition, study_id):
            if self.store.has_result(study_id, request["trial_id"]):
                continue
            if limit is not None and done >= limit:
                break
            self.execute(study_id, definition, request, earlier)
            done += 1
        return Results(self.store, study_id)

    def execute(self, study_id: str, definition: dict, request: dict, earlier: list) -> dict:
        record, stderr = self.runner.run(request, definition["timeout_seconds"])
        record["repetition"] = int(request["trial_id"].split("-r")[-1].split("-")[0])
        record["requested_parameters"] = request["parameters"]
        if "build" in record and earlier:
            self._check_same(earlier, record)
        self.store.save_trial(study_id, request, record, stderr)
        if "build" in record:
            earlier.append(record)
            environment = {"build": record["build"], "machine": record["environment"]}
            write_json(self.store.study_dir(study_id) / "environment.json", environment)
        return record

    @staticmethod
    def _check_same(earlier: list[dict], record: dict) -> None:
        first = earlier[0]
        for key in ("executable_sha256", "source_diff_sha256", "git_commit", "bench_domains"):
            if first["build"].get(key) != record["build"].get(key):
                raise ResumeError(f"the build changed ({key}); start a new study")
        if first.get("schema_version") != record.get("schema_version"):
            raise ResumeError("the result format changed; start a new study")
        if first["environment"] != record["environment"]:
            raise ResumeError("the machine changed; start a new study")
        for other in earlier:
            if other.get("suite") == record.get("suite"):
                for key in ("contract", "verification", "measurement_settings"):
                    before, after = other.get(key), record.get(key)
                    if key == "verification":
                        before, after = (before or {}).get("policy"), (after or {}).get("policy")
                    if "workload" in record and "workload" in other and before != after:
                        raise ResumeError(f"{key} changed; start a new study")
            if (
                "workload" in record
                and "workload" in other
                and other["requested_parameters"] == record["requested_parameters"]
                and other["workload"]["input_sha256"] != record["workload"]["input_sha256"]
            ):
                raise ResumeError("the generated input changed; start a new study")

    def optimize(
        self, *, strategy="optuna", objective=None, direction=None, trials: int | None = None
    ) -> "Results":
        """Adaptive search over implementations and implementation parameters."""
        from .optimization import optimize

        if strategy != "optuna":
            raise StudyError("optimize() supports optuna; use search() for grid or random")
        if objective:
            self._definition["metric"] = objective
        self.search("optuna", trials)
        definition = self.definition()
        if direction and direction != definition["direction"]:
            raise StudyError(f"{definition['metric']} is to {definition['direction']}")
        return optimize(self, definition)


class Results:
    """The stored outcome of a study."""

    def __init__(self, store: Store, study_id: str):
        self.store = store
        self.study_id = study_id
        self.definition = store.definition(study_id)

    def records(self) -> list[dict]:
        return self.store.records(self.study_id)

    def to_polars(self) -> pl.DataFrame:
        """One row per trial, unsuccessful ones included."""
        rows = []
        for record in self.records():
            derived = comparison.metrics(record)
            rows.append(
                {
                    "study_id": self.study_id,
                    "trial_id": record["trial_id"],
                    "suite": record["suite"],
                    "implementation": record["implementation"],
                    "repetition": record["repetition"],
                    "status": record["status"],
                    "reason": record["reason"],
                    "input_sha256": (record.get("workload") or {}).get("input_sha256"),
                    **(record.get("parameters") or record["requested_parameters"]),
                    **{
                        key: derived.get(key)
                        for key in (
                            *comparison.METRICS,
                            "median_ns",
                            "cpu_ns",
                            "peak_rss_bytes",
                            "allocations",
                            "allocated_bytes",
                        )
                    },
                }
            )
        return pl.DataFrame(rows, infer_schema_length=None)

    def summary(self, *, baseline: str | None = None) -> dict:
        """Grouped by parameters; only verified trials are ranked, and an
        implementation with any unverified trial in a group is not ranked there."""
        definition = self.definition
        baseline = baseline or definition["baseline"]
        metric = definition["metric"]
        groups: dict[str, dict] = {}
        dirty = False
        for record in self.records():
            kinds = record.get("parameter_kinds", {})
            values = record.get("parameters") or record["requested_parameters"]
            shared = {k: v for k, v in values.items() if kinds.get(k) != "implementation"}
            key = json.dumps(
                {k: v for k, v in record["requested_parameters"].items()
                 if kinds.get(k) != "implementation"},
                sort_keys=True,
            )
            group = groups.setdefault(key, {"parameters": shared, "implementations": {}})
            tuning = {
                k: v for k, v in record["requested_parameters"].items()
                if kinds.get(k) == "implementation"
            }
            label = record["implementation"]
            if tuning:
                label += "".join(f"[{k}={v}]" for k, v in sorted(tuning.items()))
            entry = group["implementations"].setdefault(
                label,
                {
                    "implementation": record["implementation"],
                    "tuning": tuning,
                    "values": {},
                    "failures": [],
                    "identity": None,
                },
            )
            dirty |= bool(record.get("build", {}).get("dirty"))
            derived = comparison.metrics(record)
            if record["status"] != "verified" or metric not in derived:
                entry["failures"].append(record["status"])
                continue
            identity = comparison.identity(record)
            entry["identity"] = entry["identity"] or identity
            comparison.check_comparable(entry["identity"], identity)
            entry["values"][record["repetition"]] = derived[metric]
        for group in groups.values():
            entries = group["implementations"]
            for entry in entries.values():
                entry["correct"] = not entry["failures"]
                entry["failures"] = sorted(set(entry["failures"]))
                usable = entry["correct"] and entry["values"]
                entry["statistics"] = (
                    comparison.describe(list(entry["values"].values())) if usable else None
                )
            # The baseline is an implementation; when it was tuned, its first
            # tuning in label order stands for it.
            label = next(
                (n for n in sorted(entries) if entries[n]["implementation"] == baseline), None
            )
            group["baseline"] = label
            base = entries.get(label)
            for name, entry in entries.items():
                if name == label or not (base and base["statistics"] and entry["statistics"]):
                    continue
                comparison.check_comparable(base["identity"], entry["identity"])
                entry["comparison"] = comparison.judge(
                    base["values"],
                    entry["values"],
                    definition["direction"],
                    definition["min_improvement"],
                )
        return {
            "schema_version": 1,
            "study_id": self.study_id,
            "name": definition["name"],
            "suite": definition["suite"],
            "workload": definition["workload"],
            "metric": metric,
            "baseline": baseline,
            "dirty": dirty,
            "groups": list(groups.values()),
        }

    def compare(self, baseline: str | None = None) -> str:
        return reporting.text(self.summary(baseline=baseline))

    def report(self) -> Path:
        """Write summary.json and report.md in the study directory."""
        summary = self.summary()
        directory = self.store.study_dir(self.study_id)
        write_json(directory / "summary.json", summary)
        path = directory / "report.md"
        path.write_text(reporting.markdown(summary))
        return path

    def export(self, path=None, *, format: str | None = None) -> Path:
        """json, md, csv or parquet; inferred from the file name."""
        format = format or Path(path).suffix.lstrip(".")
        if format not in ("json", "md", "csv", "parquet"):
            raise StudyError(f"unknown export format {format!r}")
        if path is None:
            path = self.store.study_dir(self.study_id) / "exports" / f"measurements.{format}"
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        if format == "json":
            write_json(path, {"summary": self.summary(), "trials": self.records()})
        elif format == "md":
            path.write_text(reporting.markdown(self.summary()))
        elif format == "csv":
            self.to_polars().write_csv(path)
        else:
            self.to_polars().write_parquet(path)
        return path

    def save_baseline(self, name: str) -> Path:
        if Path(name).name != name:
            raise StudyError("a baseline name is a plain file name")
        path = self.store.root / "baselines" / f"{name}.json"
        write_json(path, self.summary(), exclusive=True)
        return path

    def against_baseline(self, name: str) -> list[dict]:
        """Compare with a saved baseline. Source revisions may differ; inputs,
        machine, build settings, policy and metric may not."""
        saved = json.loads((self.store.root / "baselines" / f"{name}.json").read_text())
        current = self.summary()
        for key in ("suite", "metric"):
            if saved[key] != current[key]:
                raise comparison.IncompatibleError(f"{key}: {saved[key]} != {current[key]}")
        old = {
            (json.dumps(g["parameters"], sort_keys=True), n): e
            for g in saved["groups"]
            for n, e in g["implementations"].items()
        }
        findings = []
        for group in current["groups"]:
            key = json.dumps(group["parameters"], sort_keys=True)
            for name_, entry in group["implementations"].items():
                before = old.get((key, name_))
                if not (before and before["statistics"] and entry["statistics"]):
                    continue
                comparison.check_comparable(before["identity"], entry["identity"])
                verdict = comparison.judge(
                    {int(k): v for k, v in before["values"].items()},
                    entry["values"],
                    self.definition["direction"],
                    self.definition["min_improvement"],
                )
                findings.append(
                    {"implementation": name_, "parameters": group["parameters"], **verdict}
                )
        if not findings:
            raise comparison.IncompatibleError("the baseline shares no configuration with this study")
        return findings
