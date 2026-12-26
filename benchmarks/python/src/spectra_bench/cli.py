"""`spectra-study`; every command is a thin call into the package."""

from __future__ import annotations

import argparse
import json
import sys

from .comparison import IncompatibleError
from .runner import Runner, RunnerError
from .storage import ResumeError, Store
from .study import Results, Study, StudyError


def parser() -> argparse.ArgumentParser:
    top = argparse.ArgumentParser(prog="spectra-study", description="Spectra benchmark studies")
    top.add_argument("--results", help="results directory (default: bench-results)")
    commands = top.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="available suites")
    commands.add_parser("describe", help="one suite").add_argument("suite")
    run = commands.add_parser("run", help="run a TOML study")
    run.add_argument("file")
    run.add_argument("--limit", type=int, help="stop after this many trials")
    commands.add_parser("status", help="trial counts per study")
    for name, help_ in (("resume", "run missing trials"), ("report", "write report.md")):
        commands.add_parser(name, help=help_).add_argument("study_id")
    compare = commands.add_parser("compare", help="compare implementations")
    compare.add_argument("study_id")
    compare.add_argument("--baseline")
    export = commands.add_parser("export", help="export measurements")
    export.add_argument("study_id")
    export.add_argument("--format", default="json", choices=("json", "md", "csv", "parquet"))
    export.add_argument("--output")
    commands.add_parser("reproduce", help="rerun one trial").add_argument("trial_id")
    baseline = commands.add_parser("baseline", help="saved baselines")
    actions = baseline.add_subparsers(dest="action", required=True)
    actions.add_parser("list")
    for action in ("save", "compare"):
        sub = actions.add_parser(action)
        sub.add_argument("name")
        sub.add_argument("study_id")
    return top


def run(arguments: argparse.Namespace) -> int:
    store = Store(arguments.results)
    command = arguments.command
    if command == "list":
        for name, info in sorted(Runner().suites().items()):
            print(f"{name:<30} {', '.join(info['implementations'])}")
    elif command == "describe":
        info = Runner().suites(include_test_only=True).get(arguments.suite)
        if info is None:
            raise StudyError(f"unknown suite {arguments.suite}")
        print(json.dumps(info, indent=2))
    elif command == "run":
        study = Study.from_toml(arguments.file, store=store)
        if study._definition["strategy"] == "optuna":
            results = study.optimize()
        else:
            results = study.run(limit=arguments.limit)
        results.report()
        print(f"study {results.study_id}\n\n{results.compare()}")
    elif command == "status":
        for study_id, status, count in store.status():
            print(f"{study_id:<48} {status:<10} {count}")
    elif command == "resume":
        definition = store.definition(arguments.study_id)
        study = Study(definition["name"], store=store)
        if definition["strategy"] == "optuna":
            from .optimization import optimize

            results = optimize(study, definition, arguments.study_id)
        else:
            results = study.resume(arguments.study_id)
        results.report()
        print(results.compare())
    elif command == "compare":
        print(Results(store, arguments.study_id).compare(arguments.baseline))
    elif command == "report":
        print(Results(store, arguments.study_id).report())
    elif command == "export":
        results = Results(store, arguments.study_id)
        print(results.export(arguments.output, format=arguments.format))
    elif command == "reproduce":
        study_id = store.find_trial(arguments.trial_id)
        request = store.request(study_id, arguments.trial_id)
        timeout = store.definition(study_id)["timeout_seconds"]
        record, stderr = Runner().run(request, timeout)
        sys.stderr.write(stderr)
        print(json.dumps(record, indent=2))
        return 0 if record["status"] == "verified" else 2
    elif arguments.action == "list":
        for path in sorted((store.root / "baselines").glob("*.json")):
            print(path.stem)
    elif arguments.action == "save":
        print(Results(store, arguments.study_id).save_baseline(arguments.name))
    else:
        findings = Results(store, arguments.study_id).against_baseline(arguments.name)
        print(json.dumps(findings, indent=2))
        return 2 if any(f["verdict"] == "regression" for f in findings) else 0
    return 0


def main(argv: list[str] | None = None) -> int:
    try:
        return run(parser().parse_args(argv))
    except (StudyError, RunnerError, ResumeError, IncompatibleError, OSError, ValueError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
