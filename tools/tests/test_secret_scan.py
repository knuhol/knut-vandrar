"""Use the pinned Gitleaks engine against disposable Git and ordinary file inputs."""

import io
import runpy
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from functools import partial
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]


def fixture_git(repo, *args):
    return subprocess.check_output(
        ["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", *args],
        cwd=repo,
        text=True,
    ).strip()


class SecretScanTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with patch.object(sys, "path", [str(ROOT / "scripts"), *sys.path]):
            cls.check = runpy.run_path(str(ROOT / "scripts/check-secrets.py"))
        cls.binary = cls.check["install"](ROOT, "gitleaks")

    def test_existing_and_removed_fake_secrets_are_redacted(self):
        binary, scan = self.binary, self.check["scan"]
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)
            (repo / "tools").mkdir()
            (repo / "tools/gitleaks.toml").write_bytes((ROOT / "tools/gitleaks.toml").read_bytes())
            with patch.dict(scan.__globals__, ROOT=repo):
                git = partial(fixture_git, repo)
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

    def test_merge_acceptance_record_is_scanned_in_both_history_modes(self):
        main = self.check["main"]
        with tempfile.TemporaryDirectory() as work:
            repo = Path(work)
            config = repo / "tools/gitleaks.toml"
            config.parent.mkdir()
            config.write_text('[[rules]]\nid="test-marker"\nregex="REVIEW_MARKER_[0-9]{6}"\n')
            git = partial(fixture_git, repo)
            git("init", "--quiet", "-b", "integration")
            git("add", "tools")
            git("commit", "-qm", "Synthetic test policy")
            base = git("rev-parse", "HEAD")
            git("switch", "--quiet", "-c", "feature")
            (repo / "feature.txt").write_text("feature draft")
            git("add", "feature.txt")
            git("commit", "-qm", "Feature")
            git("switch", "--quiet", "integration")
            git("merge", "--quiet", "--no-ff", "--no-commit", "feature")
            (repo / "acceptance.txt").write_text("REVIEW_MARKER_123456")
            git("add", "acceptance.txt")
            git("commit", "-qm", "Record acceptance during integration")
            for flags in (["--base", base], ["--full-history"]):
                with (
                    self.subTest(flags=flags),
                    patch.dict(main.__globals__, ROOT=repo, install=lambda *_: self.binary),
                    patch.object(sys, "argv", ["check-secrets.py", *flags]),
                    redirect_stdout(io.StringIO()),
                    redirect_stderr(io.StringIO()) as findings,
                ):
                    self.assertEqual(main(), 1)
                    self.assertEqual(findings.getvalue().strip(), "acceptance.txt:1: test-marker")

    def test_working_snapshot_skips_linked_parent_and_leaf(self):
        with tempfile.TemporaryDirectory() as work:
            root, output, adjacent = (Path(work) / n for n in ("root", "snapshot", "adjacent"))
            for directory in (root, output, adjacent):
                directory.mkdir()
            (adjacent / "record.txt").write_text("outside sample")
            (root / "inside.txt").write_text("inside sample")
            (root / "other").symlink_to(adjacent, target_is_directory=True)
            (root / "linked.txt").symlink_to(adjacent / "record.txt")
            for name in ("inside.txt", "linked.txt", "other/record.txt", "removed.txt"):
                self.check["snapshot_file"](root, Path(name), output)
            self.assertEqual(list(output.iterdir()), [output / "inside.txt"])
            self.assertEqual((output / "inside.txt").read_text(), "inside sample")
