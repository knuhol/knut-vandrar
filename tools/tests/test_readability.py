"""Exercise the Python readability rule independently of Ruff configuration."""

import ast
import shutil
import subprocess
import sys
import tempfile
import tomllib
import unittest
from pathlib import Path

import yaml

from tools.check_readability import ROOT, conditional_expressions, constant_errors, violations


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
        self.assertFalse(conditional_expressions(source, "example.py"))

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
                self.assertEqual(next(iter(nodes)).lineno, 1)

    def git(self, root, *args):
        subprocess.run(
            ["git", "-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", *args],
            cwd=root,
            check=True,
        )

    def baseline(self, source):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.git(root, "init", "--quiet")
        path = root / "existing.py"
        path.write_text(source)
        self.git(root, "add", "existing.py")
        self.git(root, "commit", "-qm", "Base")
        return path

    def test_cli_and_make_fail_on_a_committed_violation(self):
        legacy = "choice = left if ready else right\n"
        path = self.baseline(legacy)
        root = path.parent

        (root / "tools").mkdir()
        for name in ("Makefile", "tools/check_readability.py"):
            shutil.copyfile(ROOT / name, root / name)

        cli = [sys.executable, "-I", "tools/check_readability.py", "--base"]
        subprocess.run([*cli, "HEAD"], cwd=root, check=True)

        path.write_text(legacy + legacy)
        self.git(root, "commit", "-qam", "Duplicate an existing conditional")
        make = ["make", "lint", f"BACKEND_PYTHON={sys.executable}", "BASE=HEAD^"]
        for command in ([*cli, "HEAD^"], make):
            with self.subTest(command=command):
                run = subprocess.run(command, cwd=root, capture_output=True, text=True)
                self.assertNotEqual(run.returncode, 0)
                self.assertIn("existing.py:2:10: Replace the conditional expression", run.stderr)
                self.assertNotIn("scripts/config.py", run.stdout)

    def test_reviewed_base_covers_committed_staged_and_untracked_code(self):
        legacy = "choice = left if ready else right\n"
        path = self.baseline(legacy)
        root = path.parent

        path.write_text(legacy + legacy)
        self.git(root, "commit", "-qam", "Duplicate an existing conditional")
        (root / "ruff.toml").write_text('exclude = ["*.py", "*.pyi"]\n')
        (root / "new.py").write_text("# ruff: noqa\nx = (\n    a if ok\n    else b\n)\n")
        self.git(root, "add", "new.py")
        (root / "stub.pyi").write_text("x = a if ok else b  # type: ignore\n")

        errors = violations(root, "HEAD^")
        self.assertEqual(len(errors), 3)
        for position in ("existing.py:2:", "new.py:3:", "stub.pyi:1:"):
            self.assertTrue(any(error.startswith(position) for error in errors), errors)

        path.write_text("choice = right if ready else left\n")
        self.assertTrue(violations(root, "HEAD^")[0].startswith("existing.py:1:"))

    def test_unchanged_lines_cannot_move_into_a_resource_or_another_scope(self):
        choice = "    copy() if shared else image\n"
        assignment = "source = (\n" + choice + ")\n"
        resource = "with (\n" + choice + "):\n    pass\n"
        function = "def first():\n    return (\n" + choice + ")\n"
        for old, new in (
            (assignment, resource),
            (function, function.replace("first", "second")),
            (resource, "with other:\n    pass\n" + assignment),
        ):
            with self.subTest(new=new):
                path = self.baseline(old)
                path.write_text("# Unrelated change\n" + old)
                self.assertEqual(violations(path.parent, "HEAD"), [])

                path.write_text(new)
                self.assertEqual(len(violations(path.parent, "HEAD")), 1)

    def test_constant_errors_include_unchanged_files_and_new_stubs(self):
        path = self.baseline("minutes = 30\n")
        (path.parent / "incoming.pyi").write_text("padding: int = -1\n")

        errors = violations(path.parent, "HEAD")
        self.assertEqual(len(errors), 2)
        self.assertTrue(errors[0].startswith("existing.py:1:"))
        self.assertTrue(errors[1].startswith("incoming.pyi:1:"))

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
        plan = subprocess.check_output(
            ["make", "-n", "lint", "BASE=HEAD^", f"BACKEND_PYTHON={sys.executable}"],
            cwd=ROOT,
            text=True,
        )
        self.assertIn(f'"{sys.executable}"{command} --base "$BASE"', plan.splitlines())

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


class ConstantTests(unittest.TestCase):
    def errors(self, text, path="sample.py"):
        return list(constant_errors(ast.parse(text), path))

    def test_signed_literals_and_final_arithmetic_require_constant_names(self):
        for source in (
            "metres = 6_371_008.8",
            "step: int = -2",
            "padding = +42",
            "active = True",
            "label = 'Route'",
            "header = b'GPX'",
            "_bad__name = 1",
            "MAX__BYTES = 100",
            "from typing import Final as F\nsize: F[int] = 8 * 1024",
            "import typing as t\nsize: t.Final = (8 + 4) * 1024",
            "from typing import Final\nsize: Final = 2 ** 100_000_000",
            "from typing import Final\nlimit: Final = -(4 * 3)",
            "import typing\nsize: 'typing.Final[int]' = 2 ** 16",
            "limit = 4\ndef read():\n    global limit\n    return [limit for limit in range(limit)]",
            "limit = 4\nclass C:\n    def read(self):\n        global limit\n        return limit\n    def write(self):\n        limit = 2",
            "minute = 60\ndef show():\n    global minute\n    return minute",
            "limit = 4\nvalues = [limit for limit in inputs]",
        ):
            with self.subTest(source=source):
                self.assertIn("UPPER_SNAKE_CASE", self.errors(source)[0])

    def test_runtime_state_and_non_module_bindings_keep_their_names(self):
        for source in (
            "_LIMIT_2 = 4",
            "client = connect()",
            "name = None",
            "x, y = 1, 2",
            "def run():\n    remaining = 1",
            "class Hike:\n    status = 'planned'",
            "cursor = 0\ncursor += 1",
            "cursor = 0\nif ready:\n    cursor = 1",
            "cursor = 0\ndel cursor",
            "limit = 4\ndef replace():\n    global limit\n    import math as limit",
            "limit = 4\nmatch {}:\n    case {**limit}: pass",
            "cursor = 0\ndef run(value=(cursor := 2)):\n    pass",
            "cursor = 0\ndef action():\n    def update():\n        global cursor\n        cursor += 2",
            "cursor = 0\nclass C:\n    def change(self):\n        global cursor\n        del cursor",
            "cursor = 0\ndef advance():\n    global cursor\n    cursor += 1",
            "from typing import Final\nclient: Final = connect()",
        ):
            with self.subTest(source=source):
                self.assertEqual(self.errors(source), [])

    def test_only_migrations_have_an_alembic_revision_binding(self):
        source = "revision = 'beta_001'"
        self.assertEqual(self.errors(source, "backend/alembic/versions/initial.py"), [])
        self.assertTrue(self.errors(source, "backend/src/versions/initial.py"))
