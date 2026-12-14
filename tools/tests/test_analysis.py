"""Verify review scope and coverage paths independently of a developer's checkout location."""

import io
import json
import subprocess
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

from scripts import analyze


class AnalysisTests(unittest.TestCase):
    def test_only_a_changed_block_is_reported_against_the_explicit_base(self):
        block = "\n".join(f"const value{i} = readValue({i})" for i in range(6)) + "\n"
        with tempfile.TemporaryDirectory() as work, patch.object(analyze, "ROOT", Path(work)):
            root = Path(work)
            subprocess.run(["git", "init", "--quiet"], cwd=root, check=True)
            for name in ("one.js", "two.js"):
                (root / name).write_text(block)
            subprocess.run(["git", "add", "."], cwd=root, check=True)
            subprocess.run(
                [
                    "git",
                    "-c",
                    "user.name=Fixture",
                    "-c",
                    "user.email=test@example.invalid",
                    "commit",
                    "-qm",
                    "Initial",
                ],
                cwd=root,
                check=True,
            )
            (root / "two.js").write_text(block + "\n" + block)
            lines = analyze.changed_lines("HEAD", "two.js")
            self.assertEqual(lines, set(range(7, 14)))
            output = io.StringIO()
            with redirect_stdout(output):
                analyze.duplicates(["one.js", "two.js"], {"two.js": lines})
            self.assertIn("one.js:1", output.getvalue())
            self.assertIn("two.js:8", output.getvalue())

    def test_coverage_uses_the_named_revision_and_selected_files(self):
        with tempfile.TemporaryDirectory() as work, patch.object(analyze, "ROOT", Path(work)):
            root = Path(work) / "coverage" / "named-revision"
            (root / "frontend").mkdir(parents=True)
            js = {
                "/previous/checkout/frontend/src/a.ts": {"lines": {"covered": 3, "total": 4}},
                "/previous/checkout/frontend/src/b.ts": {"lines": {"covered": 0, "total": 2}},
            }
            (root / "frontend" / "coverage-summary.json").write_text(json.dumps(js))
            py = {
                "files": {"src/reader.py": {"summary": {"covered_lines": 2, "num_statements": 3}}}
            }
            (root / "backend.json").write_text(json.dumps(py))
            self.assertIsNone(analyze.coverage("missing", "backend", None))
            self.assertEqual(
                analyze.coverage("named-revision", "backend", {"backend/src/reader.py"}), (2, 3)
            )
            self.assertEqual(
                analyze.coverage("named-revision", "frontend", {"frontend/src/a.ts"}), (3, 4)
            )
