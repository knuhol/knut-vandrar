"""Operations use strict targeting and pre-transfer checksum comparison."""

import json
import shlex
from io import StringIO
from pathlib import Path

import pytest

from knut_vandrar_backend.media.cli import (
    Endpoint,
    EndpointFailure,
    arguments,
    comparison,
    perform_transfer,
    reconcile_restore,
)
from knut_vandrar_backend.media.manifest import Manifest, MediaFile
from knut_vandrar_backend.media.presentation import Reporter
from knut_vandrar_backend.media.restore_identity import RestoreOperation
from knut_vandrar_backend.media.storage import file_key


@pytest.mark.parametrize(
    "arguments_",
    [
        ["--from", "dev", "--to", "local"],
        ["--from", "dev", "--to", "local", "--ssh=-oProxyCommand=echo"],
        ["--from", "local", "--to", "prod", "--ssh", "alias;bad"],
        ["--from", "local", "--to", "local"],
        ["--from", "production", "--to", "local", "--ssh", "alias"],
    ],
)
def test_invalid_sync_target_is_rejected(arguments_: list[str]) -> None:
    with pytest.raises(SystemExit) as error:
        arguments("media-sync", arguments_)

    assert error.value.code == 2


@pytest.mark.parametrize("interactive", [False, True])
def test_endpoint_ssh_options_and_checkout_path(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    interactive: bool,
) -> None:
    monkeypatch.setenv("MEDIA_REMOTE_CHECKOUTS_DIR", "/safe/path with spaces/and 'quote'")
    monkeypatch.setattr(
        "knut_vandrar_backend.media.cli.has_foreground_terminal", lambda: interactive
    )
    control_path = tmp_path / "control"
    endpoint = Endpoint(tmp_path, "prod", "configured-alias", control_path=control_path)
    command = endpoint.command("backend", "probe")
    assert command[:2] == ["ssh", "-T"]
    assert command[-3:-1] == ["--", "configured-alias"]
    assert command[-1].endswith("&& exec ./scripts/operation-endpoint.sh prod backend probe")
    assert "path with spaces" in command[-1]
    assert "StrictHostKeyChecking=yes" in command
    assert ("BatchMode=yes" in command) is not interactive
    assert (str(control_path) in command) is interactive
    assert ("-oControlMaster=auto" in command) is interactive


def test_dev_restore_sends_its_launcher_and_uses_existing_postgres() -> None:
    root = Path(__file__).resolve().parents[2]
    endpoint = Endpoint(root, "dev", "configured-alias", standalone_restore=True)
    backend = endpoint.command("backend", "restore-schema")
    postgres = endpoint.command("postgres", "pg_restore")

    launcher = shlex.split(backend[-1])
    assert launcher[-7:-5] == ["bash", "-c"]
    assert launcher[-5] == (root / "scripts/operation-endpoint.sh").read_text(encoding="utf-8")
    assert launcher[-4:] == ["operation-endpoint.sh", "dev", "restore-backend", "restore-schema"]
    assert postgres[-1].endswith("./scripts/operation-endpoint.sh dev postgres pg_restore")


def test_interactive_ssh_exposes_presence_notices_on_terminal_stderr(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ssh = tmp_path / "ssh"
    ssh.write_text(
        "#!/bin/sh\n"
        "test -t 2 || exit 1\n"
        'printf "\\rConfirm user presence for key ED25519-SK fixture\\r\\n" >&2\n'
        'printf "\\rUser presence confirmed\\r\\n" >&2\n'
        "cat\n",
        encoding="utf-8",
    )
    ssh.chmod(0o700)
    monkeypatch.setenv("PATH", str(tmp_path), prepend=":")
    monkeypatch.setattr("knut_vandrar_backend.media.cli.has_foreground_terminal", lambda: True)
    messages = StringIO()
    report = Reporter(stream=messages)
    endpoint = Endpoint(tmp_path, "dev", "fixture", report)

    assert endpoint.run("backend", "probe", data=b"payload") == b"payload"
    assert "Confirm user presence for key ED25519-SK fixture" in messages.getvalue()
    assert "User presence confirmed" in messages.getvalue()


def test_endpoint_failure_reports_only_its_own_diagnostics(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    endpoint = Endpoint(tmp_path, "local", None, Reporter(stream=StringIO()))

    def command(service: str, *args: str) -> list[str]:
        return ["sh", "-c", service]

    monkeypatch.setattr(endpoint, "command", command)
    endpoint.run("printf 'Container fixture Created\\n' >&2")
    assert endpoint.report is not None
    assert isinstance(endpoint.report.stream, StringIO)
    assert "Created" not in endpoint.report.stream.getvalue()
    with pytest.raises(EndpointFailure, match="current failure"):
        endpoint.run("printf 'current failure\\n' >&2; exit 1")

    with pytest.raises(EndpointFailure, match=r"local reported an error \(exit 2\)"):
        endpoint.run("exit 2")


@pytest.mark.parametrize("missing_media", [0, 1])
def test_prior_verified_reconciliation_cannot_clear_a_destination_hold(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, missing_media: int
) -> None:
    target = Endpoint(tmp_path, "dev", "fixture")

    def backend(_action: str, _data: bytes, *_args: str) -> bytes:
        return json.dumps(
            {
                "status": "verified",
                "cutover_in_progress": False,
                "maintenance_hold": True,
                "active_oid": 2,
                "staging_oid": None,
                "predecessor_oid": 1,
                "evidence": {
                    "dump_sha256": "fixture",
                    "inventory": "fixture",
                    "schema": "fixture",
                    "rollback_protection": "fixture",
                    "media": {"valid": 1, "missing": missing_media, "corrupt": 0},
                },
            }
        ).encode()

    monkeypatch.setattr(target, "backend", backend)
    operation = RestoreOperation("a" * 24, "fixture")
    result = reconcile_restore(target, Reporter(stream=StringIO()), operation)
    assert result.code == 1
    assert result.details["Database verification"] == "Passed (reconciled)"
    assert "Keep writes paused" in result.details["Next action"]


def test_comparison_reuses_good_files_individually(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    items = tuple(
        MediaFile(file_key(digest), size, digest)
        for digest, size in (("a" * 64, 16), ("b" * 64, 32), ("c" * 64, 64))
    )
    manifest = Manifest.create(items, "test-revision", "test_schema")

    def probe(_endpoint: Endpoint, action: str, payload: bytes) -> bytes:
        assert action == "probe"
        assert Manifest.decode(payload) == manifest

        return json.dumps(
            {
                "valid": [items[0].path, items[2].path],
                "missing": [],
                "corrupt": [items[1].path],
            }
        ).encode()

    monkeypatch.setattr(Endpoint, "backend", probe)
    needed, reused = comparison(
        Endpoint(tmp_path, "dev", "test"), manifest, Reporter(stream=StringIO())
    )
    assert needed == [items[1]]
    assert reused == 80


def test_noop_transfer_reverifies_and_protects_media(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    digest = "a" * 64
    key = file_key(digest)
    manifest = Manifest.create([MediaFile(key, 1_000_000, digest)], "revision", "schema")
    endpoint = Endpoint(tmp_path, "dev", "test")
    actions = []

    def backend(_endpoint: Endpoint, action: str, payload: bytes) -> bytes:
        actions.append(action)
        assert Manifest.decode(payload) == manifest
        reply: dict[str, object]

        if action == "probe":
            reply = {"valid": [key], "missing": [], "corrupt": []}
        else:
            reply = {"files": 0, "bytes": 0, "protection": "internal-protection"}

        return json.dumps(reply).encode()

    monkeypatch.setattr(Endpoint, "backend", backend)
    stream = StringIO()
    result = perform_transfer(endpoint, manifest, Reporter(stream=stream))
    assert actions == ["probe", "retain"]
    assert result.details["Data transferred"] == "0 B"
    assert result.details["Files reused"] == "1"
    assert "All required files are already available" in stream.getvalue()
    assert "Transferring" not in stream.getvalue()
    assert "internal-protection" not in stream.getvalue()
