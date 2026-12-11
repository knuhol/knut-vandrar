"""GPX route geometry and geographic correctness."""

from collections.abc import Iterator
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.database.session import create_database_engine
from knut_vandrar_backend.maps.geometry import SelectedTracks, route_data, segments, track_bytes
from knut_vandrar_backend.models.enums import HikeStatus, RouteDirection
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.tracks.gpx import store
from scripts.transfer_kv55 import ARCHIVED_BERGSLAGSLEDEN_NOBO, map_content

GPX = b"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk>
<trkseg><trkpt lat="59" lon="15"/><trkpt lat="60" lon="16"/></trkseg>
<trkseg><trkpt lat="61" lon="17"/><trkpt lat="62" lon="18"/></trkseg></trk></gpx>"""


@pytest.fixture()
def route_environment(tmp_path: Path) -> Iterator[tuple[sessionmaker[Session], Path, UUID]]:
    engine = create_database_engine("sqlite://")
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine)
    hike_id = uuid4()
    with factory.begin() as db:
        db.add(Hike(id=hike_id))
        db.flush()
        collection = TrackCollection(hike_id=hike_id, source_id="1", name="Example", details={})
        db.add(collection)
        db.flush()
        hike = db.get(Hike, hike_id)
        assert hike is not None
        hike.track_collection_id = collection.id
        hike.route_direction = RouteDirection.FORWARD
        db.add(
            TrackRoute(
                collection_id=collection.id,
                source_id="1",
                position=0,
                digest=store(tmp_path, GPX),
                details={"source_order": 0, "stage": "1"},
            )
        )
    yield factory, tmp_path, hike_id
    engine.dispose()


def test_segments_never_connect_separate_tracks() -> None:
    assert segments(GPX) == [[[15, 59], [16, 60]], [[17, 61], [18, 62]]]
    with pytest.raises(ValueError):
        segments(GPX.replace(b'lat="62"', b'lat="nan"'))
    with pytest.raises(ValueError, match="single-point"):
        segments(GPX.replace(b'<trkpt lat="62" lon="18"/>', b""))


def test_xml_route_points_are_validated_and_used_in_map_geometry() -> None:
    route = b"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">
    <rte><rtept lat="59" lon="15"><ele>80</ele></rtept>
    <rtept lat="60" lon="16"><ele>105</ele></rtept></rte></gpx>"""
    assert segments(route, include_elevation=True) == [[[15, 59, 80], [16, 60, 105]]]
    with pytest.raises(ValueError, match="Invalid GPX coordinates"):
        segments(route.replace(b' lon="16"', b""))


def test_order_bounds_and_circular_detection(route_environment: Any) -> None:
    factory, root, hike_id = route_environment
    with factory.begin() as db:
        hike = db.get(Hike, hike_id)
        db.add(
            TrackRoute(
                collection_id=hike.track_collection_id,
                source_id="2",
                position=1,
                digest=store(root, GPX.replace(b'lat="62" lon="18"', b'lat="59" lon="15"')),
                details={"source_order": 1, "stage": "2"},
            )
        )
    with factory() as db:
        hike = db.get(Hike, hike_id)
        result = route_data(db, hike, root, 50)
        assert result["bounds"] == [[15, 59], [18, 62]]
        assert result["start"] == result["finish"] == [15, 59]
        assert result["circular"]
        assert [f["properties"]["sourceId"] for f in result["geojson"]["features"]] == ["1", "2"]
        assert len(result["geojson"]["features"][0]["geometry"]["coordinates"]) == 2


@pytest.mark.parametrize("northbound", [True, False], ids=["archived-nobo", "archived-sobo"])
def test_transfer_preserves_bergslagsleden_labels_in_travel_order(
    tmp_path: Path, northbound: bool
) -> None:
    template_id = ARCHIVED_BERGSLAGSLEDEN_NOBO if northbound else uuid4()
    hike_id = uuid4()
    direction = "backward" if northbound else "forward"
    names = (("Kloten", "Gillersklack"), ("Gillersklack", "Stenkällegården"))
    coordinates = ((15.0, 15.01), (15.01, 15.02))
    hikes: list[dict[str, Any]] = [
        {
            "id": hike_id,
            "track_collection_id": template_id,
            "location_id": None,
            "status": "completed",
            "start_stage": 2 if northbound else 1,
            "end_stage": 1 if northbound else 2,
            "stop_stage": None,
            "actual_start_at": None,
            "actual_end_at": None,
        }
    ]
    templates: list[dict[str, Any]] = [
        {
            "id": template_id,
            "hike_id": hike_id,
            "location_id": None,
            "details": {},
            "source_id": "trail",
        }
    ]
    tracks: list[dict[str, Any]] = []
    original_bytes = []
    for position, (places, span) in enumerate(zip(names, coordinates, strict=True)):
        start, finish = span[::-1] if northbound else span
        start_label, finish_label = places[::-1] if northbound else places
        gpx = f"""<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk>
        <trkseg><trkpt lat="59" lon="{start}"/><trkpt lat="59" lon="{finish}"/></trkseg></trk></gpx>"""
        original_bytes.append(gpx.encode())
        tracks.append(
            {
                "id": uuid4(),
                "collection_id": template_id,
                "source_id": str(position + 1),
                "digest": store(tmp_path, original_bytes[-1]),
                "details": {
                    "source_order": position,
                    "stage": str(position + 1),
                    "start": start_label,
                    "end": finish_label,
                    "source": {"About": f"{start_label} to {finish_label}"},
                },
                "overrides": {"start": start_label, "name": "Editorial title"}
                if position == 0
                else {},
            }
        )
    ids = [row["id"] for row in tracks]
    sources = [row["details"]["source"] for row in tracks]
    rows: dict[str, list[dict[str, Any]]] = {
        "hikes": hikes,
        "hike_translations": [],
        "track_collections": templates,
        "track_routes": tracks,
        "overnight_stays": [],
        "location_countries": [],
        "hiking_locations": [],
        "garmin_points": [],
        "stage_completions": [],
    }

    associations, _ = map_content(rows, tmp_path, {str(hike_id): direction})
    assert [row["id"] for row in tracks] == ids
    assert [row["reverse_geometry"] for row in tracks] == [northbound, northbound]
    assert [row["details"]["source"] for row in tracks] == sources
    assert [track_bytes(tmp_path, row["digest"]) for row in tracks] == original_bytes
    assert tracks[0]["overrides"] == {
        "end" if northbound else "start": "Kloten" if not northbound else "Gillersklack",
        "name": "Editorial title",
    }
    hike = Hike(id=hike_id, status=HikeStatus.COMPLETED, **associations[hike_id])
    selection = SelectedTracks(
        TrackCollection(**templates[0]), tuple(TrackRoute(**row) for row in tracks)
    )
    with Session() as db:
        data = route_data(db, hike, tmp_path, 50, selection=selection)
    features = data["geojson"]["features"]
    expected_labels = [pair[::-1] for pair in names[::-1]] if northbound else list(names)
    assert [feature["properties"]["track_id"] for feature in features] == (
        ids[::-1] if northbound else ids
    )
    assert [
        (feature["properties"]["start"], feature["properties"]["end"]) for feature in features
    ] == expected_labels
    assert data["start"] == [15.02 if northbound else 15.0, 59]
    assert data["finish"] == [15.0 if northbound else 15.02, 59]


def route_numbers(result: dict[str, Any]) -> list[str | None]:
    return [feature["properties"]["stage"] for feature in result["geojson"]["features"]]


def test_contiguous_selection_uses_stable_ids_and_retains_sparse_numbers(
    route_environment: Any,
) -> None:
    factory, root, hike_id = route_environment
    with factory.begin() as db:
        hike = db.get(Hike, hike_id)
        existing = db.query(TrackRoute).one()
        existing.details = {"stage": "27B"}
        ids = [existing.id]
        for position, official in enumerate(("26", "23", None, "11", "2B", "1A"), 1):
            stage_id = uuid4()
            ids.append(stage_id)
            db.add(
                TrackRoute(
                    id=stage_id,
                    position=position,
                    collection_id=existing.collection_id,
                    source_id=str(position + 1),
                    digest=existing.digest,
                    details={"stage": official},
                )
            )
        db.flush()
        hike.start_stage, hike.end_stage = ids[1], ids[4]
    with factory.begin() as db:
        hike = db.get(Hike, hike_id)
        assert route_numbers(route_data(db, hike, root, 50)) == ["26", "23", None, "11"]
        hike.start_stage, hike.end_stage = hike.end_stage, hike.start_stage
        hike.route_direction = RouteDirection.BACKWARD
        assert route_numbers(route_data(db, hike, root, 50)) == ["11", None, "23", "26"]


def test_a_draft_without_geometry_and_an_asset_with_a_bad_digest_fail(
    route_environment: Any,
) -> None:
    factory, root, hike_id = route_environment
    next(root.glob("tracks/*/*.gpx")).write_bytes(b"bad")
    with factory() as db, pytest.raises(ValueError, match="Invalid GPX asset"):
        route_data(db, db.get(Hike, hike_id), root, 50)
    with factory.begin() as db:
        db.delete(db.query(TrackRoute).one())
    with factory() as db, pytest.raises(ValueError, match="no stages"):
        route_data(db, db.get(Hike, hike_id), root, 50)


def test_antimeridian_bounds_are_narrow(route_environment: Any) -> None:
    factory, root, hike_id = route_environment
    with factory.begin() as db:
        route = db.query(TrackRoute).one()
        route.digest = store(
            root,
            GPX.replace(b'lon="15"', b'lon="179"')
            .replace(b'lon="16"', b'lon="-179"')
            .replace(b'lon="17"', b'lon="179.5"')
            .replace(b'lon="18"', b'lon="-179.5"'),
        )
    with factory() as db:
        data = route_data(db, db.get(Hike, hike_id), root, 50)
        assert data["bounds"][1][0] - data["bounds"][0][0] == 2


def test_mixed_file_directions_keep_canonical_endpoint_labels(route_environment: Any) -> None:
    factory, root, hike_id = route_environment

    def gpx(a: float, b: float) -> bytes:
        return (
            f'<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1"><trk><trkseg>'
            f'<trkpt lat="59" lon="{a}"/><trkpt lat="59" lon="{b}"/>'
            "</trkseg></trk></gpx>"
        ).encode()

    with factory.begin() as db:
        first = db.query(TrackRoute).one()
        first.digest = store(root, gpx(15, 14))
        first.reverse_geometry = True
        first.details = {"start": "North", "end": "Join A"}
        db.add(
            TrackRoute(
                collection_id=first.collection_id,
                position=1,
                source_id="2",
                digest=store(root, gpx(15, 16)),
                details={"start": "Join A", "end": "Join B"},
            )
        )
        db.add(
            TrackRoute(
                collection_id=first.collection_id,
                position=2,
                source_id="3",
                reverse_geometry=True,
                digest=store(root, gpx(17, 16)),
                details={"start": "Join B", "end": "South"},
            )
        )
    with factory.begin() as db:
        hike = db.get(Hike, hike_id)
        forward = route_data(db, hike, root, 50)
        assert forward["labels"] == {"start": "North", "finish": "South"}
        assert (forward["start"], forward["finish"]) == ([14, 59], [17, 59])
        hike.route_direction = RouteDirection.BACKWARD
        backward = route_data(db, hike, root, 50)
        assert backward["labels"] == {"start": "South", "finish": "North"}
        assert (backward["start"], backward["finish"]) == ([17, 59], [14, 59])
