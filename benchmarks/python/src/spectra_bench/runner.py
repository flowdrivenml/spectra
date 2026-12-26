"""The subprocess side of the versioned trial protocol."""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

SCHEMA_VERSION = 1


class RunnerError(Exception):
    """The runner itself could not be built or queried."""


def repository_root() -> Path:
    for directory in (Path.cwd(), *Path.cwd().parents, *Path(__file__).resolve().parents):
        if (directory / "benchmarks" / "runner" / "Cargo.toml").is_file():
            return directory
    raise RunnerError("run inside the Spectra repository or set SPECTRA_BENCH")


class Runner:
    """A built `spectra-bench` executable.

    `SPECTRA_BENCH` or `command` selects one; otherwise it is built once, in
    release mode, on first use.
    """

    def __init__(self, command: list[str] | None = None, *, features: tuple[str, ...] = ()):
        configured = os.environ.get("SPECTRA_BENCH")
        self._command = command or ([configured] if configured else None)
        self._features = features
        self._suites: dict | None = None

    @property
    def command(self) -> list[str]:
        if self._command is None:
            root = repository_root()
            build = ["cargo", "build", "--release", "-p", "spectra-bench"]
            if self._features:
                build += ["--features", ",".join(self._features)]
            if subprocess.run(build, cwd=root).returncode != 0:
                raise RunnerError("cargo build of the runner failed")
            target = Path(os.environ.get("CARGO_TARGET_DIR", root / "target"))
            self._command = [str((root / target / "release" / "spectra-bench").resolve())]
        return self._command

    def suites(self, include_test_only: bool = False) -> dict[str, dict]:
        """Suites as the runner describes them; there is no Python catalogue."""
        if self._suites is None:
            done = subprocess.run(
                [*self.command, "list", "--format", "json", "--include-test-only"],
                capture_output=True,
                text=True,
                timeout=60,
            )
            if done.returncode != 0:
                raise RunnerError(f"cannot list suites: {done.stderr.strip()}")
            self._suites = {info["id"]: info for info in json.loads(done.stdout)}
        return {
            name: info
            for name, info in self._suites.items()
            if include_test_only or not info["test_only"]
        }

    def run(self, request: dict, timeout: float) -> tuple[dict, str]:
        """One trial in its own process. Always returns a record and stderr."""

        def failure(status: str, reason: str, stderr: str = "") -> tuple[dict, str]:
            record = {
                "schema_version": SCHEMA_VERSION,
                "trial_id": request.get("trial_id"),
                "suite": request.get("suite"),
                "implementation": request.get("implementation"),
                "status": status,
                "reason": reason,
                "measurement": None,
            }
            return record, stderr

        try:
            # On timeout `subprocess.run` kills the child and waits for it.
            done = subprocess.run(
                [*self.command, "run", "--request", "-"],
                input=json.dumps(request),
                capture_output=True,
                text=True,
                timeout=timeout,
            )
        except subprocess.TimeoutExpired:
            return failure("timed_out", f"exceeded {timeout} s")
        # Exit 2 is a completed trial that did not verify.
        if done.returncode not in (0, 2):
            reason = f"runner exited with {done.returncode}"
            return failure("failed", reason, done.stderr)
        try:
            record = json.loads(done.stdout)
            status = record["status"]
        except (ValueError, TypeError, KeyError):
            return failure("failed", "runner output is not a trial record", done.stderr)
        if (status == "verified") != (done.returncode == 0):
            return failure("failed", "runner exit status contradicts its record", done.stderr)
        return record, done.stderr
