"""Exercise the Python readability rule independently of Ruff configuration."""

import subprocess
import sys
import tempfile
import tomllib
import unittest
from pathlib import Path

import yaml

from tools.check_readability import ROOT, conditional_expressions, violations


class PythonReadabilityTests(unittest.TestCase):
    def test_explicit_control_flow_and_comprehension_filters_are_allowed(self):
        source = b"""
if visible:
    label = "shown"
else:
    label = "hidden"

selected = [row for row in rows if row.active]
example = "a if b else c"
"""
        self.assertEqual(conditional_expressions(source, "example.py"), [])

    def test_conditional_expressions_are_detected_in_any_position(self):
        for source in (
            "x = (a if b else c)  # noqa",
            "with (copy() if shared else image) as working: pass",
            "values = [x if x else fallback for x in inputs]",
            "def get(x): return (x if x else 1)",
            "f'{value if available else default}'",
        ):
            with self.subTest(source=source):
                nodes = conditional_expressions(source.encode(), "sample.py")
                self.assertEqual(len(nodes), 1)
                self.assertEqual(nodes[0].lineno, 1)

    def test_reviewed_base_covers_committed_staged_and_untracked_code(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)

            def git(*args):
                subprocess.run(
                    [
                        "git",
                        "-c",
                        "user.name=Fixture",
                        "-c",
                        "user.email=test@example.invalid",
                        *args,
                    ],
                    cwd=root,
                    check=True,
                )

            git("init", "--quiet")
            path = root / "existing.py"
            legacy = "choice = left if ready else right\n"
            path.write_text(legacy)
            git("add", ".")
            git("commit", "-qm", "Base")

            path.write_text("# Unrelated edit\n" + legacy)
            self.assertEqual(violations(root, "HEAD"), [])

            path.write_text(legacy + legacy)
            git("commit", "-qam", "Duplicate an existing conditional")
            (root / "ruff.toml").write_text('exclude = ["*.py", "*.pyi"]\n')
            (root / "new.py").write_text("# ruff: noqa\nx = (\n    a if ok\n    else b\n)\n")
            git("add", "new.py")
            (root / "stub.pyi").write_text("x = a if ok else b  # type: ignore\n")

            errors = violations(root, "HEAD^")
            self.assertEqual(len(errors), 3)
            for position in ("existing.py:2:", "new.py:3:", "stub.pyi:1:"):
                self.assertTrue(any(error.startswith(position) for error in errors), errors)

            path.write_text("choice = right if ready else left\n")
            self.assertTrue(violations(root, "HEAD^")[0].startswith("existing.py:1:"))

            path.write_text("with (left if ready else right): pass\n")
            self.assertTrue(violations(root, "HEAD^")[0].startswith("existing.py:1:"))

    def test_unknown_base_fails_closed(self):
        run = subprocess.run(
            [sys.executable, "-I", ROOT / "tools/check_readability.py", "--base", "missing^{}"],
            capture_output=True,
            text=True,
        )
        self.assertNotEqual(run.returncode, 0)
        self.assertIn("Could not verify Python readability", run.stderr)

    def test_make_and_ci_require_the_independent_check(self):
        command = " -I tools/check_readability.py"
        plan = subprocess.check_output(["make", "-n", "lint", "BASE=HEAD^"], cwd=ROOT, text=True)
        self.assertIn(command + ' --base "$BASE"', plan)

        workflow = yaml.load(
            (ROOT / ".github/workflows/ci.yml").read_text(), Loader=yaml.BaseLoader
        )
        backend = workflow["jobs"]["backend"]
        step = next(s for s in backend["steps"] if s["name"] == "Check Python readability")
        self.assertEqual(step["run"], "python" + command + ' --base "$READABILITY_BASE"')
        self.assertEqual(
            step["env"]["READABILITY_BASE"],
            "${{ github.event.pull_request.base.sha || github.event.before || 'HEAD^' }}",
        )
        for block in (backend, step):
            self.assertNotIn("continue-on-error", block)
            self.assertNotIn("if", block)

        config = tomllib.loads((ROOT / "backend/pyproject.toml").read_text())
        self.assertIn("SIM108", config["tool"]["ruff"]["lint"]["ignore"])
