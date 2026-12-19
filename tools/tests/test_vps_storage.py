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
        (scripts / "config.py").write_text("import sys\nprint(*sys.argv[1:], sep='\\n')\n")
        self.state = self.root / "knut-vandrar"
        self.state.mkdir()
        self.switch = self.state / f"{PROJECT}.routes-enabled"
        git = self.root / "git"
        git.write_text('#!/bin/sh\nif [ "$1" = rev-parse ]; then echo fixture; fi\n')
        git.chmod(0o700)

    def operation(self, environment="dev", service="postgres"):
        action = "pg_dump"
        if service == "backend":
            action = "inventory"
        result = subprocess.run(
            ["bash", "scripts/operation-endpoint.sh", environment, service, action],
            cwd=self.root,
            env={
                "PATH": f"{self.root}:{os.environ['PATH']}",
                "XDG_STATE_HOME": str(self.root),
            },
            text=True,
            capture_output=True,
            check=True,
        )
        args = result.stdout.splitlines()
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
