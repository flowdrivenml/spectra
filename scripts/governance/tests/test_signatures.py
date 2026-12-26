"""The real verifier, with keys generated on the spot.

A security-key signature is imitated with a software key. That this works is the
documented limit: trust rests on which public keys the maintainers enrol.
"""
import base64
import hashlib
import shutil
import struct
import subprocess
import tempfile
import unittest
from pathlib import Path

import support  # noqa: F401  (sets the import path)

from govlib.reviews import NAMESPACE, SshVerifier

KIND = b"sk-ssh-ed25519@openssh.com"
DATA = b'component = "fixture"\n'


def s(value):
    return struct.pack(">I", len(value)) + value


def sign(folder, flags, data=DATA):
    key = Path(folder, "key.pem")
    if not key.exists():
        subprocess.run(["openssl", "genpkey", "-algorithm", "ed25519", "-out", str(key)], check=True, capture_output=True)
    public = subprocess.run(["openssl", "pkey", "-in", str(key), "-pubout", "-outform", "DER"], check=True, capture_output=True).stdout[-32:]
    blob = s(KIND) + s(public) + s(b"ssh:")
    signed = b"SSHSIG" + s(NAMESPACE.encode()) + s(b"") + s(b"sha512") + s(hashlib.sha512(data).digest())
    counter = struct.pack(">I", 1)
    message = Path(folder, "message")
    message.write_bytes(hashlib.sha256(b"ssh:").digest() + bytes([flags]) + counter + hashlib.sha256(signed).digest())
    raw = subprocess.run(["openssl", "pkeyutl", "-sign", "-rawin", "-inkey", str(key), "-in", str(message)], check=True, capture_output=True).stdout
    signature = s(KIND) + s(raw) + bytes([flags]) + counter
    body = b"SSHSIG" + struct.pack(">I", 1) + s(blob) + s(NAMESPACE.encode()) + s(b"") + s(b"sha512") + s(signature)
    armored = f"-----BEGIN SSH SIGNATURE-----\n{base64.encodebytes(body).decode()}-----END SSH SIGNATURE-----\n"
    line = f"{KIND.decode()} {base64.b64encode(blob).decode()}"
    return armored.encode(), {"id": "ada", "keys": [{"public": line}]}


@unittest.skipUnless(shutil.which("openssl") and shutil.which("ssh-keygen"), "needs openssl and ssh-keygen")
class Signatures(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder, self.verify = folder.name, SshVerifier()

    def test_touched_security_key_is_accepted(self):
        signature, maintainer = sign(self.folder, 0x01)
        self.assertIsNone(self.verify({}, DATA, signature, maintainer))

    def test_edited_record_fails(self):
        signature, maintainer = sign(self.folder, 0x01)
        self.assertEqual(self.verify({}, DATA + b"#", signature, maintainer), "signature does not verify")

    def test_without_user_presence(self):
        signature, maintainer = sign(self.folder, 0x00)
        self.assertIn("presence", self.verify({}, DATA, signature, maintainer))

    def test_ordinary_key_is_unsupported(self):
        key = Path(self.folder, "plain")
        subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "", "-f", str(key)], check=True)
        message = Path(self.folder, "record")
        message.write_bytes(DATA)
        subprocess.run(["ssh-keygen", "-q", "-Y", "sign", "-n", NAMESPACE, "-f", str(key), str(message)], check=True, capture_output=True)
        signature = Path(f"{message}.sig").read_bytes()
        public = Path(f"{key}.pub").read_text().strip()
        self.assertIn("unsupported", self.verify({}, DATA, signature, {"id": "ada", "keys": [{"public": public}]}))
        _, enrolled = sign(self.folder, 0x01)
        self.assertIn("not a security key", self.verify({}, DATA, signature, enrolled))

    def test_revoked_key(self):
        signature, maintainer = sign(self.folder, 0x01)
        maintainer["keys"][0]["revoked"] = "2026-01-01"
        self.assertIn("no security key", self.verify({}, DATA, signature, maintainer))


if __name__ == "__main__":
    unittest.main()
