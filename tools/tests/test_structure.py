"""A metric requires a review decision. It never requires an automatic split."""

import hashlib
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from tools import check_policy, structure


class StructuralReviewTests(unittest.TestCase):
    def symbol(self, depth, path="routes.py", name="read", fingerprint="ast"):
        return {
            "path": path,
            "line": 10,
            "name": name,
            "fingerprint": fingerprint,
            "values": {"depth": depth},
        }

    def test_selects_crossings_and_growth_but_preserves_context(self):
        for old, new, required in [(3, 4, True), (4, 5, True), (4, 4, False), (6, 4, False)]:
            with self.subTest(old=old, new=new):
                findings = list(structure.compare([self.symbol(old)], [self.symbol(new)]))
                self.assertEqual(findings[0]["requiresReview"], required)
                self.assertEqual(findings[0]["before"], old)

        self.assertEqual(list(structure.compare([], [self.symbol(3)])), [])
        self.assertTrue(next(structure.compare([], [self.symbol(4)]))["requiresReview"])

    def test_unique_moves_keep_history_and_copies_do_not_share_it(self):
        old = self.symbol(5)
        moved = self.symbol(5, path="geometry.py")
        copied = self.symbol(5, path="copy.py")
        self.assertFalse(next(structure.compare([old], [moved]))["requiresReview"])
        results = list(structure.compare([old], [moved, copied]))
        self.assertTrue(all(row["requiresReview"] for row in results))
        ambiguous = next(structure.compare([old, copied], [moved]))
        self.assertTrue(ambiguous["requiresReview"])

    def test_repeated_names_cannot_take_history_based_on_source_order(self):
        old = self.symbol(5)
        added = self.symbol(4, fingerprint="different")
        delegate = self.symbol(1, fingerprint="delegate")
        for order in ([added, delegate], [delegate, added]):
            self.assertTrue(next(structure.compare([old], order))["requiresReview"])

        copy = self.symbol(5, path="new.py")
        results = list(structure.compare([old], [copy, old]))
        self.assertEqual([row["requiresReview"] for row in results], [True, False])

    def test_measures_nested_functions_and_continuations(self):
        source = """
def run(value):
    def nested(data):
        for point in data:
            if point:
                return point

    if value:
        return nested(value)
    elif value is None:
        return 0
"""
        data = structure.python_symbols(source, "sample.py")
        self.assertEqual(data[2]["values"]["depth"], 1)
        self.assertEqual(data[3]["values"]["depth"], 2)

        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            (folder / "ruff.py").write_text("raise RuntimeError()")
            (folder / "test.py").write_text(source)
            rows = list(structure.ruff_counts(folder, ["test.py"]))
            self.assertIn(("test.py", 3, "parameters", 1), rows)
            self.assertIn(("test.py", 3, "complexity", 3), rows)

    def test_exact_independent_decisions_required(self):
        report = {"base": "old", "head": "new", "findings": [{"id": "a", "requiresReview": True}]}
        decision = {
            "decision": "keep",
            "ids": ["a"],
            "reason": "one state machine",
            "evidence": "failure and retry exercised",
        }
        record = {"base": "old", "head": "new", "reviewer": "reviewer", "decisions": [decision]}
        structure.preflight(report, record)

        for change in (
            {"base": "other"},
            {"head": "stale"},
            {"reviewer": ""},
            {"decisions": []},
            {"decisions": [decision, decision]},
            {"decisions": [decision | {"decision": "revise"}]},
            {"decisions": [decision | {"reason": ""}]},
            {"decisions": [decision | {"ids": ["wrong"]}]},
        ):
            with self.subTest(change=change), self.assertRaises(ValueError):
                structure.preflight(report, record | change)

    def test_source_controls_distinguish_strings_and_directives(self):
        for path, code in (
            ("test.py", "x = 1  # noqa: F401"),
            ("test.pyi", "# ruff: noqa"),
            ("test.py", "# flake8: noqa: F401"),
            ("test.py", "# ruff : noqa: F401"),
            ("test.pyi", "# mypy : ignore-errors"),
            ("test.py", "POINTS=[   1 ]  # yapf: disable"),
            ("test.py", "# fmt : off"),
            ("test.pyi", "# type : ignore[assignment]"),
            ("test.py", "# isort: skip_file"),
            ("styles.scss", "/* stylelint-disable */"),
        ):
            with self.subTest(path=path):
                errors = list(check_policy.check_directives(path, code))
                self.assertIn(f"{path}:1:", errors[0])

        self.assertFalse(list(check_policy.check_directives("test.py", "example = '# noqa'")))
        self.assertFalse(
            list(check_policy.check_directives("test.py", "message = '# yapf: disable'"))
        )

    def test_configuration_replacement_and_nested_override_fail(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            subprocess.run(["git", "init", "--quiet"], check=True, cwd=root)
            (root / "tools").mkdir()
            rules = root / "ruff.toml"
            rules.write_text("preview = false\n")
            fingerprint = hashlib.sha256(rules.read_bytes()).hexdigest()
            (root / "tools/reviewed-policy.sha256").write_text(f"{fingerprint}  ruff.toml\n")
            self.assertFalse(list(check_policy.check(root)))

            for alias in ("GNUmakefile", "makefile"):
                override = root / alias
                override.write_text("include Makefile\\n")
                self.assertIn("takes precedence", next(check_policy.check(root)))
                override.unlink()

            for alias in ("pytest.ini", ".pytest.ini", "pytest.toml", ".pytest.toml"):
                override = root / alias
                override.write_text("[pytest]\ntestpaths = ignored")
                self.assertIn("Unexpected tool configuration", next(check_policy.check(root)))
                override.unlink()

            for alias in (
                "eslint-suppressions.json",
                "stylelint-suppressions.json",
                "package.yaml",
                "package.yml",
            ):
                override = root / "tools" / alias
                override.write_text("{}")
                self.assertIn("Unexpected tool configuration", next(check_policy.check(root)))
                override.unlink()

            rules.write_text("exclude = ['*.py']\n")
            (root / "tools/.ruff.toml").write_text("exclude = ['*.py']\n")
            self.assertEqual(len(list(check_policy.check(root))), 2)

            (root / "tools/.gitignore").write_text("*.tsx")
            (root / "tools/package.json").write_text('{"prettier": {"semi": true}}')
            self.assertEqual(len(list(check_policy.check(root))), 4)
            (root / "tools/reviewed-policy.sha256").write_text("")
            self.assertIn("Missing policy", next(check_policy.check(root)))

    def test_frontend_styles_must_reach_the_application_checks(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            subprocess.run(["git", "init", "--quiet"], check=True, cwd=root)
            (root / "tools").mkdir()
            source = root / "frontend/src/.environment/layout.scss"
            source.parent.mkdir(parents=True)
            source.touch()
            digest = hashlib.sha256(b"").hexdigest()
            (root / "tools/reviewed-policy.sha256").write_text(
                f"{digest}  frontend/src/.environment/layout.scss\n"
            )
            self.assertFalse(list(check_policy.check(root)))

            for name in ("public/theme.css", "scripts/_theme.scss", "src/layout.SCSS"):
                with self.subTest(name=name):
                    style = root / "frontend" / name
                    style.parent.mkdir(parents=True, exist_ok=True)
                    style.touch()
                    self.assertIn("frontend/src", next(check_policy.check(root)))
                    style.unlink()

    def test_stub_must_not_hide_a_checked_implementation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            subprocess.run(["git", "init", "--quiet"], check=True, cwd=root)
            (root / "tools").mkdir()
            (root / "backend/src").mkdir(parents=True)
            config = root / "backend/pyproject.toml"
            config.write_text('[tool.mypy]\nfiles = ["src"]\n')
            digest = hashlib.sha256(config.read_bytes()).hexdigest()
            (root / "tools/reviewed-policy.sha256").write_text(
                f"{digest}  backend/pyproject.toml\n"
            )
            stub = root / "backend/src/example.pyi"
            stub.write_text("count: int\n")
            (root / "tools/local.py").touch()
            (root / "tools/local.pyi").touch()
            self.assertFalse(list(check_policy.check(root)))

            implementation = stub.with_suffix(".py")
            implementation.write_text("count: int = 'oops'\n")
            self.assertIn("hides backend/src/example.py", next(check_policy.check(root)))
            stub.unlink()

            package = implementation.with_suffix("")
            package.mkdir()
            (package / "data.json").write_text("{}")
            self.assertFalse(list(check_policy.check(root)))
            for filename in ("__init__.py", "__init__.pyi"):
                with self.subTest(filename=filename):
                    initializer = package / filename
                    initializer.touch()
                    self.assertIn("hides backend/src/example.py", next(check_policy.check(root)))
                    initializer.unlink()

            nested = package / "submodule"
            nested.mkdir()
            for filename in ("extra.py", "extra.pyi"):
                with self.subTest(filename=filename):
                    module = nested / filename
                    module.touch()
                    self.assertIn("hides backend/src/example.py", next(check_policy.check(root)))
                    module.unlink()

            self.assertFalse(list(check_policy.check(root)))

            (nested / "linked").symlink_to(root / "tools", target_is_directory=True)
            self.assertIn("hides backend/src/example.py", next(check_policy.check(root)))

    def test_policy_rejects_a_linked_parent_before_reading_sources(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "project"
            root.mkdir()
            subprocess.run(["git", "init", "--quiet"], check=True, cwd=root)
            (root / "tools").mkdir()
            source = root / "src"
            source.mkdir()
            (source / "checked.py").touch()
            digest = hashlib.sha256(b"").hexdigest()
            (root / "tools/reviewed-policy.sha256").write_text(f"{digest}  src/checked.py\n")
            subprocess.run(["git", "add", "src"], check=True, cwd=root)
            self.assertFalse(list(check_policy.check(root)))

            outside = Path(tmp) / "other"
            source.rename(outside)
            source.symlink_to(outside, target_is_directory=True)
            messages = list(check_policy.check(root))
            self.assertTrue(any("Policy changed" in message for message in messages))
            self.assertTrue(any("symlink" in message for message in messages))

    def test_ruff_preserves_explicit_choices_and_geographic_loop(self):
        source = """
def outside(points):
    for point in points:
        if abs(point[1]) > 85:
            return True

    return False


def offset(track):
    if track:
        distance = track.start
    else:
        distance = 0

    return distance
"""
        command = [
            sys.executable,
            "-I",
            "-m",
            "ruff",
            "check",
            "--config",
            str(structure.ROOT / "backend/pyproject.toml"),
            "--stdin-filename",
            "example.py",
            "-",
        ]
        subprocess.run(command, input=source, text=True, check=True)
        result = subprocess.run(
            command,
            input="def example(value):\n    value = value\n",
            text=True,
            capture_output=True,
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("PLW0127", result.stdout)
