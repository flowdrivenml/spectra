"""Review records and the authentication that lets one change a state.

A record is a claim. It counts only when its detached SSH signature verifies
against a hardware-backed (`sk-`) key that the trusted maintainers file lists
for the named reviewer, with the signature's user-presence flag set, and its
fingerprints reproduce from the revision it names.
"""
import base64
import struct
import subprocess
import tempfile
import tomllib
from pathlib import Path

from .registry import Registry, load_schema
from .schema import check

NAMESPACE = "spectra-review"
KEY_TYPES = ("sk-ssh-ed25519@openssh.com", "sk-ecdsa-sha2-nistp256@openssh.com")


def signature_fields(armored):
    """(key type, flags) of an SSHSIG signature made with a security key."""
    body = "".join(line for line in armored.splitlines() if line and not line.startswith("-----"))
    data = base64.b64decode(body, validate=True)
    if data[:6] != b"SSHSIG":
        raise ValueError("not an SSH signature")
    offset = 10  # magic and version

    def string(buffer, at):
        (size,) = struct.unpack_from(">I", buffer, at)
        return buffer[at + 4:at + 4 + size], at + 4 + size

    for _ in range(4):  # public key, namespace, reserved, hash algorithm
        _, offset = string(data, offset)
    signature, _ = string(data, offset)
    kind, at = string(signature, 0)
    kind = kind.decode()
    if kind not in KEY_TYPES:
        return kind, 0
    _, at = string(signature, at)
    return kind, signature[at]


def enrolled_keys(maintainer):
    return [k for k in maintainer.get("keys", []) if k.get("public", "").split(" ")[0] in KEY_TYPES and not k.get("revoked")]


class SshVerifier:
    """Returns None for an authentic record, otherwise why it is not."""

    def __call__(self, record, data, signature, maintainer):
        keys = enrolled_keys(maintainer)
        if not keys:
            return f"unsupported authentication: no security key enrolled for {maintainer['id']}"
        if signature is None:
            return "unsigned"
        try:
            kind, flags = signature_fields(signature.decode())
        except (ValueError, struct.error, IndexError) as error:
            return f"unreadable signature: {error}"
        if kind not in KEY_TYPES:
            return f"unsupported authentication: {kind} is not a security key"
        if not flags & 0x01:
            return "signature made without user presence"
        with tempfile.TemporaryDirectory() as folder:
            allowed, sig = Path(folder, "allowed"), Path(folder, "sig")
            allowed.write_text("".join(f"{maintainer['id']} {k['public']}\n" for k in keys))
            sig.write_bytes(signature)
            run = subprocess.run(
                ["ssh-keygen", "-Y", "verify", "-f", str(allowed), "-I", maintainer["id"], "-n", NAMESPACE, "-s", str(sig)],
                input=data, capture_output=True,
            )
        return None if run.returncode == 0 else "signature does not verify"


class Records:
    """Human records of a tree, each marked authentic or not."""

    def __init__(self, registry, trusted=None, verifier=None):
        """`trusted` is the registry whose maintainers and keys are believed."""
        self.errors, self.by_component, self.ai = [], {}, {}
        tree = registry.tree
        maintainers = (trusted or registry).maintainers
        verifier = verifier or SshVerifier()
        schema = load_schema("review")
        revisions, seen = {}, set()
        for path in tree.select(["governance/reviews/**/*.toml"]):
            data = tree.read(path)
            try:
                record = tomllib.loads(data.decode())
            except (tomllib.TOMLDecodeError, UnicodeDecodeError) as error:
                self.errors.append(f"{path}: {error}")
                continue
            if path.startswith("governance/reviews/ai/"):
                self.ai.setdefault(record.get("component"), []).append(path)
                continue
            problems = check(record, schema, where=path)
            if not problems:
                if record["component"] not in registry.components:
                    problems = [f"{path}: unknown component {record['component']!r}"]
                elif record["reviewer"] not in maintainers:
                    problems = [f"{path}: unknown reviewer {record['reviewer']!r}; only maintainers give human review"]
                elif record["id"] in seen:
                    problems = [f"{path}: duplicate review id"]
                problems += [f"{path}: unknown dimension {d!r}" for d in record["dimensions"] if d not in registry.policy["dimensions"]]
            if problems:
                self.errors += problems
                continue
            seen.add(record["id"])
            signature = tree.read(path + ".sig") if tree.exists(path + ".sig") else None
            problem = verifier(record, data, signature, maintainers[record["reviewer"]])
            if problem is None:
                problem = self._revision_problem(tree.root, record, revisions)
            self.by_component.setdefault(record["component"], []).append(record | {"problem": problem, "path": path})
        for records in self.by_component.values():
            records.sort(key=lambda r: (r["date"], r["id"]))

    @staticmethod
    def _revision_problem(root, record, cache):
        revision = record["reviewed_revision"]
        try:
            if revision not in cache:
                cache[revision] = Registry.load(root, revision)
            old = cache[revision]
            actual = old.fingerprint(record["component"])
        except (RuntimeError, KeyError, TypeError):
            return "reviewed revision is unavailable"
        return None if actual == record["fingerprint"] else "fingerprints do not match the reviewed revision"
