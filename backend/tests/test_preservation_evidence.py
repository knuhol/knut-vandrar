import os
from dataclasses import replace
from hashlib import sha256
from pathlib import Path

import pytest

from knut_vandrar_backend.media.inventory import PINS, pin_inventory
from knut_vandrar_backend.media.manifest import Manifest, MediaFile
from knut_vandrar_backend.media.storage import STAGING, file_key
from scripts.preservation import evidence
from scripts.preservation.evidence import Evidence, capture_files, compare_evidence

CLASSES = {
    "profile-archive",
    "translation-history",
    "original-photo",
    "image-variant",
    "route-gpx",
    "recorded-gpx",
    "original-kml",
    "recovered-kml",
    "normalized-evidence",
    "database-logo",
    "media-protection",
    "staged-or-legacy-files",
    "live-and-replay",
    "editorial-provenance",
    "db-recovery-set",
    "secret-custody",
    "session-preview",
    "external-archives",
}
RAW = b"<kml><Document><name>Synthetic recovery</name></Document></kml>"
DIGEST = sha256(RAW).hexdigest()
KML = Evidence(
    evidence_class="recovered-kml",
    namespace="media",
    owner="hike-1",
    role="mapshare",
    ordinal=1,
    relative_name=file_key(DIGEST, kind="mapshare"),
    lineage="recovery-report-1",
    sha256=DIGEST,
    size=len(RAW),
)


def put(root: Path, name: str, data: bytes) -> Path:
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)

    return path


def test_catalogue_and_opaque_key_custody() -> None:
    assert evidence.EVIDENCE_CLASSES == CLASSES
    records = [replace(KML, evidence_class=kind) for kind in CLASSES - {"secret-custody"}]
    custody = Evidence(
        evidence_class="secret-custody",
        namespace="custody",
        relative_name="garmin-key",
        owner="owner",
        role="garmin-domain-key",
        lineage="matched-old-set",
        custody_ref="custodian-slot-1",
    )
    compare_evidence([*records, custody], [custody, *reversed(records)])
    with pytest.raises(ValueError, match="Evidence mismatch") as error:
        compare_evidence([custody], [replace(custody, custody_ref="custodian-slot-2")])

    assert "custodian-slot-" not in str(error.value)
    for invalid in [
        replace(custody, custody_ref=None),
        replace(custody, sha256=DIGEST),
        replace(custody, size=0),
    ]:
        with pytest.raises(ValueError, match="opaque reference only"):
            compare_evidence([invalid], [invalid])


def test_five_corrected_file_controls(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    put(tmp_path, KML.relative_name, RAW)
    actual = capture_files(tmp_path, "media", [replace(KML, size=None)])
    compare_evidence([KML], actual)
    with monkeypatch.context() as patch:
        patch.setattr(evidence, "EVIDENCE_CLASSES", CLASSES - {"recovered-kml"})
        with pytest.raises(ValueError, match="Unmapped evidence class"):
            compare_evidence([KML], actual)

    with pytest.raises(ValueError, match="Evidence mismatch"):
        compare_evidence([KML], [])

    for changed in (
        replace(KML, evidence_class="original-kml"),
        replace(KML, owner="other-hike"),
        replace(KML, sha256=sha256(RAW + b"X").hexdigest()),
    ):
        with pytest.raises(ValueError, match="Evidence mismatch"):
            compare_evidence([KML], [changed])


def test_compare_every_edge_field_and_reject_incomplete_observations() -> None:
    for changed in (
        replace(KML, namespace="external"),
        replace(KML, role="other"),
        replace(KML, ordinal=2),
        replace(KML, lineage="another-recovery"),
        replace(KML, relative_name="another.kml"),
        replace(KML, size=len(RAW) + 1),
    ):
        with pytest.raises(ValueError, match="Evidence mismatch"):
            compare_evidence([KML], [changed])

    with pytest.raises(ValueError, match="Duplicate evidence edge"):
        compare_evidence([KML, KML], [KML])

    with pytest.raises(ValueError, match="Duplicate evidence edge"):
        compare_evidence([KML, replace(KML, size=1)], [KML])

    incomplete = replace(KML, size=None)
    with pytest.raises(ValueError, match="Completed evidence"):
        compare_evidence([incomplete], [incomplete])


def test_shared_bytes_keep_every_owner_role_and_width(tmp_path: Path) -> None:
    file = file_key(DIGEST)
    put(tmp_path, file, RAW)
    original = replace(
        KML, evidence_class="original-photo", relative_name=file, role="original", owner="photo-a"
    )
    first = replace(original, evidence_class="image-variant", role="desktop/1920")
    second = replace(first, owner="photo-b", role="mobile/960")
    observed = capture_files(tmp_path, "media", [original, first, second])
    compare_evidence([second, original, first], observed)
    swapped = capture_files(
        tmp_path,
        "media",
        [original, replace(first, owner="photo-b"), replace(second, owner="photo-a")],
    )
    with pytest.raises(ValueError, match="Evidence mismatch"):
        compare_evidence(observed, swapped)

    with pytest.raises(ValueError, match="Evidence mismatch"):
        compare_evidence(observed, capture_files(tmp_path, "media", [original, first]))


@pytest.mark.parametrize("kind", ["backup", "rollback", "incoming"])
def test_pin_only_bytes_are_an_independent_obligation(tmp_path: Path, kind: str) -> None:
    item = MediaFile(KML.relative_name, len(RAW), DIGEST)
    path = put(tmp_path, item.path, RAW)
    manifest = Manifest.create([item], "fixture", "065_hike_route_countries")
    pin = pin_inventory(tmp_path, kind, manifest)
    observed = capture_files(tmp_path, "media")
    assert {(r.owner, r.role, r.lineage, r.relative_name, r.ordinal) for r in observed} == {
        (pin, "manifest", manifest.inventory_id, f"{PINS}/{pin}.json", None),
        (pin, "member", manifest.inventory_id, item.path, 0),
    }
    assert {r.evidence_class for r in observed} == {"media-protection"}
    shared = capture_files(tmp_path, "media", [KML])
    compare_evidence([*observed, KML], shared)
    path.unlink()
    with pytest.raises(ValueError, match="Missing evidence bytes"):
        capture_files(tmp_path, "media")


def test_pin_with_unchanged_member_set_still_preserves_its_source_metadata(tmp_path: Path) -> None:
    empty = Manifest.create([], "source-app", "065")
    name = pin_inventory(tmp_path, "rollback", empty)
    observed = capture_files(tmp_path, "media")
    assert len(observed) == 1
    assert observed[0].owner == name
    # The inventory ID commits to the sorted members. The pin document also
    # commits to the generating application, schema revision and creation time.
    changed = replace(empty, application="other-app")
    assert changed.inventory_id == empty.inventory_id
    pin_inventory(tmp_path, "rollback", changed)
    with pytest.raises(ValueError, match="Evidence mismatch"):
        compare_evidence(observed, capture_files(tmp_path, "media"))


def test_pin_size_kind_and_inventory_id_are_validated(tmp_path: Path) -> None:
    put(tmp_path, KML.relative_name, RAW)
    wrong = Manifest.create([MediaFile(KML.relative_name, len(RAW) + 1, DIGEST)], "fixture", "065")
    name = pin_inventory(tmp_path, "backup", wrong)
    with pytest.raises(ValueError, match="bytes or size disagree"):
        capture_files(tmp_path, "media")

    pin = tmp_path / PINS / (name + ".json")
    for bad_name in ["incoming-wrong.json", "other-" + wrong.inventory_id + ".json"]:
        invalid = pin.rename(pin.with_name(bad_name))
        with pytest.raises(ValueError, match="name or inventory ID"):
            capture_files(tmp_path, "media")

        invalid.rename(pin)


def test_all_unclaimed_files_are_retained_without_a_database_reference(tmp_path: Path) -> None:
    uuid = "00000000-0000-4000-8000-000000000001"
    cases = {
        file_key(DIGEST): "unreferenced-content",
        f"photos/{uuid}/versions/{DIGEST}/original": "legacy-photo",
        f".track-drafts/{uuid}/" + file_key(DIGEST, kind="tracks"): "legacy-track-draft",
        f"images/{STAGING}/file-interrupted": "interrupted-staging",
        f"{PINS}/.pin-unfinished": "interrupted-staging",
        "unrecognized/deep/older.generation": "unrecognized-file",
        "empty-file": "unrecognized-file",
    }
    for path in cases:
        if path == "empty-file":
            put(tmp_path, path, b"")
        else:
            put(tmp_path, path, RAW)

    records = capture_files(tmp_path, "media")
    assert {r.relative_name: r.role for r in records} == cases
    assert {r.lineage for r in records} == {"retain-pending-disposition"}
    assert {r.evidence_class for r in records} == {"staged-or-legacy-files"}
    compare_evidence(records, capture_files(tmp_path, "media"))
    (tmp_path / "empty-file").unlink()
    with pytest.raises(ValueError, match="Evidence mismatch"):
        compare_evidence(records, capture_files(tmp_path, "media"))

    (tmp_path / file_key(DIGEST)).write_bytes(b"corrupt")
    with pytest.raises(ValueError, match="content-addressed name"):
        capture_files(tmp_path, "media")


def test_explicit_external_store_includes_sqlite_sidecars(tmp_path: Path) -> None:
    refs = []
    for name in ("sessions.sqlite", "sessions.sqlite-wal"):
        put(tmp_path, name, name.encode())
        refs.append(
            Evidence(
                evidence_class="session-preview",
                namespace="sessions",
                owner="admin",
                role="recovery-set-member",
                lineage="matched-generation-1",
                relative_name=name,
            )
        )

    captured = capture_files(tmp_path, "sessions", refs)
    assert {r.relative_name: r.size for r in captured} == {
        r.relative_name: len(r.relative_name) for r in refs
    }
    with pytest.raises(ValueError, match="different namespace"):
        capture_files(tmp_path, "preview", refs)

    (tmp_path / "sessions.sqlite-wal").unlink()
    with pytest.raises(ValueError, match="Missing evidence bytes"):
        capture_files(tmp_path, "sessions", refs)


def test_store_never_follows_links_or_opens_special_files(tmp_path: Path) -> None:
    root = tmp_path / "root"
    root.mkdir()
    elsewhere = tmp_path / "outside"
    elsewhere.mkdir()
    target = put(elsewhere, "opaque", RAW)
    link = root / "alias"
    for entry in (target, elsewhere):
        link.symlink_to(entry)
        with pytest.raises(ValueError, match="symbolic link or special file"):
            capture_files(root, "media")

        link.unlink()

    link.symlink_to(elsewhere)
    with pytest.raises(ValueError, match="safely open"):
        capture_files(link, "media")

    sub = elsewhere / "subdir"
    sub.mkdir()
    with pytest.raises(ValueError, match="safely open"):
        capture_files(link / "subdir", "media")

    link.unlink()
    os.mkfifo(link)
    with pytest.raises(ValueError, match="symbolic link or special file"):
        capture_files(root, "media")

    with pytest.raises(ValueError, match="relative evidence name"):
        capture_files(root, "media", [replace(KML, relative_name="../outside/opaque")])
