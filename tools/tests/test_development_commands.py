"""Public development entry points work before any app settings, credentials or Docker."""

import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from scripts import frontend_check

ROOT = Path(__file__).resolve().parents[2]


class DevelopmentCommandTests(unittest.TestCase):
    def invoke(self, *args):
        env = {
            "PATH": os.environ["PATH"],
            "PYTHONPATH": str(ROOT / "backend/src"),
            "PYTHONDONTWRITEBYTECODE": "1",
        }
        with tempfile.TemporaryDirectory() as working:
            return subprocess.run(args, cwd=working, env=env, text=True, capture_output=True)

    def test_check_copy_keeps_hidden_source_and_excludes_environment_files(self):
        for path in ("src/.environment/layout.scss", "src/.envelope.ts", ".environment.css"):
            self.assertFalse(frontend_check.environment_path(Path(path)), path)

        for path in (".env", "src/.env.local", "src/.env.production", ".env.private/input.ts"):
            self.assertTrue(frontend_check.environment_path(Path(path)), path)

    def test_setup_targets_share_checks_and_pass_only_the_selected_mode(self):
        for target, command in (
            ("setup", "python3 scripts/local_storage.py setup"),
            ("setup-new", "python3 scripts/local_storage.py setup --new"),
        ):
            with self.subTest(target=target):
                result = self.invoke("make", "-n", "-C", ROOT, target, "FLAGS=--unexpected")
                self.assertEqual(result.returncode, 0, result.stderr)
                commands = [
                    line for line in result.stdout.splitlines() if line.startswith("python3")
                ]
                self.assertEqual(commands, ["python3 scripts/check_runtimes.py --docker", command])

    def test_host_tools_generate_editor_types_with_test_settings(self):
        result = self.invoke("make", "-n", "-C", ROOT, "host-tools")
        self.assertEqual(result.returncode, 0, result.stderr)
        command = "run test frontend-build -- npm --workspace frontend run typegen"
        self.assertIn(command, result.stdout)
        self.assertLess(result.stdout.index("npm ci"), result.stdout.index(command))
        package = json.loads((ROOT / "frontend/package.json").read_text())
        self.assertEqual(package["scripts"]["typegen"], "next typegen")

    def test_operator_help_and_invalid_command_without_setup(self):
        for command, expected in (
            (["operations.sh", "--help"], "media-backfill-gallery"),
            (["db-restore.sh", "--help"], "--reconcile"),
            (["media-sync.sh", "--help"], "--dry-run"),
            (["translations-retranslate.sh", "--help"], "--confirm-paid"),
        ):
            with self.subTest(command=command):
                result = self.invoke(ROOT / "scripts" / command[0], *command[1:])
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn(expected, result.stdout)
        for arguments in ([], ["unknown-operation"]):
            result = self.invoke(ROOT / "scripts/operations.sh", *arguments)
            self.assertEqual(result.returncode, 2)
            self.assertIn("usage:", result.stderr)
            self.assertNotIn("Traceback", result.stderr)

    def test_lifecycle_actions_through_bound_compose(self):
        with tempfile.TemporaryDirectory() as working:
            root = Path(working)
            (root / "Makefile").write_bytes((ROOT / "Makefile").read_bytes())
            scripts = root / "scripts"
            scripts.mkdir()
            wrapper = scripts / "compose.sh"
            wrapper.write_text('#!/bin/sh\nprintf "%s\\n" "$*"\n')
            wrapper.chmod(0o755)
            result = subprocess.run(
                ["make", "-s", "build", "up", "rebuild", "restart", "down"],
                cwd=root,
                capture_output=True,
                text=True,
                check=True,
            )
            self.assertEqual(
                result.stdout.splitlines(),
                [
                    "build",
                    "up --detach --wait",
                    "up --build --force-recreate --detach --wait",
                    "restart",
                    "down",
                ],
            )

    def test_domain_help_needs_only_standard_library(self):
        for domain, expected in (
            ("stages", "--dry-run"),
            ("overnights", "export"),
            ("translations", "--model"),
        ):
            with self.subTest(domain=domain):
                result = self.invoke(
                    sys.executable,
                    "-S",
                    "-m",
                    f"knut_vandrar_backend.{domain}.cli",
                    "--help",
                )
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn(expected, result.stdout)

    def test_logs_withhold_free_text_paths_queries_and_credentials(self):
        spec = importlib.util.spec_from_file_location("local_logs", ROOT / "scripts/local_logs.py")
        logs = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(logs)
        secret = "sample-value-only"
        message = f'INFO: 127.0.0.1:1234 - "GET /{secret}?token={secret} HTTP/1.1" 403 Forbidden'
        self.assertEqual(logs.event(message), "HTTP GET 403")
        self.assertEqual(logs.event(f"Application startup complete {secret}"), "API ready")
        self.assertIsNone(logs.event(secret))
