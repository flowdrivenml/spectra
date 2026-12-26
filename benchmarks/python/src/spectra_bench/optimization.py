"""Optional Optuna search. It reuses the ordinary trial path, so correctness
checks and records are the same as for a grid study."""

from __future__ import annotations

import secrets
import statistics
from datetime import datetime, timezone

from . import comparison, parameters


def optimize(study, definition: dict, study_id: str | None = None):
    try:
        import optuna
    except ImportError as missing:
        raise RuntimeError("install the optuna extra: uv sync --extra optuna") from missing
    from .study import Results, StudyError

    info = study.runner.suites(include_test_only=True)[definition["suite"]]
    kinds = {spec["name"]: spec["kind"] for spec in info["parameters"]}
    search, fixed = {}, {}
    for name, space in definition["parameters"].items():
        choices = parameters.values(name, space)
        if len(choices) == 1:
            fixed[name] = choices[0]
        elif kinds[name] == "implementation":
            search[name] = choices
        else:
            raise StudyError(f"{name} is a {kinds[name]} parameter; only one value can be optimized")
    if study_id is None:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        study_id = f"{definition['name']}-{stamp}-{secrets.token_hex(2)}"
        definition = {**definition, "trial_id_scheme": 2}
        study.store.create(study_id, definition)
    else:
        definition = study.store.definition(study_id)
    directory = study.store.study_dir(study_id)
    optuna.logging.set_verbosity(optuna.logging.WARNING)
    optimizer = optuna.create_study(
        study_name=study_id,
        storage=f"sqlite:///{(directory / 'optuna.sqlite').resolve()}",
        direction=definition["direction"],
        sampler=optuna.samplers.TPESampler(seed=definition["seed"]),
        load_if_exists=True,
    )
    earlier = [r for r in study.store.records(study_id) if "build" in r]

    def evaluate(trial) -> float:
        implementation = trial.suggest_categorical("implementation", definition["implementations"])
        configuration = dict(fixed)
        for name, choices in search.items():
            configuration[name] = trial.suggest_categorical(name, choices)
        observed = []
        for rep in range(definition["repetitions"]):
            request = study.request(definition, configuration, implementation, rep, study_id)
            if study.store.has_result(study_id, request["trial_id"]):
                records = study.store.records(study_id)
                record = next(r for r in records if r["trial_id"] == request["trial_id"])
            else:
                record = study.execute(study_id, definition, request, earlier)
            value = comparison.metrics(record).get(definition["metric"])
            if value is None:
                # Never scored: a wrong or failed candidate cannot win.
                trial.set_user_attr("reason", f"{record['status']}: {record['reason']}")
                raise optuna.TrialPruned()
            observed.append(value)
        return statistics.median(observed)

    finished = sum(t.state.is_finished() for t in optimizer.trials)
    optimizer.optimize(evaluate, n_trials=max(0, definition["trials"] - finished))
    results = Results(study.store, study_id)
    complete = [t for t in optimizer.trials if t.state == optuna.trial.TrialState.COMPLETE]
    results.best = (
        {"params": optimizer.best_params, "value": optimizer.best_value} if complete else None
    )
    return results
