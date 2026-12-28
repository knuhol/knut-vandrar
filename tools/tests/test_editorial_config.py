"""Exercise private setup and replacement without contacting a remote environment."""

import os
import secrets
import subprocess
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4

SCRIPT = Path(__file__).resolve().parents[2] / "scripts/editorial-config.sh"


class EditorialConfigTest(unittest.TestCase):
    def test_only_verified_credentials_replace_the_private_file(self):
        with tempfile.TemporaryDirectory() as name:
            home = Path(name)
            curl = home / "curl"
            curl.write_text(
                """#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
args = sys.argv[1:]
assert args[0] == '-q' and '--no-location' in args
assert args[-1] == 'https://knut.vandrar.se/api/editorial/v1/context'
assert all('kve1.' not in arg for arg in args)
assert 'header = "Authorization: Bearer kve1.' in Path(args[args.index('--config')+1]).read_text()
result = {'environment': os.environ['RESPONSE_ENV'], 'permissions': os.environ['GRANTS'].split()}
Path(args[args.index('--output')+1]).write_text(json.dumps(result))
print(os.environ['STATUS'], end='')
"""
            )
            curl.chmod(0o700)
            config = home / ".config/knut-vandrar/editorial/prod.curl"

            def configure(answers, environment="prod", status="200", grants="read_hikes"):
                return subprocess.run(
                    [SCRIPT],
                    input=answers,
                    capture_output=True,
                    text=True,
                    env={
                        **os.environ,
                        "HOME": str(home),
                        "PATH": name + os.pathsep + os.environ["PATH"],
                        "RESPONSE_ENV": environment,
                        "STATUS": status,
                        "GRANTS": grants,
                    },
                    check=False,
                )

            token = f"kve1.{uuid4().hex}.{secrets.token_urlsafe(32)}"
            created = configure(f"3\n{token}\n")
            self.assertEqual(created.returncode, 0)
            self.assertIn("Granted permissions: Read hikes", created.stdout)
            self.assertFalse(token in created.stdout + created.stderr)
            original = config.read_bytes()
            self.assertTrue(token.encode() in original)
            self.assertEqual(config.stat().st_mode & 0o777, 0o600)
            self.assertEqual(config.parent.stat().st_mode & 0o777, 0o700)
            self.assertEqual(configure("3\nn\n").returncode, 0)
            replacement = f"kve1.{uuid4().hex}.{secrets.token_urlsafe(32)}"
            for environment, status in [
                ("local", "200"),
                ("prod", "401"),
                ("prod", "302"),
            ]:
                rejected = configure(f"3\ny\n{replacement}\n", environment, status)
                self.assertNotEqual(rejected.returncode, 0)
                self.assertFalse(replacement in rejected.stdout + rejected.stderr)
                self.assertTrue(config.read_bytes() == original)
            result = configure(
                f"3\ny\n{replacement}\n", grants="read_locations write_draft_locations"
            )
            self.assertEqual(result.returncode, 0)
            self.assertIn("Read locations, Write draft locations", result.stdout)
            self.assertTrue(replacement.encode() in config.read_bytes())
            self.assertEqual(list(config.parent.iterdir()), [config])
