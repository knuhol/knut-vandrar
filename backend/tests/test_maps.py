"""GPX route geometry and geographic correctness."""

from collections.abc import Iterator
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy.orm import Session, sessionmaker

from knut_vandrar_backend.database.base import Base
from knut_vandrar_backend.database.session import create_database_engine
from knut_vandrar_backend.maps.geometry import bounds, distance, route_data, segments
from knut_vandrar_backend.models.enums import RouteDirection
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.track import TrackCollection, TrackRoute
from knut_vandrar_backend.tracks.gpx import store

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


def test_distance_uses_metres_and_ignores_height_across_the_dateline() -> None:
    assert distance([179, 0, 100], [-179, 0]) == pytest.approx(222_390.16, abs=0.01)
    assert distance([15, 60, 400], [15, 60, 100]) == 0


def test_bounds_unwrap_the_dateline_and_keep_the_same_frame_for_equal_gaps() -> None:
    assert bounds([[179, 2], [-179, -3]]) == [[179, -3], [181, 2]]
    assert bounds([[0, -4], [180, 5]]) == [[0, -4], [180, 5]]
    assert bounds([[-15, 4], [-15, 7]]) == [[-15, 4], [-15, 7]]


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


def test_segment_validation_preserves_error_order_and_optional_elevation() -> None:
    high_point = b'<trkpt lat="86" lon="15"/>'
    first = b'<trkpt lat="59" lon="15"/>'
    second = b'<trkpt lat="60" lon="16"/>'

    with pytest.raises(ValueError, match="single-point"):
        segments(GPX.replace(first, high_point).replace(second, b""))

    with pytest.raises(ValueError, match="Web Mercator"):
        segments(GPX.replace(first, high_point))

    with_height = GPX.replace(first, b'<trkpt lat="59" lon="15"><ele>12.75</ele></trkpt>')
    assert segments(with_height)[0] == [[15, 59], [16, 60]]
    assert segments(with_height, include_elevation=True)[0] == [[15, 59, 12.75], [16, 60]]
