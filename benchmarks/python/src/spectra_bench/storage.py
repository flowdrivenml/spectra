"""Local file storage. The JSON trial records are authoritative; SQLite only
indexes them and can be rebuilt with `Store.reindex`."""

from __future__ import annotations

import json
import os
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path


class ResumeError(Exception):
    """Continuing would mix incompatible builds, inputs or definitions."""


def write_json(path: Path, value: object, *, exclusive: bool = False) -> None:
    """Atomic. With `exclusive`, an existing file is never replaced."""
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    try:
        with os.fdopen(handle, "w") as file:
            json.dump(value, file, indent=1, sort_keys=True)
            file.write("\n")
            file.flush()
            os.fsync(file.fileno())
        if exclusive:
            os.link(temporary, path)
        else:
            os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)


class Store:
    def __init__(self, root: str | os.PathLike | None = None):
        if root is None:
            root = os.environ.get("SPECTRA_BENCH_RESULTS", "bench-results")
        self.root = Path(root)

    def study_dir(self, study_id: str) -> Path:
        if not study_id or Path(study_id).name != study_id:
            raise ValueError(f"invalid study id {study_id!r}")
        return self.root / "studies" / study_id

    def definition(self, study_id: str) -> dict:
        path = self.study_dir(study_id) / "definition.json"
        if not path.is_file():
            raise FileNotFoundError(f"unknown study {study_id} under {self.root}")
        return json.loads(path.read_text())

    def create(self, study_id: str, definition: dict) -> None:
        write_json(self.study_dir(study_id) / "definition.json", definition, exclusive=True)
        self._execute(
            "INSERT OR REPLACE INTO studies VALUES (?, ?)", (study_id, definition["name"])
        )

    def trial_dir(self, study_id: str, trial_id: str) -> Path:
        return self.study_dir(study_id) / "trials" / trial_id

    def has_result(self, study_id: str, trial_id: str) -> bool:
        return (self.trial_dir(study_id, trial_id) / "result.json").is_file()

    def save_trial(self, study_id: str, request: dict, record: dict, stderr: str) -> None:
        directory = self.trial_dir(study_id, request["trial_id"])
        write_json(directory / "request.json", request)
        (directory / "stderr.log").write_text(stderr)
        write_json(directory / "result.json", record, exclusive=True)
        self._execute(
            "INSERT OR REPLACE INTO trials VALUES (?, ?, ?, ?)",
            (request["trial_id"], study_id, record["implementation"], record["status"]),
        )

    def request(self, study_id: str, trial_id: str) -> dict:
        return json.loads((self.trial_dir(study_id, trial_id) / "request.json").read_text())

    def records(self, study_id: str) -> list[dict]:
        """In trial id order."""
        trials = self.study_dir(study_id) / "trials"
        return [json.loads(p.read_text()) for p in sorted(trials.glob("*/result.json"))]

    def study_ids(self) -> list[str]:
        return sorted(p.parent.name for p in self.root.glob("studies/*/definition.json"))

    def find_trial(self, trial_id: str) -> str:
        for study_id in self.study_ids():
            if (self.trial_dir(study_id, trial_id) / "request.json").is_file():
                return study_id
        raise FileNotFoundError(f"unknown trial {trial_id}")

    def status(self) -> list[tuple[str, str, int]]:
        """(study, status, trials), from the index."""
        return self._execute(
            "SELECT study, status, COUNT(*) FROM trials GROUP BY study, status ORDER BY 1, 2"
        )

    def reindex(self) -> None:
        (self.root / "studies.sqlite").unlink(missing_ok=True)
        for study_id in self.study_ids():
            self._execute(
                "INSERT INTO studies VALUES (?, ?)", (study_id, self.definition(study_id)["name"])
            )
            for path in (self.study_dir(study_id) / "trials").glob("*/result.json"):
                record = json.loads(path.read_text())
                self._execute(
                    "INSERT INTO trials VALUES (?, ?, ?, ?)",
                    (path.parent.name, study_id, record["implementation"], record["status"]),
                )

    def _execute(self, statement: str, arguments: tuple = ()) -> list:
        self.root.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.root / "studies.sqlite")) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS studies (id TEXT PRIMARY KEY, name TEXT)")
            db.execute(
                "CREATE TABLE IF NOT EXISTS trials "
                "(id TEXT, study TEXT, implementation TEXT, status TEXT, PRIMARY KEY (study, id))"
            )
            return db.execute(statement, arguments).fetchall()
