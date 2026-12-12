"""Synthetic offline transfer controls on separate disposable PostgreSQL databases."""

import hashlib
import json
from contextlib import ExitStack
from dataclasses import replace
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from cryptography.fernet import Fernet
from pydantic import SecretStr
from sqlalchemy import Engine, inspect, text

from knut_vandrar_backend.settings import settings
from knut_vandrar_backend.tracking import credentials
from scripts import transfer_065
from scripts.preservation import conversion
from scripts.preservation.capture import (
    ARCHIVED,
    Inputs,
    Origin,
    Plan,
    database_digest,
    row_inventory,
)
from scripts.preservation.catalogue import check_beta, check_catalogue
from scripts.preservation.conversion import convert, lookup_profile, prepare
from scripts.preservation.media import KmlOrigin
from scripts.preservation.rows import source_rows, source_snapshot
from scripts.preservation.staging import stage_files
from tests.test_transfer_restore import RestoredPair, _empty_database
from tests.test_transfer_restore import restored_pair as restored_pair


def make_plan(
    source: Engine,
    target: Engine,
    root: Path,
    origins: dict[tuple[UUID, str], KmlOrigin],
    tmp_path: Path,
) -> Plan:
    source.dispose()
    target.dispose()
    for name in ("sessions", "preview", "replay"):
        directory = tmp_path / name
        directory.mkdir()
        (directory / "synthetic").write_bytes(b"fixture")
    archives = tmp_path / "archives"
    with source_snapshot(source) as db:
        fingerprint = database_digest(db, row_inventory(db))
    inputs = Inputs(
        rows_sha256=fingerprint,
        source=source.url.database or "",
        target=target.url.database or "",
        alpha_commit="a" * 40,
        beta_commit="b" * 40,
        config="fixture/1",
        garmin_key_ref="garmin/1",
        dotenvx_key_ref="dotenvx/1",
        dump_sha256=hashlib.sha256((archives / "alpha.dump").read_bytes()).hexdigest(),
        origins=tuple(
            Origin(hike=hike, digest=digest, kind=entry.kind, lineage=entry.lineage)
            for (hike, digest), entry in origins.items()
        ),
        generation=(tmp_path / "generation").resolve(),
        media=root.resolve(),
        sessions=tmp_path.resolve() / "sessions",
        preview=tmp_path.resolve() / "preview",
        replay=tmp_path.resolve() / "replay",
        replay_runtime_root=Path("/app/dev-data"),
        archives=archives.resolve(),
    )
    plan = Plan(source, target, inputs)
    return replace(plan, approved=prepare(plan))


def _state(plan: Plan) -> dict[str, str]:
    return dict(json.loads((plan.inputs.generation / "state.json").read_bytes()))


def test_replay_is_read_only_and_profile_is_retrievable(
    restored_pair: RestoredPair, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    plan = make_plan(*restored_pair, tmp_path)
    root = plan.inputs.generation
    with pytest.raises(ValueError, match="approval"):
        convert(replace(plan, approved="0" * 64))
    with pytest.raises(ValueError, match="complete verified"):
        convert(plan, verify_only=True)
    with pytest.raises(ValueError, match="Changed transfer inputs"):
        convert(replace(plan, inputs=plan.inputs.model_copy(update={"config": "changed"})))
    with source_snapshot(plan.source) as db:
        profile = next(source_rows(db, ARCHIVED))
    record = (root / "review.json").read_bytes()
    with source_snapshot(plan.source) as db:
        dump = plan.inputs.archives / "alpha.dump"
        assert lookup_profile(db, dump, record, plan.approved, UUID(profile.identity[0])) == profile
        with pytest.raises(ValueError, match="not found"):
            lookup_profile(db, dump, record, plan.approved, uuid4())
    convert(plan)
    assert _state(plan)["phase"] == "verified"
    receipt = (root / "state.json").stat()
    monkeypatch.setattr(conversion, "copy_rows", lambda *_: pytest.fail("Second import"))
    convert(plan)
    convert(plan, verify_only=True)
    assert (root / "state.json").stat() == receipt
    with plan.target.begin() as db:
        db.execute(text("DELETE FROM hike_slug_aliases"))
    with pytest.raises(ValueError, match="hike_slug_aliases/keys"):
        convert(plan)
    assert _state(plan)["failure"] == "verification/hike_slug_aliases/keys"


@pytest.mark.parametrize("crash", ["files", "transaction", "post-commit"])
def test_crash_never_publishes_or_appends(
    restored_pair: RestoredPair,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    postgres_url: str,
    crash: str,
) -> None:
    plan = make_plan(*restored_pair, tmp_path)
    root = plan.inputs.generation

    def stop(*args: object) -> None:
        raise KeyboardInterrupt

    with monkeypatch.context() as patch:
        if crash == "files":
            original = stage_files

            def interrupt(*args: Any) -> None:
                original(*args)
                raise KeyboardInterrupt

            patch.setattr(conversion, "stage_files", interrupt)
        elif crash == "transaction":
            patch.setattr(conversion, "verify_rows", stop)
        else:
            patch.setattr(conversion, "_verify", stop)
        with pytest.raises(KeyboardInterrupt):
            convert(plan)
    assert (
        _state(plan)["phase"]
        == {
            "files": "staging",
            "transaction": "loading",
            "post-commit": "committed",
        }[crash]
    )
    assert (root / "media").is_dir()
    with plan.target.connect() as db:
        assert inspect(db).has_table("hikes") == (crash == "post-commit")
    with pytest.raises(ValueError, match="Incomplete generation"):
        convert(plan)
    if crash == "post-commit":
        # A late interruption retains the committed database. Start again on a completely new pair.
        with _empty_database(postgres_url) as fresh:
            inputs = plan.inputs.model_copy(
                update={"target": fresh.url.database, "generation": root.with_name("restart")}
            )
            restart = Plan(plan.source, fresh, inputs)
            restart = replace(restart, approved=prepare(restart))
            convert(restart)
            assert _state(restart)["phase"] == "verified"
        assert _state(plan)["phase"] == "committed"


@pytest.mark.parametrize("change", ["target", "catalogue", "row", "profile", "file", "writer"])
def test_changed_input_blocks_transfer(
    restored_pair: RestoredPair,
    tmp_path: Path,
    change: str,
) -> None:
    plan = make_plan(*restored_pair, tmp_path)
    with ExitStack() as stack:
        if change == "target":
            with plan.target.begin() as db:
                db.exec_driver_sql("CREATE TABLE unrelated(n integer)")
        elif change == "catalogue":
            with plan.source.begin() as db:
                db.exec_driver_sql("ALTER TABLE hikes ADD COLUMN unknown_field text")
        elif change == "row":
            with plan.source.begin() as db:
                db.exec_driver_sql("UPDATE hikes SET actual_start_at = now()")
        elif change == "profile":
            with plan.source.begin() as db:
                db.exec_driver_sql(
                    "UPDATE legacy_translation_configuration_snapshots SET glossary='[]'"
                )
        elif change == "file":
            (plan.inputs.sessions / "synthetic").write_bytes(b"changed")
        else:
            stack.enter_context(plan.target.connect())
        with pytest.raises(ValueError):
            convert(plan)
    assert _state(plan)["phase"] == "rejected"
    assert not (plan.inputs.generation / "media").exists()
    with plan.target.connect() as db:
        assert inspect(db).get_table_names() == (["unrelated"] if change == "target" else [])


def test_wrong_paths_and_shared_database_fail_before_preparation(
    restored_pair: RestoredPair,
    tmp_path: Path,
) -> None:
    plan = make_plan(*restored_pair, tmp_path)
    for updates in (
        {"source": plan.inputs.target},
        {"generation": plan.inputs.media / "nested"},
        {"replay": plan.inputs.sessions},
    ):
        with pytest.raises(ValueError, match="Overlapping|distinct"):
            prepare(replace(plan, inputs=plan.inputs.model_copy(update=updates)))


def test_cli_never_prints_invalid_private_fields(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "input.json"
    path.write_text('{"unknown":"private-synthetic"}')
    path.chmod(0o600)
    monkeypatch.setattr(
        "sys.argv",
        [
            "transfer_065",
            "prepare",
            str(path),
            "--socket",
            str(tmp_path),
            "--port",
            "5555",
            "--user",
            "test",
        ],
    )
    assert transfer_065.main() == 1
    result = capsys.readouterr()
    assert not result.out and "private-synthetic" not in result.err and str(path) not in result.err
    for name in ("PGHOSTADDR", "PGSERVICE", "PGOPTIONS"):
        with monkeypatch.context() as patch:
            patch.setenv(name, "untrusted")
            with pytest.raises(ValueError):
                transfer_065.endpoint(tmp_path.resolve(), 5555, "test", "target")


@pytest.mark.parametrize(
    "table, mutation",
    [
        ("field_translations", "UPDATE field_translations SET owner_id=gen_random_uuid()"),
        (
            "hike_import_operations",
            "UPDATE hike_import_operations SET outcome=json_build_object('id', gen_random_uuid())",
        ),
        ("hike_import_operations", "UPDATE hike_import_operations SET outcome='{}'"),
        (
            "translation_source_revisions",
            """
            INSERT INTO translation_source_revisions(field_type,owner_id,revision)
            VALUES ('hike.title',gen_random_uuid(),gen_random_uuid())
        """,
        ),
        (
            "translation_jobs",
            """
            INSERT INTO translation_jobs(id,entity_type,entity_id,field_type,target_locale,
                profile_fingerprint,reason,status)
            VALUES (gen_random_uuid(),'hike',gen_random_uuid(),'hike.title','sv',repeat('a',64),'fixture','queued')
        """,
        ),
        (
            "translation_jobs",
            """
            INSERT INTO translation_jobs(id,entity_type,entity_id,field_type,target_locale,
                profile_fingerprint,reason,status)
            SELECT gen_random_uuid(),'photo',id,'hike.title','sv',repeat('a',64),'fixture','running'
            FROM hikes LIMIT 1
        """,
        ),
    ],
)
def test_unresolved_owner_blocks_capture(
    restored_pair: RestoredPair,
    tmp_path: Path,
    table: str,
    mutation: str,
) -> None:
    source, target, *_ = restored_pair
    with source.begin() as db:
        db.exec_driver_sql(mutation)
    with pytest.raises(ValueError, match=table):
        make_plan(*restored_pair, tmp_path)
    assert not (tmp_path / "generation").exists()
    with target.connect() as db:
        assert not inspect(db).get_table_names()


def test_reject_directory_alias_before_exclusive_locks(tmp_path: Path) -> None:
    media = (tmp_path / "media").resolve()
    nested = media / "nested"
    nested.mkdir(parents=True)
    alias = media.with_name("MEDIA")
    if not alias.exists():
        # Simulate the alternate directory handle on a case-sensitive filesystem.
        alias = media
    assert alias.samefile(media)
    for parent in (alias, alias / "nested"):
        with pytest.raises(ValueError, match="Overlapping store identities"):
            conversion._disjoint_directories(parent / "output", (media,))
        assert not (parent / "output").exists()
    with pytest.raises(ValueError, match="Overlapping store identities"):
        conversion._disjoint_directories(tmp_path / "output", (media, alias))


def test_both_catalogues_reject_changed_sequence_or_rewrite_rule(
    restored_pair: RestoredPair,
    tmp_path: Path,
) -> None:
    plan = make_plan(*restored_pair, tmp_path)
    convert(plan)
    for engine, check in ((plan.source, check_catalogue), (plan.target, check_beta)):
        with engine.begin() as db:
            for change, reason in (
                ("ALTER SEQUENCE garmin_settings_id_seq INCREMENT BY 7", "sequence-map"),
                ("ALTER SEQUENCE garmin_settings_id_seq CACHE 2", "sequence-map"),
                ("ALTER SEQUENCE garmin_settings_id_seq OWNED BY NONE", "sequence-map"),
                (
                    "CREATE RULE extra AS ON DELETE TO languages DO INSTEAD NOTHING",
                    "unmapped-object",
                ),
            ):
                with db.begin_nested() as example:
                    db.exec_driver_sql(change)
                    with pytest.raises(ValueError, match=reason):
                        check(db)
                    example.rollback()
                check(db)


def test_wrong_garmin_key_alone_blocks_staging(
    restored_pair: RestoredPair, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    key = Fernet.generate_key()
    ciphertext = Fernet(key).encrypt(b"synthetic-only").decode()
    with restored_pair[0].begin() as db:
        db.execute(
            text("UPDATE garmin_settings SET password_ciphertext=:value"), {"value": ciphertext}
        )
    monkeypatch.setattr(
        credentials, "settings", replace(settings, garmin_encryption_key=SecretStr(key.decode()))
    )
    plan = make_plan(*restored_pair, tmp_path)
    monkeypatch.setattr(
        credentials,
        "settings",
        replace(settings, garmin_encryption_key=SecretStr(Fernet.generate_key().decode())),
    )
    with pytest.raises(credentials.GarminCredentialError):
        convert(plan)
    assert not (plan.inputs.generation / "media").exists()


def test_shared_admin_store_and_retired_job_are_preserved(
    restored_pair: RestoredPair,
    tmp_path: Path,
) -> None:
    with restored_pair[0].begin() as db:
        db.exec_driver_sql("""
            INSERT INTO translation_jobs(id,entity_type,entity_id,field_type,target_locale,
                profile_fingerprint,reason,status)
            VALUES (gen_random_uuid(),'hike',gen_random_uuid(),'hike.title','sv',repeat('a',64),'fixture','failed')
        """)
    plan = make_plan(*restored_pair, tmp_path)
    shared = plan.inputs.sessions
    for name in ("sessions.sqlite", "preview-attempts.sqlite", "preview-attempts.sqlite-wal"):
        (shared / name).write_bytes(name.encode())
    pair = replace(
        plan,
        inputs=plan.inputs.model_copy(
            update={
                "preview": shared,
                "generation": tmp_path.resolve() / "shared",
            }
        ),
    )
    convert(replace(pair, approved=prepare(pair)))
    for path in shared.iterdir():
        assert (pair.inputs.generation / "sessions" / path.name).read_bytes() == path.read_bytes()
    assert not (pair.inputs.generation / "preview").exists()
    with pair.target.connect() as db:
        assert db.scalar(text("SELECT count(*) FROM translation_jobs WHERE status='failed'")) == 1
