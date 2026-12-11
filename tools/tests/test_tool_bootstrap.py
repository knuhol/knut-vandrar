"""Integrity and offline reuse of the checkout-local CLI."""

import hashlib
import io
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import bootstrap_tool as bootstrap


class BootstrapTests(unittest.TestCase):
    def test_verified_install_offline_reuse_and_rejection_of_changed_archive(self):
        binary = b"synthetic executable"
        data = io.BytesIO()
        with tarfile.open(fileobj=data, mode="w:gz") as archive:
            member = tarfile.TarInfo("./dotenvx")
            member.size = len(binary)
            archive.addfile(member, io.BytesIO(binary))
        payload = data.getvalue()
        checksums = hashlib.sha256(payload).hexdigest(), hashlib.sha256(binary).hexdigest()
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(bootstrap.platform, "system", return_value="Linux"),
            patch.object(bootstrap.platform, "machine", return_value="x86_64"),
            patch.dict(bootstrap.CHECKSUMS, {"linux-amd64": checksums}),
            patch.object(bootstrap.urllib.request, "urlopen") as download,
        ):
            root = Path(tmp)
            download.return_value = io.BytesIO(payload)
            target = bootstrap.install(root)
            self.assertEqual(target.read_bytes(), binary)
            target.chmod(0o600)
            self.assertEqual(bootstrap.install(root), target)
            self.assertTrue(target.stat().st_mode & 0o100)
            download.assert_called_once()
            target.write_bytes(b"damaged install")
            download.return_value = io.BytesIO(b"wrong release")
            with self.assertRaisesRegex(ValueError, "checksum"):
                bootstrap.install(root)
            self.assertEqual(target.read_bytes(), b"damaged install")
