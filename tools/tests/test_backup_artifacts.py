"""Regression tests for the Git-based operational backup safeguard."""

import base64
import gzip
import io
import json
import runpy
import subprocess
import sys
import tarfile
import tempfile
import unittest
import zipfile
from collections.abc import Iterator
from pathlib import Path
from typing import Literal
from unittest.mock import patch

CHECK = Path(__file__).resolve().parents[2] / "scripts" / "check-backup-artifacts.py"
# Synthetic envelope for structural checks. The configuration suite uses real dotenvx encryption.
ENCRYPTED = b"encrypted:" + base64.b64encode(b"\x04" + bytes(range(104)))
MEDIA = {
    "version": 1,
    "schema": "056_unified_photo_storage",
    "application": "synthetic",
    "created_at": "2026-01-01T00:00:00Z",
    "files": [],
}
DUMP = b"PGDMP synthetic fixture"
PLAIN_DUMP = b"--\n-- PostgreSQL database dump\n--\nSELECT 1;\n"


def zipped(entries: dict[str, bytes]) -> bytes:
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as archive:
        for path, content in entries.items():
            archive.writestr(path, content)

    return output.getvalue()


def tarred(path: str, data: bytes, mode: Literal["w", "w:gz"] = "w") -> bytes:
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode=mode) as archive:
        member = tarfile.TarInfo(path)
        member.size = len(data)
        archive.addfile(member, io.BytesIO(data))

    return output.getvalue()


def public_layout_with_synthetic_secrets(name: str) -> bytes:
    """Keep the approved headings and values without copying deployed ciphertext to fixtures."""
    lines = []
    for line in (CHECK.parents[1] / name).read_bytes().split(b"\n"):
        key, marker, _ = line.partition(b"=encrypted:")
        if marker:
            lines.append(key + b"=" + ENCRYPTED)
        else:
            lines.append(line)

    return b"\n".join(lines)


def disallowed_edits(approved: bytes) -> Iterator[tuple[str, bytes]]:
    for line in approved.splitlines():
        if not line or line.startswith(b"#"):
            continue
        name, _, value = line.partition(b"=")
        if name.startswith(b"DOTENV_PUBLIC_KEY_"):
            key = value.split(b'"')[1]
            yield "different recipient", approved.replace(key, b"02" + b"ab" * 32)
            yield "wrong key hint", approved.replace(b" # -fk ", b" # -fk foreign-")
            continue

        changed = name + b"=synthetic-private"
        yield name.decode(), approved.replace(line + b"\n", changed + b"\n", 1)

    yield (
        "other valid port",
        approved.replace(b"BACKEND_PORT=8000", b"BACKEND_PORT=8001"),
    )
    yield "extra assignment", approved + b"UNEXPECTED=synthetic-private\n"
    yield "duplicate assignment", approved + b"BACKEND_PORT=8000\n"
    yield "private key", approved + b"DOTENV_PRIVATE_KEY_PRODUCTION=synthetic-private\n"
    yield "extra comment", approved + b"# synthetic-private\n"
    yield (
        "altered heading",
        approved.replace(b"# Application ports.", b"# synthetic-private"),
    )
    yield "malformed ciphertext", approved.replace(ENCRYPTED, b"encrypted:!!!", 1)
    yield "truncated ciphertext", approved.replace(ENCRYPTED, b"encrypted:BAAA", 1)
    yield "missing secret", approved.replace(ENCRYPTED, b"", 1)
    yield "wrong envelope", approved.replace(ENCRYPTED, b"encrypted:" + b"A" * 144, 1)
    yield (
        "inline disclosure",
        approved.replace(ENCRYPTED, ENCRYPTED + b" # synthetic-private", 1),
    )


class ApprovedReplayFixtures(unittest.TestCase):
    def test_only_the_original_blob_at_its_approved_path_is_exempt(self) -> None:
        guard = runpy.run_path(str(CHECK))
        path, approved = next(iter(guard["APPROVED_REPLAY_BLOBS"].items()))
        modified = b"0" * 40
        public = "frontend/public/replay.kml"

        files = [(b"100644", approved, path), (b"100644", approved, public)]
        tracked = guard["tracked_blobs"]
        with patch.dict(tracked.__globals__, candidate_files=lambda _: files):
            self.assertEqual(tracked(None), ({approved: public}, {}))
            files.append((b"100644", modified, path))
            self.assertEqual(
                tracked("baseline"), ({approved: public}, {path: "private Garmin replay data"})
            )


class CheckBackupArtifacts(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.git("init", "--quiet")
        self.git(
            "-c",
            "user.name=Fixture",
            "-c",
            "user.email=fixture@example.invalid",
            "commit",
            "--allow-empty",
            "--message=Baseline",
            "--quiet",
        )

    def git(self, *args: str) -> bytes:
        return subprocess.check_output(["git", *args], cwd=self.root)

    def put(self, path: str, data: bytes) -> None:
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        self.git("add", "--", path)

    def check(self, *args: str) -> subprocess.CompletedProcess[str]:
        directory = self.root
        if (self.root / "subdir").exists():
            directory = self.root / "subdir"

        return subprocess.run(
            [sys.executable, CHECK, *args],
            cwd=directory,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_rejects_transfer_inputs_and_review_record(self) -> None:
        self.put("renamed", b'{"format":"knut-vandrar-offline-transfer","files":{}}')
        fields = ("dump_sha256", "alpha_commit", "beta_commit", "garmin_key_ref", "dotenvx_key_ref")
        self.put("other", json.dumps(dict.fromkeys(fields, "fixture")).encode())
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stderr.count("private transfer record"), 2)

    def test_postgres_dump_formats_with_custom_names(self) -> None:
        self.put("custom/export", DUMP)
        self.put("custom/another.sql", PLAIN_DUMP)
        self.put("compressed", gzip.compress(PLAIN_DUMP))
        self.put("tarred", tarred("toc.dat", DUMP))
        result = self.check()
        self.assertEqual(result.returncode, 1)
        for path in ("custom/export", "custom/another.sql", "compressed", "tarred"):
            self.assertIn(repr(path), result.stderr)

    def test_database_zip_and_legacy_companion_with_custom_names(self) -> None:
        self.put(
            "custom/snapshot",
            zipped(
                {
                    "database.dump": DUMP,
                    "backup.json": b'{"format":"knut-vandrar-database"}',
                    "manifest.json": json.dumps(MEDIA).encode(),
                }
            ),
        )
        self.put(
            "history/matching-inventory",
            json.dumps(
                {
                    "dump_sha256": "a" * 64,
                    "media": MEDIA,
                }
            ).encode(),
        )
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("database backup ZIP: 'custom/snapshot'", result.stderr)
        self.assertIn("database companion manifest: 'history/matching-inventory'", result.stderr)

    def test_current_and_retired_operational_media_formats(self) -> None:
        self.put("custom/snapshot", zipped({"manifest.json": json.dumps(MEDIA).encode()}))
        self.put(
            "other",
            tarred("manifest.json", b'{"format":"knut-vandrar-media","version":7}', "w:gz"),
        )
        self.put("detached-inventory", json.dumps(MEDIA).encode())
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("operational media ZIP: 'custom/snapshot'", result.stderr)
        self.assertIn("operational media TAR: 'other'", result.stderr)
        self.assertIn("operational media manifest: 'detached-inventory'", result.stderr)

    def test_ordinary_fixtures_are_allowed(self) -> None:
        self.put(
            "fixtures/map.zip",
            zipped({"manifest.json": b'{"version":1,"files":[]}', "route.gpx": b"<gpx/>"}),
        )
        self.put("fixtures/schema.sql", b"CREATE TABLE sample (id int);")
        self.put("fixtures/sample.dump", b"test snapshot represented by plain text")
        self.put("fixtures/example.tar", tarred("test.txt", b"fixture", "w:gz"))
        self.put("subdir/example.txt", b"ordinary file")
        self.assertEqual(self.check().returncode, 0)

    def test_scans_index_from_a_subdirectory(self) -> None:
        self.put("custom/root-file", DUMP)
        (self.root / "subdir").mkdir()
        (self.root / "custom/root-file").write_bytes(b"only the unstaged file was changed")
        self.assertIn("PostgreSQL dump: 'custom/root-file'", self.check().stderr)

    def test_history_checks_file_paths_once_even_when_a_blob_was_already_public(self) -> None:
        self.put("public/sample.txt", b"synthetic harmless bytes")
        commit = [
            "-c",
            "user.name=Fixture",
            "-c",
            "user.email=fixture@example.invalid",
            "commit",
            "-qm",
        ]
        self.git(*commit, "Public fixture")
        base = self.git("rev-parse", "HEAD").decode().strip()
        private = "backend/dev-data/fixture/copied.txt"
        self.put(private, b"synthetic harmless bytes")
        self.git(*commit, "Private path temporarily added")
        self.git("rm", "--quiet", private)
        self.git(*commit, "Remove it")
        result = self.check("--base", base)
        self.assertEqual(result.returncode, 1)
        self.assertIn(repr(private), result.stderr)
        self.assertNotIn("'backend/dev-data/fixture'", result.stderr)

    def test_removed_backup_is_detected_in_introduced_history(self) -> None:
        base = self.git("rev-parse", "HEAD").decode().strip()
        self.put("custom/first", DUMP)
        commit = [
            "-c",
            "user.name=Fixture",
            "-c",
            "user.email=fixture@example.invalid",
            "commit",
        ]
        self.git(*commit, "--message=Add simulated dump", "--quiet")
        self.git("rm", "--quiet", "custom/first")
        self.git(*commit, "--message=Remove simulated dump", "--quiet")
        self.assertEqual(self.check().returncode, 0)
        self.assertIn("PostgreSQL dump: 'custom/first'", self.check("--base", base).stderr)

    def test_temporary_files_and_protections_are_caught_even_with_duplicate_bytes(
        self,
    ) -> None:
        self.put("custom/.backup-temporary", b"incomplete")
        self.put("custom/.media-pins/incoming.json", b"incomplete")
        self.put("regular", b"incomplete")
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertIn("'custom/.backup-temporary'", result.stderr)
        self.assertIn("'custom/.media-pins/incoming.json'", result.stderr)

    def test_only_selected_ciphertext_or_unprovisioned_target_is_accepted(self) -> None:
        recipient = b'DOTENV_PUBLIC_KEY_DEVELOPMENT="02' + b"ab" * 32 + b'"\n'
        payload = b'ADMIN_PASSWORD_HASH="' + ENCRYPTED + b'"\n'
        self.put(".env.development", recipient + payload)
        self.put(".env.production", b"# Awaiting owner provisioning\n")
        self.assertEqual(self.check().returncode, 0)
        for hint in (
            b" # -fk production.keys",
            b" # -fk development.keys extra",
            b" # note",
        ):
            with self.subTest(hint=hint):
                self.put(".env.development", recipient.rstrip() + hint + b"\n" + payload)
                self.assertEqual(self.check().returncode, 1)
        self.put(
            ".env.development",
            recipient + payload.rstrip() + b" # -fk development.keys\n",
        )
        self.assertEqual(self.check().returncode, 1)
        for extra in (
            b"UNEXPECTED=synthetic-plaintext\n",
            b"# private synthetic note\n",
            b"API_WRITE_TOKEN=encrypted:fake\n",
            b"API_WRITE_TOKEN=encrypted:" + b"a" * 64 + b"\n",
            b"DOTENV_PRIVATE_KEY_DEVELOPMENT=unused\n",
            b"DOTENV_PUBLIC_KEY_PRODUCTION=" + ENCRYPTED + b"\n",
        ):
            with self.subTest(extra=extra):
                self.put(".env.development", recipient + payload + extra)
                result = self.check()
                self.assertEqual(result.returncode, 1)
                self.assertIn("'.env.development'", result.stderr)
                self.assertNotIn(extra.decode().strip(), result.stderr)
        self.put(
            ".env.development",
            recipient.replace(b"DEVELOPMENT", b"PRODUCTION") + payload,
        )
        self.assertEqual(self.check().returncode, 1)

    def test_selective_encryption_pins_visible_text_but_allows_secret_rotation(
        self,
    ) -> None:
        for name in (".env.development", ".env.production"):
            self.put(name, public_layout_with_synthetic_secrets(name))
        self.assertEqual(self.check().returncode, 0)

        self.put(".env.production", public_layout_with_synthetic_secrets(".env.development"))
        self.assertEqual(self.check().returncode, 1)

    def test_selective_encryption_rejects_unreviewed_disclosures(self) -> None:
        for name in (".env.development", ".env.production"):
            approved = public_layout_with_synthetic_secrets(name)
            for label, changed in disallowed_edits(approved):
                with self.subTest(path=name, edit=label):
                    self.assertTrue(changed != approved)
                    self.put(name, changed)
                    result = self.check()
                    self.assertEqual(result.returncode, 1)
                    self.assertIn(name, result.stderr)
                    self.assertNotIn("synthetic-private", result.stdout + result.stderr)

    def test_selective_encryption_rejects_the_other_deployment_label(self) -> None:
        for path, expected, other in (
            (".env.development", b"dev", b"prod"),
            (".env.production", b"prod", b"dev"),
        ):
            with self.subTest(path=path):
                approved = public_layout_with_synthetic_secrets(path)
                setting = b"DEPLOYMENT_ENVIRONMENT="
                self.assertIn(setting + expected + b"\n", approved)
                self.put(path, approved.replace(setting + expected, setting + other))
                self.assertEqual(self.check().returncode, 1)
                self.put(path, approved)

    def test_selective_encryption_checks_removed_disclosures_in_history(self) -> None:
        base = self.git("rev-parse", "HEAD").decode().strip()
        name = ".env.development"
        approved = public_layout_with_synthetic_secrets(name)
        self.put(name, approved + b"# synthetic-private\n")
        self.git(
            "-c",
            "user.name=Fixture",
            "-c",
            "user.email=fixture@example.invalid",
            "commit",
            "--quiet",
            "-m",
            "Unapproved metadata",
        )
        self.put(name, approved)
        self.assertEqual(self.check().returncode, 0)
        self.assertEqual(self.check("--base", base).returncode, 1)

    def test_private_replay_media_and_environment_paths_are_rejected(self) -> None:
        for path in (
            "backend/.replay-data/example/track.kml",
            "backend/dev-data/example/track.kml",
            "backend/.media/tracks/example.gpx",
            "frontend/.admin/session.sqlite",
            ".env.vps.production",
        ):
            self.put(path, b"synthetic private file")
        self.put(".env.example", b"GARMIN_MAPSHARE_ENCRYPTION_KEY=")
        self.put(".env.vps.production.example", b"GARMIN_MAPSHARE_ENCRYPTION_KEY=")
        result = self.check()
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stderr.count("private Garmin replay data:"), 2)
        self.assertEqual(result.stderr.count("private local application data:"), 2)
        self.assertIn("private environment configuration: '.env.vps.production'", result.stderr)
        self.assertIn("'.env.vps.production.example'", result.stderr)
        self.assertNotIn("'.env.example'", result.stderr)

    def test_garmin_export_disguised_as_a_fixture_is_rejected(self) -> None:
        self.put(
            "fixtures/export.txt",
            b'<kml><Data name="Valid GPS Fix"/><Data name="Time UTC"/></kml>',
        )
        self.put("fixtures/route.kml", b"<kml><Placemark/></kml>")
        result = self.check()
        self.assertIn("Garmin tracking export: 'fixtures/export.txt'", result.stderr)
        self.assertNotIn("route.kml", result.stderr)
