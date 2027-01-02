"""Verify deployment and operation arguments without a Docker daemon or credentials."""

import fcntl
import json
import os
import signal
import subprocess
import tempfile
import time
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
        for script in ("vps-compose.sh", "operation-endpoint.sh", "deploy.sh"):
            (scripts / script).write_bytes((ROOT / "scripts" / script).read_bytes())

        # Stop at the configuration boundary, before any lookup or external call.
        (scripts / "config.py").write_text(
            "import os, sys\n"
            "from pathlib import Path\n"
            "if os.environ.get('FIXTURE_AUTOMATION') == 'yes':\n"
            "    exec(Path('automation.py').read_text())\n"
            "elif sys.argv[-4:] == ['ps', '--quiet', 'backend', 'translation-worker']:\n"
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

    def operation_args(
        self, environment, service, action, *options, running_services="", automation=False
    ):
        command = self.operation_command(environment, service, action, *options)
        result = subprocess.run(
            command,
            cwd=self.root,
            env=self.fixture_environment(automation, running_services),
            text=True,
            capture_output=True,
            check=True,
        )

        return result.stdout.splitlines()

    def operation_command(self, environment, service, action, *options):
        launcher = ["bash", "scripts/operation-endpoint.sh"]
        if service in ("restore-backend", "restrict-staging", "sanitize-restore"):
            script = (ROOT / "scripts/operation-endpoint.sh").read_text()
            launcher = ["bash", "-c", script, "operation-endpoint.sh"]

        return [*launcher, environment, service, action, *options]

    def fixture_environment(self, automation, running_services=""):
        enabled = "no"
        if automation:
            enabled = "yes"

        return {
            "PATH": f"{self.root}:{os.environ['PATH']}",
            "XDG_STATE_HOME": str(self.root),
            "FIXTURE_RUNNING_SERVICES": running_services,
            "FIXTURE_AUTOMATION": enabled,
        }

    def operation(self, environment="dev", service="postgres"):
        action = "pg_dump"
        if service == "backend":
            action = "inventory"
        args = self.operation_args(environment, service, action)
        self.assertIn("exec", args)
        boundary = args.index("exec")
        self.assertEqual(args[boundary : boundary + 3], ["exec", "-T", service])

        return args[:boundary]

    def test_postgres_requires_a_separate_accepted_store_per_project(self):
        config = yaml.safe_load((ROOT / "docker-compose.vps.yml").read_text())
        postgres = config["services"]["postgres"]
        local = yaml.safe_load((ROOT / "docker-compose.yml").read_text())
        self.assertEqual(postgres["image"], local["services"]["postgres"]["image"])
        self.assertEqual(postgres["volumes"], ["postgres_data_v19:/var/lib/postgresql"])
        self.assertEqual(
            config["volumes"]["postgres_data_v19"],
            {"external": True, "name": "${COMPOSE_PROJECT_NAME:?}_postgres_data_v19"},
        )
        self.assertIn("${COMPOSE_PROJECT_NAME:?}-accepted", postgres["healthcheck"]["test"][1])

    def test_external_volumes_are_bound_to_the_new_project(self):
        config = yaml.safe_load((ROOT / "docker-compose.vps.dev.yml").read_text())
        expected = {
            volume: {"external": True, "name": f"{PROJECT}_{volume}"}
            for volume in ("gallery_media", "admin_sessions")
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
            "identity",
            "fixture",
        ]
        self.assertEqual(self.operation_args("dev", "restore-backend", "identity"), expected)
        prod = self.operation_args("prod", "restore-backend", "identity")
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

    def automation_fixture(self, *services):
        (self.root / "running").write_text("\n".join(services))
        (self.root / "automation.py").write_text(
            """import fcntl, json, time
args = sys.argv[1:]
if 'ps' in args:
    ids = {'backend': 'a' * 64, 'translation-worker': 'b' * 64}
    for service in Path('running').read_text().splitlines():
        if service in args[args.index('ps') + 1:]:
            print(ids[service])
elif 'restore-schema' in args:
    print(json.dumps({'database': 'fixture', 'restore_protocol': 3}))
elif 'cutover-quiesced' in args:
    with Path('events').open('a') as log:
        log.write('cutover\\n')
    while Path('hold-switch').exists():
        time.sleep(0.05)
    if Path('failed-switch').exists():
        raise SystemExit(1)
    print(json.dumps({'integrity': {'valid': [], 'missing': [], 'corrupt': []}, 'rollback_protection': 'fixture'}))
elif 'restore-reconcile' in args:
    state = Path('reconcile-status')
    status = state.read_text() if state.exists() else 'before-cutover'
    print(json.dumps({'status': status, 'cutover_in_progress': False}))
elif 'restore-rotate' in args:
    environment, operation, database, state_mount = args[-4:]
    assert database == 'fixture' and operation == 'a' * 24
    source, destination, mode = args[args.index('--volume') + 1].rsplit(':', 2)
    assert Path(source).resolve() == (Path.cwd() / 'knut-vandrar').resolve()
    assert destination == state_mount and mode == 'ro'
    with Path(f'knut-vandrar/{environment}.lock').open('rb') as lease:
        fcntl.flock(lease, fcntl.LOCK_EX | fcntl.LOCK_NB)
        assert not Path(f'knut-vandrar/{environment}.restore').exists()
        with Path('events').open('a') as log:
            log.write(f'rotate {environment}\\n')
        while Path('hold-rotation').exists():
            time.sleep(0.05)
        warning = 'fixture retirement refused' if Path('rotation-warning').exists() else None
        if warning:
            print('KV_OPERATION_EVENT ' + json.dumps({'notice': warning}), file=sys.stderr)
        print(json.dumps({'retired': [], 'warning': warning}))
else:
    raise SystemExit(2)
"""
        )
        docker = self.root / "docker"
        docker.write_text(
            """#!/usr/bin/env python3
import sys
from pathlib import Path
action = sys.argv[1]
ids = {'a' * 64: 'backend', 'b' * 64: 'translation-worker'}
if action == 'ps':
    assert sys.argv[2:] == ['--all', '--quiet', '--filter', 'label=org.knut-vandrar.restore-operation=' + 'a' * 24]
    if Path('restore-helper-running').exists():
        print('f' * 12)
elif action == 'inspect':
    assert ids[sys.argv[-1]] in Path('running').read_text().splitlines()
    if Path('flapping-worker').exists():
        count = Path('startup-polls')
        restarts = int(count.read_text()) if count.exists() else 0
        count.write_text(str(restarts + 1))
        print(f'running {restarts} none')
    else:
        print('running 0 healthy')
else:
    assert action in ('start', 'stop')
    if action == 'start' and Path('failed-restart').exists():
        raise SystemExit(1)
    running = set(Path('running').read_text().splitlines())
    for cid in sys.argv[2:]:
        if action == 'start':
            running.add(ids[cid])
        else:
            running.discard(ids[cid])
        with Path('events').open('a') as log:
            log.write(action + ' ' + ids[cid] + '\\n')
    Path('running').write_text('\\n'.join(sorted(running)))
"""
        )
        docker.chmod(0o700)
        lock = self.root / "flock"
        lock.write_text(
            """#!/usr/bin/env python3
import fcntl, sys
kind = fcntl.LOCK_SH if '-s' in sys.argv else fcntl.LOCK_EX
try:
    fcntl.flock(int(sys.argv[-1]), kind | fcntl.LOCK_NB)
except BlockingIOError:
    raise SystemExit(1)
"""
        )
        lock.chmod(0o700)

    def cutover(self, environment, reopen):
        return self.operation_args(
            environment,
            "restore-backend",
            "cutover",
            "a" * 24,
            "fixture",
            reopen,
            "3",
            automation=True,
        )

    def test_worker_only_restart_uses_exact_container_without_compose_start(self):
        self.automation_fixture("translation-worker")
        response = yaml.safe_load(self.cutover("dev", "sanitized")[0])
        self.assertEqual(response["services"], "restarted")
        self.assertEqual((self.root / "running").read_text(), "translation-worker")
        self.assertEqual(
            (self.root / "events").read_text().splitlines(),
            ["stop translation-worker", "cutover", "start translation-worker", "rotate dev"],
        )

    def test_same_environment_recovery_leaves_api_and_paid_worker_offline(self):
        self.automation_fixture("backend", "translation-worker")
        response = yaml.safe_load(self.cutover("dev", "recovery")[0])
        self.assertEqual(response["services"], "stopped")
        self.assertTrue(response["maintenance_hold"])
        self.assertEqual((self.root / "running").read_text(), "")
        self.assertEqual(
            (self.root / "events").read_text().splitlines(),
            ["stop backend", "stop translation-worker", "cutover"],
        )
        self.assert_deploy_held("dev")

    def assert_deploy_held(self, environment):
        result = subprocess.run(
            ["bash", "scripts/deploy.sh", environment, "a" * 40],
            cwd=self.root,
            env=self.fixture_environment(True),
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("maintenance hold requires owner reconciliation", result.stderr)

    def test_known_rollback_restarts_prior_containers_even_for_same_environment(self):
        self.automation_fixture("backend")
        (self.root / "failed-switch").touch()
        with self.assertRaises(subprocess.CalledProcessError) as error:
            self.cutover("dev", "recovery")
        self.assertIn("original database is active", error.exception.stderr)
        self.assertEqual((self.root / "running").read_text(), "backend")
        self.assertEqual(
            (self.root / "events").read_text().splitlines(),
            ["stop backend", "cutover", "start backend"],
        )

    def test_restart_failure_keeps_verified_database_result(self):
        self.automation_fixture("backend")
        (self.root / "failed-restart").touch()
        response = yaml.safe_load(self.cutover("dev", "sanitized")[0])
        self.assertEqual(response["services"], "restart-failed")
        self.assertEqual(response["rollback_protection"], "fixture")
        self.assertTrue(response["maintenance_hold"])

    def test_worker_restart_loop_is_not_reported_as_healthy(self):
        self.automation_fixture("translation-worker")
        (self.root / "flapping-worker").touch()
        response = yaml.safe_load(self.cutover("dev", "sanitized")[0])
        self.assertEqual(response["services"], "restart-failed")
        self.assertTrue(response["maintenance_hold"])
        self.assert_deploy_held("dev")

    def test_prod_rechecks_services_before_dispatch_and_respects_deployment_lock(self):
        self.automation_fixture()
        self.operation_args("prod", "restore-backend", "check-maintenance", automation=True)
        (self.root / "running").write_text("backend")
        with self.assertRaises(subprocess.CalledProcessError) as error:
            self.cutover("prod", "recovery")
        self.assertIn("Stop the destination backend", error.exception.stderr)
        self.assertFalse((self.root / "events").exists())

        for environment in ("dev", "prod"):
            with (self.state / f"{environment}.lock").open("w") as lease:
                fcntl.flock(lease, fcntl.LOCK_EX)
                with self.assertRaises(subprocess.CalledProcessError) as error:
                    self.cutover(environment, "sanitized")
                self.assertIn("deployment or restore is already running", error.exception.stderr)
                self.assertFalse((self.root / "events").exists())

    def test_restore_finish_rotates_only_after_verified_hold_release(self):
        self.automation_fixture()
        for environment, status in (("dev", "before-cutover"), ("prod", "verified")):
            hold = self.state / f"{environment}.restore"
            hold.write_text(
                json.dumps(
                    {
                        "operation": "a" * 24,
                        "database": "fixture",
                        "mode": "recovery",
                        "containers": [],
                    }
                )
            )
            reconcile_status = self.root / "reconcile-status"
            reconcile_status.write_text("unknown")
            finish = (environment, "restore-backend", "restore-finish")
            with (self.state / f"{environment}.lock").open("w") as lease:
                fcntl.flock(lease, fcntl.LOCK_SH)
                with self.assertRaises(subprocess.CalledProcessError) as error:
                    self.operation_args(*finish, automation=True)
                self.assertIn("deployment or restore is already running", error.exception.stderr)
            helper = self.root / "restore-helper-running"
            helper.touch()
            with self.assertRaises(subprocess.CalledProcessError):
                self.operation_args(*finish, automation=True)
            self.assertTrue(hold.exists())
            self.assertFalse((self.root / "events").exists())
            helper.unlink()
            with self.assertRaises(subprocess.CalledProcessError) as error:
                self.operation_args(*finish, automation=True)
            self.assertIn("unresolved", error.exception.stderr)
            self.assertTrue(hold.exists())

            reconcile_status.write_text(status)
            self.operation_args(*finish, automation=True)
            self.assertFalse(hold.exists())

        self.assertEqual((self.root / "events").read_text().splitlines(), ["rotate prod"])

    def test_rotation_warning_preserves_successful_restore_result(self):
        self.automation_fixture()
        (self.root / "rotation-warning").touch()
        result = subprocess.run(
            self.operation_command(
                "dev", "restore-backend", "cutover", "a" * 24, "fixture", "sanitized", "3"
            ),
            cwd=self.root,
            env=self.fixture_environment(True),
            capture_output=True,
            text=True,
            check=True,
        )
        self.assertIn("fixture retirement refused", result.stderr)
        self.assertFalse(json.loads(result.stdout)["maintenance_hold"])

    def test_rotation_helper_keeps_lock_after_launcher_exits(self):
        self.automation_fixture()
        pause = self.root / "hold-rotation"
        pause.touch()
        command = self.operation_command(
            "dev", "restore-backend", "cutover", "a" * 24, "fixture", "sanitized", "3"
        )
        with subprocess.Popen(
            command,
            cwd=self.root,
            env=self.fixture_environment(True),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        ) as process:
            try:
                events = self.root / "events"
                deadline = time.monotonic() + 10
                while not events.exists() or "rotate dev" not in events.read_text():
                    self.assertIsNone(process.poll())
                    self.assertLess(time.monotonic(), deadline)
                    time.sleep(0.05)

                # Stop the launcher alone. The fixture models the daemon-owned helper surviving.
                process.kill()
                process.wait(timeout=10)
                with self.assertRaises(subprocess.CalledProcessError) as error:
                    self.cutover("dev", "sanitized")
                self.assertIn("deployment or restore is already running", error.exception.stderr)
            finally:
                pause.unlink()
                if process.poll() is None:
                    process.kill()

        with (self.state / "dev.lock").open("rb") as lease:
            deadline = time.monotonic() + 10
            while True:
                try:
                    fcntl.flock(lease, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    self.assertLess(time.monotonic(), deadline)
                    time.sleep(0.05)
                else:
                    break

    def test_interrupted_destination_cannot_restart_without_its_lock(self):
        self.automation_fixture("backend")
        (self.root / "hold-switch").touch()
        command = self.operation_command(
            "dev", "restore-backend", "cutover", "a" * 24, "fixture", "sanitized", "3"
        )
        with subprocess.Popen(
            command,
            cwd=self.root,
            env=self.fixture_environment(True),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
        ) as process:
            try:
                events = self.root / "events"
                deadline = time.monotonic() + 10
                while not events.exists() or "cutover" not in events.read_text():
                    self.assertIsNone(process.poll())
                    self.assertLess(time.monotonic(), deadline)
                    time.sleep(0.05)

                with self.assertRaises(subprocess.CalledProcessError) as error:
                    self.cutover("dev", "sanitized")
                self.assertIn("deployment or restore is already running", error.exception.stderr)
            finally:
                os.killpg(process.pid, signal.SIGTERM)
                process.wait(timeout=10)

        with (self.state / "dev.lock").open("w") as new_owner:
            # The launcher can exit before a terminating child closes its inherited descriptor.
            deadline = time.monotonic() + 10
            while True:
                try:
                    fcntl.flock(new_owner, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    self.assertLess(
                        time.monotonic(), deadline, "interrupted launcher held the lock"
                    )
                    time.sleep(0.05)
                else:
                    break
        record = yaml.safe_load((self.state / "dev.restore").read_text())
        self.assertEqual(record["operation"], "a" * 24)
        self.assertEqual(record["containers"], ["a" * 64])
        with self.assertRaises(subprocess.CalledProcessError) as error:
            self.cutover("dev", "sanitized")
        self.assertIn("maintenance hold needs owner reconciliation", error.exception.stderr)
        self.assert_deploy_held("dev")
        self.assertEqual(events.read_text().splitlines(), ["stop backend", "cutover"])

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
