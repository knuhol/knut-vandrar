"""Check the real macOS client's request and receipt contracts without accessing Keychain."""

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


@unittest.skipUnless(sys.platform == "darwin", "Requires macOS Security and Foundation")
class EditorialClientTests(unittest.TestCase):
    def test_request_and_receipt_contract(self):
        root = Path(__file__).resolve().parents[2]
        with tempfile.TemporaryDirectory() as output:
            binary = Path(output) / "client-tests"
            subprocess.run(
                [
                    "swiftc",
                    "-parse-as-library",
                    "-D",
                    "EDITORIAL_CLIENT_TEST",
                    "-module-cache-path",
                    output + "/modules",
                    str(root / "tools/editorial/Delivery.swift"),
                    str(root / "tools/tests/EditorialClientTests.swift"),
                    "-o",
                    str(binary),
                ],
                check=True,
            )
            subprocess.run([binary], check=True)
