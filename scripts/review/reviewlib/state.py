"""The private review record: `.spectra/reviews.json`, never committed."""
import contextlib
import fcntl
import json
import os
import shutil
import tempfile
from pathlib import Path

LOCATION = ".spectra/reviews.json"
SCHEMA = 1
STATUSES = ("reviewed", "partial", "exempt", "unreviewed")


class StateError(RuntimeError):
    pass


def validate(data, where):
    """Refuse anything unexpected rather than risk overwriting it."""
    def fail(why):
        raise StateError(f"{where}: {why}\nNothing was changed. Repair the file or restore a backup "
                         f"(for example {LOCATION}.bak).")

    if not isinstance(data, dict) or data.get("schema") != SCHEMA or not isinstance(data.get("components"), dict):
        fail(f"not a review record of schema {SCHEMA}")
    for cid, record in data["components"].items():
        if not isinstance(record, dict) or record.get("status") not in STATUSES:
            fail(f"invalid entry for {cid!r}")
        if record["status"] in ("reviewed", "partial") and not isinstance(record.get("snapshot"), dict):
            fail(f"entry for {cid!r} has no snapshot")
    return data


class Store:
    def __init__(self, root, path=None):
        self.path = Path(path) if path else Path(root) / LOCATION

    def read(self, path=None):
        path = Path(path or self.path)
        try:
            text = path.read_text(encoding="utf-8")
        except FileNotFoundError:
            if path == self.path:
                return {"schema": SCHEMA, "components": {}}
            raise StateError(f"{path}: no such file") from None
        try:
            data = json.loads(text)
        except ValueError as error:
            data = None
            raise StateError(f"{path}: malformed JSON ({error})\nNothing was changed. Repair the file or "
                             f"restore a backup (for example {LOCATION}.bak).") from None
        return validate(data, path)

    def write(self, data):
        """Atomically, keeping the previous contents as `.bak`."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if self.path.exists():
            shutil.copy2(self.path, self.path.with_name(self.path.name + ".bak"))
        handle, temporary = tempfile.mkstemp(dir=self.path.parent, prefix=".reviews-")
        try:
            with os.fdopen(handle, "w", encoding="utf-8") as out:
                json.dump(data, out, indent=2, sort_keys=True)
                out.write("\n")
                out.flush()
                os.fsync(out.fileno())
            os.replace(temporary, self.path)
        finally:
            Path(temporary).unlink(missing_ok=True)

    @contextlib.contextmanager
    def update(self):
        """Read, modify and write under a lock; an exception writes nothing."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with open(self.path.parent / "lock", "w") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            data = self.read()
            yield data["components"]
            self.write(data)
