"""Verify deployment and operation arguments without a Docker daemon or credentials."""

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
PROJECT = "knut-vandrar-dev-beta-001"
DEV_FILES = ["-f", "docker-compose.vps.yml", "-f", "docker-compose.vps.dev.yml"]
ROUTES = ["-f", "docker-compose.vps.dev.routes.yml"]


class DevelopmentStorage(unittest.TestCase):
    def setUp(self):
        private = tempfile.TemporaryDirectory()
        self.addCleanup(private.cleanup)
        self.root = Path(private.name)
        scripts = self.root / "scripts"
        scripts.mkdir()
        for script in ("vps-compose.sh", "operation-endpoint.sh"):
            (scripts / script).write_bytes((ROOT / "scripts" / script).read_bytes())

        # Stop at the configuration boundary, before any lookup or external call.
        (scripts / "config.py").write_text(
            "import os, sys\n"
            "if sys.argv[-4:] == ['ps', '--quiet', 'backend', 'translation-worker']:\n"
            "    print(os.environ.get('FIXTURE_RUNNING_SERVICES', ''), end='')\n"
            "else:\n"
            "    print(*sys.argv[1:], sep='\\n')\n"
        )
        self.state = self.root / "knut-vandrar"
        self.state.mkdir()
        self.switch = self.state / f"{PROJECT}.routes-enabled"
        git = self.root / "git"
        git.write_text('#!/bin/sh\nif [ "$1" = rev-parse ]; then echo fixture; fi\n')
        git.chmod(0o700)

    def operation_args(self, environment, service, action, *options, running_services=""):
        launcher = ["bash", "scripts/operation-endpoint.sh"]
        if service in ("restore-backend", "sanitize-restore"):
            script = (ROOT / "scripts/operation-endpoint.sh").read_text()
            launcher = ["bash", "-c", script, "operation-endpoint.sh"]
        result = subprocess.run(
            [*launcher, environment, service, action, *options],
            cwd=self.root,
            env={
                "PATH": f"{self.root}:{os.environ['PATH']}",
                "XDG_STATE_HOME": str(self.root),
                "FIXTURE_RUNNING_SERVICES": running_services,
            },
            text=True,
            capture_output=True,
            check=True,
        )

        return result.stdout.splitlines()

    def operation(self, environment="dev", service="postgres"):
        action = "pg_dump"
        if service == "backend":
            action = "inventory"
        args = self.operation_args(environment, service, action)
        self.assertIn("exec", args)
        boundary = args.index("exec")
        self.assertEqual(args[boundary : boundary + 3], ["exec", "-T", service])

        return args[:boundary]

    def test_external_volumes_are_bound_to_the_new_project(self):
        config = yaml.safe_load((ROOT / "docker-compose.vps.dev.yml").read_text())
        expected = {
            volume: {"external": True, "name": f"{PROJECT}_{volume}"}
            for volume in ("postgres_data", "gallery_media", "admin_sessions")
        }
        self.assertEqual(config["volumes"], expected)
        for service in ("backend", "frontend"):
            self.assertIn("traefik.enable=false", config["services"][service]["labels"])
        routes = yaml.safe_load((ROOT / ROUTES[1]).read_text())
        self.assertEqual(
            routes,
            {
                "services": {
                    s: {"labels": {"traefik.enable": "true"}} for s in ("backend", "frontend")
                }
            },
        )

    def test_data_operations_use_the_deployment_project_with_or_without_routing(self):
        expected = [
            "run",
            "development",
            "compose",
            "--",
            "docker",
            "compose",
            "--profile",
            "translations",
            "--project-name",
            PROJECT,
            *DEV_FILES,
        ]
        (self.state / "knut-vandrar-dev.routes-enabled").touch()
        self.assertEqual(self.operation(), expected)
        self.assertEqual(self.operation(service="backend"), expected)
        self.switch.symlink_to(self.state / "knut-vandrar-dev.routes-enabled")
        self.assertEqual(self.operation(), expected)
        self.switch.unlink()
        self.switch.touch()
        self.assertEqual(self.operation(), expected + ROUTES)
        self.assertEqual(self.operation(service="backend"), expected + ROUTES)

    def test_dev_restore_helper_is_isolated_from_live_services(self):
        self.switch.touch()
        expected = [
            *self.operation(),
            "run",
            "--rm",
            "--no-deps",
            "--pull",
            "never",
            "--label",
            "traefik.enable=false",
            "-T",
            "backend",
            "python",
            "-m",
            "knut_vandrar_backend.media.endpoint",
            "cutover",
            "fixture",
        ]
        self.assertEqual(self.operation_args("dev", "restore-backend", "cutover"), expected)
        prod = self.operation_args("prod", "restore-backend", "cutover")
        self.assertIn("knut-vandrar-prod", prod)
        self.assertEqual(prod[prod.index("run", 1) :], expected[expected.index("run", 1) :])
        with self.assertRaises(subprocess.CalledProcessError):
            self.operation_args("dev", "restore-backend", "cleanup-apply")

    def test_dev_restore_requires_backend_and_worker_to_be_stopped(self):
        self.assertEqual(self.operation_args("dev", "restore-backend", "check-maintenance"), [])
        with self.assertRaises(subprocess.CalledProcessError) as error:
            self.operation_args(
                "dev", "restore-backend", "check-maintenance", running_services="abc"
            )
        self.assertIn("Stop the destination backend and translation worker", error.exception.stderr)

    def test_restore_cleanup_only_runs_against_staging_database(self):
        staging = "kv_restore_" + "a" * 24
        schema = "beta_008_hiking_locality"
        args = self.operation_args("dev", "sanitize-restore", staging, schema)
        self.assertIn(PROJECT, args)
        self.assertEqual(args[-3:], ["operation-sanitize", staging, schema])
        self.assertIn('psql -X -v ON_ERROR_STOP=1 --dbname="$1"', "\n".join(args))
        with self.assertRaises(subprocess.CalledProcessError):
            self.operation_args("dev", "sanitize-restore", "knut_vandrar_dev", schema)

    def test_no_development_override_leaks_into_other_targets(self):
        self.switch.touch()
        self.assertEqual(
            self.operation("prod"),
            [
                "run",
                "production",
                "compose",
                "--",
                "docker",
                "compose",
                "--profile",
                "translations",
                "--project-name",
                "knut-vandrar-prod",
                "-f",
                "docker-compose.vps.yml",
                "-f",
                "docker-compose.vps.prod.yml",
            ],
        )
        with self.assertRaises(subprocess.CalledProcessError):
            self.operation("unknown")
