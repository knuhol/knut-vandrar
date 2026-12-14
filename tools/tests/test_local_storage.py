"""Exercise the local storage boundary using temporary host directories and synthetic metadata."""

import argparse
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

from scripts import bootstrap_tool
from scripts import config as runtime_config
from scripts import local_storage as storage


def inspected_mount(target, kind, source):
    mount = {"Destination": target, "Type": kind}
    if kind == "volume":
        mount["Name"] = source
    else:
        mount["Source"] = source

    return mount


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
        (pgdata / "global/pg_control").write_bytes(bytes(8192))
        for role, path in self.roots.items():
            (path / "evidence").write_text(role)
        # An interrupted claim has already written the first marker for this binding.
        storage.verify_stores(self.binding, {"postgres": self.roots["postgres"]}, claim=True)
        storage.verify_stores(self.binding, self.roots, claim=True)
        storage.verify_stores(self.binding, self.roots)
        for role, path in self.roots.items():
            self.assertEqual((path / "evidence").read_text(), role)

    def test_interrupted_marker_publication_keeps_canonical_path_absent_and_retries(self):
        role = "tracks"
        directory = self.roots[role]
        marker = directory / storage.MARKER

        def interrupt(staged, destination):
            self.assertEqual(Path(staged).read_text(), storage.marker_value(self.binding, role))
            self.assertEqual(destination, marker)
            raise InterruptedError()

        with patch.object(os, "link", side_effect=interrupt), self.assertRaises(InterruptedError):
            storage.verify_stores(self.binding, {role: directory}, claim=True)

        self.assertFalse(marker.exists())
        # A SIGKILL before the link can also leave partial bytes in the private staging directory.
        staging = next(directory.iterdir())
        (staging / "interrupted").write_bytes(b"partial")
        storage.verify_stores(self.binding, {role: directory}, claim=True)
        self.assertEqual(marker.read_text(), storage.marker_value(self.binding, role))

    def test_adoption_requires_cluster_at_the_original_supported_path(self):
        self.binding["recovery_set"] = "reviewed"
        postgres = self.roots["postgres"]
        for version, location, size in [
            ("17", "17/docker", 8192),
            ("17", "18/docker", 8192),
            ("18", ".", 8192),
            ("18", "18/docker", 0),
        ]:
            with (
                self.subTest(version=version, location=location, size=size),
                tempfile.TemporaryDirectory(dir=postgres) as fixture,
            ):
                root = Path(fixture)
                data = root / location
                (data / "global").mkdir(parents=True)
                (data / "PG_VERSION").write_text(version + "\n")
                (data / "global/pg_control").write_bytes(bytes(size))
                with self.assertRaisesRegex(ValueError, "original PostgreSQL 18"):
                    storage.verify_stores(
                        self.binding, {**self.roots, "postgres": root}, claim=True
                    )

                self.assertFalse((root / storage.MARKER).exists())

    def test_legacy_control_must_be_readable_and_cleanly_stopped(self):
        good = "Database cluster state:               shut down"
        for code, output, error, accepted in [
            (0, good, "", True),
            (0, good, "pg_controldata: warning: calculated CRC differs", False),
            (0, "Database cluster state: in production", "", False),
            (1, "", "missing file", False),
        ]:
            with (
                self.subTest(output=output, error=error),
                patch.object(
                    subprocess,
                    "run",
                    return_value=subprocess.CompletedProcess([], code, output, error),
                ) as check,
            ):
                if accepted:
                    storage.check_legacy_cluster("fixture-image", "fixture-volume")
                else:
                    with self.assertRaisesRegex(ValueError, "separately verified target"):
                        storage.check_legacy_cluster("fixture-image", "fixture-volume")

                self.assertIn(
                    "type=volume,source=fixture-volume,target=/var/lib/postgresql,readonly,volume-nocopy",
                    check.call_args.args[0],
                )

    def test_adoption_requires_original_stopped_containers_and_application_paths(self):
        # Responses mimic only the narrow, secret-free Docker inspect selectors used by the guard.
        root = str(self.root)

        def mounts(*entries):
            return (
                json.dumps(
                    [inspected_mount(target, kind, source) for target, kind, source in entries]
                )
                + "\nnull\nnull"
            )

        def labels(service):
            return json.dumps(
                {
                    "com.docker.compose.project.working_dir": root,
                    "com.docker.compose.service": service,
                    "com.docker.compose.oneoff": "False",
                }
            )

        postgres = [
            labels("postgres"),
            mounts(("/var/lib/postgresql", "volume", "test_postgres")),
            "POSTGRES_DB=testdb",
            "exited",
            "confirmed",
        ]
        backend = [
            labels("backend"),
            mounts(
                ("/media", "volume", "test_gallery"),
                ("/media/tracks", "bind", self.binding["tracks"]),
            ),
            "POSTGRES_DATABASE=testdb",
            "local-host",
            "exited",
        ]
        frontend = [
            labels("frontend"),
            mounts(
                ("/admin-data", "volume", "test_sessions"), ("/app", "bind", root + "/frontend")
            ),
            "exited",
            "/app session",
        ]
        valid = ["db\napi\nweb", *postgres, *backend, *frontend]
        for responses, message in [
            ([""], "original stopped"),
            (["db\napi", *postgres, *backend], "original stopped"),
            ([*valid[:-1], "/app session other-preview"], "Original admin session"),
            ([*valid[:-2], "running"], "original stopped frontend"),
            (["db", *postgres[:-1], ""], "18/docker"),
            (["api", *backend[:3], "url-override"], "bound local PostgreSQL service"),
        ]:
            with (
                patch.object(storage, "run", side_effect=responses),
                self.assertRaisesRegex(ValueError, message),
            ):
                storage.live_mounts(self.root, self.binding, adopting=True)

        with patch.object(storage, "run", side_effect=valid):
            storage.live_mounts(self.root, self.binding, adopting=True)

    def test_adoption_cannot_create_a_missing_established_preview(self):
        (self.root / ".env").touch()
        with (
            patch.object(storage, "compose", return_value="{}"),
            patch.object(storage, "host_targets", return_value=(self.binding["tracks"], "testdb")),
            patch.object(storage, "volume_details", return_value={"Name": "fixture"}),
            patch.object(storage, "live_mounts") as inspect,
            self.assertRaisesRegex(ValueError, "Both established tracks and preview"),
        ):
            storage.setup(
                self.root, argparse.Namespace(new=False, verified_recovery_set="reviewed")
            )

        inspect.assert_not_called()
        self.assertFalse((self.root / storage.OVERRIDE).exists())
        self.assertFalse((self.root / "frontend/.preview").exists())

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

    def test_new_resumes_the_same_fresh_stores_after_an_interrupted_claim(self):
        args = argparse.Namespace(new=True, verified_recovery_set=None)
        tracks = self.roots["tracks"]
        services = {"services": {"storage-check": {"image": "synthetic"}}}
        with ExitStack() as stack:
            stack.enter_context(patch.object(storage, "compose", return_value="{}"))
            stack.enter_context(
                patch.object(storage, "host_targets", return_value=(str(tracks), "testdb"))
            )
            stack.enter_context(patch.object(storage, "checked_config", return_value=services))
            stack.enter_context(patch.object(storage, "check_host_isolation"))
            stack.enter_context(patch.object(storage, "live_mounts"))
            volumes = stack.enter_context(patch.object(storage, "check_volumes"))
            preflight = stack.enter_context(patch.object(storage, "mounted_preflight"))
            claim = stack.enter_context(
                patch.object(storage.subprocess, "run", side_effect=[OSError("interrupted"), None])
            )
            with self.assertRaisesRegex(OSError, "interrupted"):
                storage.setup(self.root, args)

            pending = storage.binding_from(self.root, ready=False)
            self.assertFalse(pending["ready"])
            self.assertTrue(pending["project"].startswith("kv-local-"))
            self.assertTrue(
                all(name.startswith(pending["project"]) for name in pending["volumes"].values())
            )
            storage.setup(self.root, args)
            ready = storage.binding_from(self.root)
            self.assertEqual(ready, {**pending, "ready": True})
            storage.setup(self.root, args)
            self.assertEqual(storage.binding_from(self.root), ready)
            self.assertEqual(claim.call_count, 2)
            volumes.assert_called_with(ready)
            preflight.assert_called_once_with(self.root)

    def test_new_refuses_before_refreshing_an_established_checkout(self):
        self.binding["recovery_set"] = "verified-fixture"
        self.write_override()
        override = self.root / storage.OVERRIDE
        original = override.read_bytes()
        services = self.root / runtime_config.LOCAL_SERVICES
        services.write_bytes(b"existing service configuration")
        script = self.root / "scripts/local_storage.py"
        script.parent.mkdir()
        script.touch()

        for pin in ("node-fixture", "new-node-pin"):
            (self.root / ".nvmrc").write_text(pin)
            with (
                self.subTest(pin=pin),
                patch.object(storage, "__file__", str(script)),
                patch.object(sys, "argv", [str(script), "setup", "--new"]),
                patch.dict(sys.modules, {"config": runtime_config}),
                patch.object(storage, "local_docker_context"),
                patch.object(storage, "run") as docker,
                patch.object(runtime_config, "prepare_local") as prepare,
            ):
                with self.assertRaisesRegex(ValueError, "already bound to established storage"):
                    storage.main()

                self.assertEqual(override.read_bytes(), original)
                self.assertEqual(services.read_bytes(), b"existing service configuration")
                self.assertFalse((self.root / ".env").exists())
                prepare.assert_not_called()
                docker.assert_not_called()

    def test_new_rejects_an_established_binding_before_claiming_storage(self):
        self.binding["recovery_set"] = "verified-fixture"
        self.write_override()
        original = (self.root / storage.OVERRIDE).read_bytes()
        with (
            patch.object(storage, "check_volumes") as volumes,
            patch.object(storage, "run") as run,
            self.assertRaisesRegex(ValueError, "already bound to established storage"),
        ):
            storage.setup(self.root, argparse.Namespace(new=True, verified_recovery_set=None))

        volumes.assert_not_called()
        run.assert_not_called()
        self.assertEqual((self.root / storage.OVERRIDE).read_bytes(), original)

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
            json.dumps(mounts) + "\nnull\nnull",
            "POSTGRES_DB=another_database",
        ]
        with (
            patch.object(storage, "run", side_effect=responses),
            self.assertRaisesRegex(ValueError, "different PostgreSQL database"),
        ):
            storage.live_mounts(self.root, self.binding)

    def test_operator_and_adoption_reject_mounts_masking_any_protected_subtree(self):
        protected = storage.persistent_mounts(
            self.root, self.binding["tracks"], self.binding["volumes"]
        )
        for service, target, tmpfs in [
            ("postgres", "/var/lib/postgresql/18/docker", False),
            ("backend", "/media/photos", False),
            ("migrate", "/media/tracks/import", True),
            ("frontend", "/admin-data/sessions.sqlite", False),
            ("frontend", "/app/.preview/attempts.sqlite", True),
            ("storage-check", "/stores/preview/attempts.sqlite", False),
        ]:
            for adopting in (False, True):
                with self.subTest(service=service, target=target, adopting=adopting):
                    mounts = [
                        inspected_mount(dest, kind, source)
                        for dest, (kind, source) in protected[service].items()
                    ]
                    if service == "frontend":
                        mounts.append(
                            {
                                "Destination": "/app",
                                "Type": "bind",
                                "Source": str(self.root / "frontend"),
                            }
                        )
                    if not tmpfs:
                        mounts.append(
                            {"Destination": target, "Type": "volume", "Name": "unrelated"}
                        )

                    temporary_mounts = None
                    if tmpfs:
                        temporary_mounts = {target: "rw"}

                    metadata = json.dumps(mounts) + "\n" + json.dumps(temporary_mounts)
                    metadata += "\nnull"
                    labels = {
                        "com.docker.compose.project.working_dir": str(self.root),
                        "com.docker.compose.service": service,
                    }
                    with (
                        patch.object(
                            storage, "run", side_effect=["cid", json.dumps(labels), metadata]
                        ),
                        self.assertRaisesRegex(
                            ValueError, "unexpected mount masking protected storage"
                        ),
                    ):
                        storage.live_mounts(self.root, self.binding, adopting=adopting)

    def test_mounting_a_subdirectory_of_the_right_postgres_volume_is_rejected(self):
        actual = [
            {
                "Destination": "/var/lib/postgresql",
                "Type": "volume",
                "Name": self.binding["volumes"]["postgres"],
            }
        ]
        options = [{"Target": "/var/lib/postgresql", "VolumeOptions": {"Subpath": "other"}}]
        metadata = "\n".join(map(json.dumps, (actual, None, options)))
        labels = {
            "com.docker.compose.project.working_dir": str(self.root),
            "com.docker.compose.service": "postgres",
        }
        with (
            patch.object(storage, "run", side_effect=["cid", json.dumps(labels), metadata]),
            self.assertRaisesRegex(ValueError, "different /var/lib/postgresql mount"),
        ):
            storage.live_mounts(self.root, self.binding)

    def test_new_never_creates_a_directory_inside_an_old_unmarked_tracks_store(self):
        existing = self.root / "historical" / "tracks"
        existing.mkdir(parents=True)
        record = existing / "original.gpx"
        record.write_bytes(b"fixture")
        (self.root / ".env").touch()
        standard = self.root / "backend/.media/tracks"
        standard.parent.mkdir(parents=True)
        standard.symlink_to(existing, target_is_directory=True)
        for source in (existing / "more/tracks", standard):
            with self.subTest(source=source):
                config = {
                    "services": {
                        "backend": {
                            "volumes": [
                                {"target": "/media/tracks", "type": "bind", "source": str(source)}
                            ]
                        }
                    }
                }
                with (
                    patch.object(storage, "compose", return_value=json.dumps(config)),
                    patch.object(storage, "run") as docker,
                    self.assertRaisesRegex(ValueError, "nonsymlinked backend/.media/tracks"),
                ):
                    storage.setup(
                        self.root, argparse.Namespace(new=True, verified_recovery_set=None)
                    )

                docker.assert_not_called()
                self.assertEqual(list(existing.iterdir()), [record])
                self.assertFalse((self.root / storage.OVERRIDE).exists())

    def test_fresh_host_paths_must_be_disjoint_from_original_mounts_and_docker_volumes(self):
        tracks = self.root / "backend/.media/tracks"
        for original in (
            tracks.parent,
            tracks,
            tracks / "deep",
            self.root / "frontend/.preview" / "old",
        ):
            with self.subTest(original=original):
                mounts = [{"Destination": "/media/tracks", "Type": "bind", "Source": str(original)}]
                with (
                    patch.object(
                        storage,
                        "run",
                        side_effect=[
                            str(self.root / "docker"),
                            "previous",
                            "backend",
                            json.dumps(mounts) + "\nnull\nnull",
                        ],
                    ),
                    self.assertRaisesRegex(
                        ValueError, "overlap Docker volume storage or an established"
                    ),
                ):
                    storage.check_host_isolation(self.root, str(tracks), fresh=True)

        for store in (self.root / "engine", self.root / "engine/volumes/test/_data/tracks"):
            with (
                patch.object(storage, "run", return_value=str(self.root / "engine")),
                self.assertRaisesRegex(ValueError, "overlap Docker volume"),
            ):
                storage.check_host_isolation(self.root, str(store), fresh=False)

        with patch.object(storage, "run", side_effect=[str(self.root / "engine"), ""]):
            storage.check_host_isolation(self.root, str(tracks), fresh=True)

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
        selected = runtime_config.load(self.root, "test", {}, binary=bootstrap_tool.install(source))
        (self.root / runtime_config.LOCAL_SERVICES).write_bytes(
            runtime_config.local_services(self.root, selected)
        )
        self.binding.update(
            database="knut_vandrar", tracks=str(self.root / "backend/.media/tracks")
        )
        self.write_override()
        # The CLI resolves Compose YAML locally. A nonexistent socket prevents contacting an engine.
        environment = {
            "PATH": os.environ["PATH"],
            "DOCKER_HOST": "unix:///nonexistent-kv47-fixture.sock",
            "DATABASE_SERVICE_HOST": "192.0.2.123",
            "DATABASE_URL": "postgresql://192.0.2.123/external",
            "OPENAI_API_KEY": "synthetic-provider-key",
            "HOME": os.environ["HOME"],
        }
        with patch.dict(os.environ, environment, clear=True):
            config = storage.checked_config(self.root, self.binding)
            for profile in ([], ["--profile", "translations"]):
                # Raw startup auto-discovers the override. Inspect its inputs before any service runs.
                raw = json.loads(
                    subprocess.check_output(
                        ["docker", "compose", *profile, "config", "--format", "json"], cwd=self.root
                    )
                )
                self.assertEqual("translation-worker" in raw["services"], bool(profile))
                for service in storage.DATABASE_CLIENTS:
                    if service == "translation-worker" and not profile:
                        continue

                    env = raw["services"][service]["environment"]
                    self.assertEqual(env["DATABASE_SERVICE_HOST"], "postgres")
                    self.assertEqual(env["DATABASE_URL"], "")

                self.assertNotIn("192.0.2.123", json.dumps(raw["services"]["postgres"]["networks"]))

        previous_tracks = self.root / "established/route-media/tracks"
        previous_config = json.loads(json.dumps(config))
        for service in ("backend", "migrate", "storage-check"):
            for mount in previous_config["services"][service]["volumes"]:
                if mount["target"] in ("/media/tracks", "/stores/tracks"):
                    mount["source"] = str(previous_tracks)

        with self.assertRaisesRegex(ValueError, "nonsymlinked backend/.media/tracks"):
            storage.host_targets(previous_config, self.root)

        self.assertEqual(
            storage.host_targets(previous_config, self.root, established=True),
            (str(previous_tracks), self.binding["database"]),
        )
        for service in storage.DATABASE_CLIENTS:
            env = config["services"][service]["environment"]
            env["DATABASE_SERVICE_HOST"] = "192.0.2.123"
            config["services"]["postgres"]["networks"]["default"] = {"aliases": ["192.0.2.123"]}
            with self.subTest(service=service), self.assertRaisesRegex(ValueError, "must connect"):
                storage.host_targets(config, self.root)

            env["DATABASE_SERVICE_HOST"] = "postgres"

        config["services"]["migrate"]["tmpfs"] = ["/media/tracks:rw"]
        with self.assertRaisesRegex(ValueError, "different /media/tracks mount"):
            storage.host_targets(config, self.root)

        config["services"]["migrate"].pop("tmpfs")
        config["services"]["frontend"]["volumes"].append(
            {"type": "bind", "target": "/app/.preview/attempts.sqlite", "source": "/tmp/elsewhere"}
        )
        with self.assertRaisesRegex(ValueError, "masking protected storage"):
            storage.host_targets(config, self.root)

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

    def test_mounted_entry_point_runs_at_filesystem_root_without_a_host_checkout(self):
        spec = importlib.util.spec_from_file_location("mounted_storage", storage.__file__)
        guard = importlib.util.module_from_spec(spec)
        guard.__file__ = "/check.py"
        spec.loader.exec_module(guard)
        for command in ("claim-mounted", "check-mounted"):
            with (
                patch.object(sys, "argv", ["/check.py", command]),
                patch.object(guard, "mounted_check") as check,
            ):
                guard.main()
                check.assert_called_once_with(command == "claim-mounted")

    def test_mounted_guard_rejects_an_override_that_only_changes_a_writer(self):
        # Map the container mount paths onto the same real files and directories in this fixture.
        self.binding["configuration"] = {}
        for name in ("source", "services"):
            path = self.root / ("fixture-" + name)
            path.write_text(name)
            self.binding["configuration"][name] = runtime_config.digest(path)

        self.write_override()
        storage.verify_stores(self.binding, self.roots, claim=True)
        mounts = {
            "/binding.json": self.root / storage.OVERRIDE,
            "/runtime/python": self.root / ".python-version",
            "/runtime/node": self.root / ".nvmrc",
            "/current-checkout": self.root / storage.WITNESS,
            "/bound-checkout": self.root / storage.WITNESS,
            "/bound-tracks": self.roots["tracks"],
            "/stores": self.root,
        }

        def mounted_path(*parts):
            name = str(Path(*parts))
            if name in ("/runtime/source", "/runtime/services"):
                return self.root / ("fixture-" + Path(name).name)

            return mounts.get(name, Path(name))

        with (
            patch.object(storage, "Path", side_effect=mounted_path),
            patch.dict(
                os.environ,
                {
                    "LOCAL_PROJECT": self.binding["project"],
                    "LOCAL_DATABASE": self.binding["database"],
                },
            ),
        ):
            storage.mounted_check(False)
            path = mounts["/binding.json"]
            modified = json.loads(path.read_text())
            modified["services"]["postgres"] = {
                "volumes": [{"type": "tmpfs", "target": "/var/lib/postgresql/18/docker"}]
            }
            path.write_text(json.dumps(modified))
            for claim in (False, True):
                with (
                    self.subTest(claim=claim),
                    self.assertRaisesRegex(
                        ValueError, "override differs from its generated binding"
                    ),
                ):
                    storage.mounted_check(claim)

    def test_preflight_leaves_the_entire_operator_input_stream_available(self):
        # Deliberately drain any stdin received by Docker, as an attached Compose job may do.
        docker = self.root / "docker"
        docker.write_text("#!/bin/sh\n/bin/cat >/dev/null\n")
        docker.chmod(0o700)
        operation = "from pathlib import Path; import sys; from scripts.local_storage import mounted_preflight; mounted_preflight(Path(sys.argv[1])); sys.stdout.buffer.write(sys.stdin.buffer.read())"
        payload = b"\x00dump\xff\r\n" * 32768
        result = subprocess.run(
            [sys.executable, "-c", operation, str(self.root)],
            cwd=Path(storage.__file__).resolve().parents[1],
            env={**os.environ, "PATH": str(self.root)},
            input=payload,
            capture_output=True,
            check=True,
        )
        self.assertEqual(result.stdout, payload)

    def test_copied_track_markers_do_not_identify_the_same_physical_source(self):
        storage.verify_stores(self.binding, self.roots, claim=True)
        other = self.root / "copied-tracks"
        shutil.copytree(self.roots["tracks"], other)
        with self.assertRaisesRegex(ValueError, "differs from its bound physical source"):
            storage.verify_stores(
                self.binding, {**self.roots, "tracks": other}, bound_tracks=self.roots["tracks"]
            )

        storage.verify_stores(self.binding, self.roots, bound_tracks=self.roots["tracks"])
