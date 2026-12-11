"""Exercise the local storage boundary using temporary host directories and synthetic metadata."""

import argparse
import json
import os
import shutil
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

from scripts import local_storage as storage


class StorageBindingTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.roots = {role: self.root / role for role in storage.ROLES}
        for path in self.roots.values():
            path.mkdir()
        for name, value in [(".nvmrc", "node-fixture"), (".python-version", "python-fixture")]:
            (self.root / name).write_text(value)
        (self.root / storage.WITNESS).mkdir()
        self.binding = {
            "owner": "synthetic-owner",
            "project": "synthetic-project",
            "checkout": str(self.root),
            "database": "testdb",
            "volumes": {role: "test_" + role for role in storage.VOLUMES},
            "tracks": str(self.roots["tracks"]),
            "recovery_set": None,
            "ready": True,
        }

    def write_override(self):
        (self.root / storage.OVERRIDE).write_text(
            json.dumps(storage.override(self.binding, self.root))
        )

    def test_validate_all_mounts_before_writing_any_ownership_marker(self):
        evidence = self.roots["tracks"] / "previous.gpx"
        evidence.write_bytes(b"preserved")
        with self.assertRaisesRegex(ValueError, "Nonempty unowned tracks"):
            storage.verify_stores(self.binding, self.roots, claim=True)
        self.assertEqual(evidence.read_bytes(), b"preserved")
        self.assertFalse(any((p / storage.MARKER).exists() for p in self.roots.values()))

    def test_role_ownership_survives_restart_and_rejects_shared_targets(self):
        storage.verify_stores(self.binding, self.roots, claim=True)
        storage.verify_stores(self.binding, self.roots)
        second = dict(self.binding, owner="other-owner")
        for role, path in self.roots.items():
            with self.subTest(role=role), self.assertRaisesRegex(ValueError, "another binding"):
                storage.verify_stores(second, {role: path}, claim=True)
        with self.assertRaisesRegex(ValueError, "another binding"):
            storage.verify_stores(self.binding, {"postgres": self.roots["gallery"]})

    def test_adoption_preserves_contents_and_interrupted_claim_is_retryable(self):
        self.binding["recovery_set"] = "synthetic-restore-evidence"
        pgdata = self.roots["postgres"] / "18/docker"
        (pgdata / "global").mkdir(parents=True)
        (pgdata / "PG_VERSION").write_text("18\n")
        (pgdata / "global/pg_control").write_bytes(b"synthetic metadata")
        for role, path in self.roots.items():
            (path / "evidence").write_text(role)
        # An interrupted claim has already written the first marker for this binding.
        storage.verify_stores(self.binding, {"postgres": self.roots["postgres"]}, claim=True)
        storage.verify_stores(self.binding, self.roots, claim=True)
        storage.verify_stores(self.binding, self.roots)
        for role, path in self.roots.items():
            self.assertEqual((path / "evidence").read_text(), role)

    def test_copy_does_not_inherit_checkout_identity(self):
        self.write_override()
        self.assertEqual(storage.binding_from(self.root), self.binding)
        other = self.root / "second"
        other.mkdir()
        (other / storage.WITNESS).mkdir()
        (other / storage.OVERRIDE).write_bytes((self.root / storage.OVERRIDE).read_bytes())
        with self.assertRaisesRegex(ValueError, "different checkout"):
            storage.binding_from(other)
        with self.assertRaisesRegex(ValueError, "different physical checkout"):
            storage.check_checkout(other / storage.WITNESS, self.root / storage.WITNESS)
        storage.check_checkout(self.root / storage.WITNESS, self.root / storage.WITNESS)

    def test_ready_setup_never_creates_volumes_or_replaces_a_missing_marker(self):
        (self.root / ".env").write_text("SHOULD_SURVIVE=yes\n")
        self.write_override()
        with ExitStack() as stack:
            stack.enter_context(patch.object(storage, "checked_config"))
            stack.enter_context(patch.object(storage, "live_mounts"))
            check = stack.enter_context(patch.object(storage, "check_volumes"))
            stack.enter_context(
                patch.object(
                    storage, "mounted_preflight", side_effect=ValueError("Unclaimed postgres store")
                )
            )
            with self.assertRaisesRegex(ValueError, "Unclaimed"):
                storage.setup(self.root, argparse.Namespace(new=False, verified_recovery_set=None))
        check.assert_called_once_with(self.binding)
        self.assertEqual((self.root / ".env").read_text(), "SHOULD_SURVIVE=yes\n")
        self.assertFalse(any((p / storage.MARKER).exists() for p in self.roots.values()))

    def test_foreign_named_volume_stops_before_creating_missing_volumes(self):
        with (
            patch.object(storage, "volume_details", side_effect=[None, {"Labels": {}}]),
            patch.object(storage, "run") as command,
            self.assertRaisesRegex(ValueError, "Unexpected owner"),
        ):
            storage.check_volumes(self.binding, initialize=True)
        command.assert_not_called()

    def test_aliased_local_driver_is_rejected(self):
        info = [
            {
                "Name": "owned-name",
                "Driver": "local",
                "Options": {"type": "none", "o": "bind", "device": "/other"},
            }
        ]
        with (
            patch.object(storage, "run", side_effect=["owned-name", json.dumps(info)]),
            self.assertRaisesRegex(ValueError, "aliased"),
        ):
            storage.volume_details("owned-name")

    def test_setup_refreshes_only_derived_runtime_pins(self):
        self.write_override()
        (self.root / ".nvmrc").write_text("new-node-pin")
        (self.root / ".python-version").write_text("new-python-pin")
        with self.assertRaisesRegex(ValueError, "runtime pins"):
            storage.binding_from(self.root)
        self.assertEqual(storage.binding_from(self.root, refresh_runtimes=True), self.binding)
        self.assertEqual(storage.binding_from(self.root), self.binding)

    def test_old_logical_database_fails_before_operator_exec(self):
        labels = {
            "com.docker.compose.project.working_dir": str(self.root),
            "com.docker.compose.service": "postgres",
        }
        mounts = [
            {
                "Destination": "/var/lib/postgresql",
                "Type": "volume",
                "Name": self.binding["volumes"]["postgres"],
            }
        ]
        responses = [
            "synthetic-container",
            json.dumps(labels),
            json.dumps(mounts),
            "POSTGRES_DB=another_database",
        ]
        with (
            patch.object(storage, "run", side_effect=responses),
            self.assertRaisesRegex(ValueError, "different PostgreSQL database"),
        ):
            storage.live_mounts(self.root, self.binding)

    def test_remote_engine_rejected_without_accessing_it(self):
        with (
            patch.dict(
                os.environ, {"DOCKER_HOST": "ssh://unreachable.invalid", "DOCKER_CONTEXT": ""}
            ),
            patch.object(storage, "run") as command,
            self.assertRaisesRegex(ValueError, "local Unix-socket"),
        ):
            storage.local_docker_context()
        command.assert_not_called()

    @unittest.skipUnless(
        shutil.which("docker"), "Docker Compose CLI required for configuration rendering"
    )
    def test_compose_uses_the_bound_stores_and_preflight_before_postgres(self):
        source = Path(__file__).resolve().parents[2]
        for name in ("docker-compose.yml", ".env.example", ".nvmrc", ".python-version"):
            shutil.copyfile(source / name, self.root / name)
        shutil.copyfile(self.root / ".env.example", self.root / ".env")
        self.binding.update(
            database="knut_vandrar", tracks=str(self.root / "backend/.media/tracks")
        )
        self.write_override()
        # The CLI resolves Compose YAML locally. A nonexistent socket prevents contacting an engine.
        environment = {
            "PATH": os.environ["PATH"],
            "DOCKER_HOST": "unix:///nonexistent-kv47-fixture.sock",
            "HOME": os.environ["HOME"],
        }
        with patch.dict(os.environ, environment, clear=True):
            config = storage.checked_config(self.root, self.binding)
        guard = config["services"]["storage-check"]
        self.assertEqual(
            config["services"]["postgres"]["depends_on"]["storage-check"]["condition"],
            "service_completed_successfully",
        )
        self.assertEqual(guard["environment"]["LOCAL_PROJECT"], self.binding["project"])
        self.assertEqual(
            {m["target"] for m in guard["volumes"] if m["target"].startswith("/stores/")},
            {"/stores/" + role for role in storage.ROLES},
        )
        self.assertTrue(all(m["read_only"] for m in guard["volumes"]))
