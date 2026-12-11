"""Use the pinned Gitleaks engine against disposable Git and ordinary file inputs."""

import runpy
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]


class SecretScanTests(unittest.TestCase):
    def test_existing_and_removed_fake_secrets_are_redacted(self):
        with patch.object(sys, "path", [str(ROOT / "scripts"), *sys.path]):
            check = runpy.run_path(str(ROOT / "scripts/check-secrets.py"))
        binary = check["install"](ROOT, "gitleaks")
        scan = check["scan"]
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            (repo / "tools").mkdir()
            (repo / "tools/gitleaks.toml").write_bytes((ROOT / "tools/gitleaks.toml").read_bytes())
            with patch.dict(scan.__globals__, ROOT=repo):

                def git(*args):
                    return (
                        subprocess.check_output(
                            [
                                "git",
                                "-c",
                                "user.name=Fixture",
                                "-c",
                                "user.email=fixture@example.invalid",
                                *args,
                            ],
                            cwd=repo,
                        )
                        .decode()
                        .strip()
                    )

                git("init", "--quiet")
                git("commit", "--allow-empty", "--quiet", "-m", "Baseline")
                base = git("rev-parse", "HEAD")
                canary = "ghp_" + ("Zy8V6aBc9" * 4)
                (repo / "credentials.txt").write_text("GITHUB_TOKEN=" + canary + "\n")
                git("add", "credentials.txt")
                staged = scan(binary, "git", repo, "--pre-commit", "--staged")
                self.assertTrue(any("credentials.txt" in path for path, _, _ in staged), staged)
                git("commit", "--quiet", "-m", "Synthetic negative control")
                git("rm", "--quiet", "credentials.txt")
                git("commit", "--quiet", "-m", "Remove control")
                history = scan(binary, "git", repo, "--log-opts", base + "..HEAD")
                self.assertEqual(staged, history)
                self.assertNotIn(canary, repr(history))

                workflow = repo / ".github/workflows/ci.yml"
                workflow.parent.mkdir(parents=True)
                marker = "KV47_PRIVATE_TEST_CANARY_" + "dollar"
                neighbor = "9qX7zKm2a8B3wF4D6xLp" * 2
                workflow.write_text(f"  OPENAI_API_KEY: {marker}\n  OPENAI_API_KEY: {neighbor}\n")
                git("add", ".github/workflows/ci.yml")
                findings = scan(binary, "git", repo, "--pre-commit", "--staged")
                self.assertEqual(findings, {(".github/workflows/ci.yml", 2, "generic-api-key")})
                with tempfile.TemporaryDirectory() as working:
                    copy = Path(working) / ".github/workflows/ci.yml"
                    copy.parent.mkdir(parents=True)
                    copy.write_bytes(workflow.read_bytes())
                    self.assertEqual(scan(binary, "dir", Path(working)), findings)
