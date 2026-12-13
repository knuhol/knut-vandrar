"""Stopping fixes locate the correct oriented GPX segment and edge."""

from typing import Any
from uuid import UUID

import pytest

from knut_vandrar_backend.maps.geometry import distance
from knut_vandrar_backend.maps.progress import project_stop, route_metrics

STAGES = [UUID(int=index) for index in range(1, 4)]


def features() -> list[dict[str, Any]]:
    sections = [
        [[[15, 59, 0], [15.01, 59, 10]], [[15.02, 59, 30], [15.03, 59, 40]]],
        [[[15.03, 59, 40], [15.04, 59, 50], [15.05, 59, 70]]],
        [[[15.05, 59, 70], [15.06, 59, 50]]],
    ]
    return [
        {"properties": {"track_id": stage}, "geometry": {"coordinates": lines}}
        for stage, lines in zip(STAGES, sections, strict=True)
    ]


def test_stop_locates_the_selected_stage_and_segment() -> None:
    stop = project_stop(features(), 59.00001, 15.045, STAGES[1])
    assert stop is not None
    assert stop.coordinates == pytest.approx([15.045, 59])
    assert (stop.line, stop.edge) == (2, 1)


def test_distant_coordinate_is_projected_and_unknown_stage_has_no_candidate() -> None:
    assert project_stop(features(), 59, 15.04, UUID(int=99)) is None
    stop = project_stop(features(), 63, 18, STAGES[1])
    assert stop and stop.offset_metres > 1000
    with pytest.raises(ValueError, match="Invalid"):
        project_stop(features(), float("nan"), 15, STAGES[1])


def test_stop_clips_distance_and_ascent_without_counting_segment_gaps() -> None:
    itinerary = features()
    lines = [line for stage in itinerary for line in stage["geometry"]["coordinates"]]
    stop = project_stop(itinerary, 59, 15.045)
    assert stop and stop.stage_id == STAGES[1]
    clipped, ascent = route_metrics(lines, stop)
    assert clipped == pytest.approx(
        distance([15, 59], [15.01, 59]) + distance([15.02, 59], [15.045, 59]), abs=0.1
    )
    assert ascent == pytest.approx(40)
    assert project_stop(itinerary, 59, 15.03) is None


def test_clipped_ascent_does_not_depend_on_elevation_beyond_the_stop() -> None:
    itinerary = features()
    itinerary[1]["geometry"]["coordinates"] = [
        [[15.03, 59, 40], [15.04, 59, 50]],
        [[15.05, 59, 70], [15.06, 59]],
    ]
    lines = [line for stage in itinerary for line in stage["geometry"]["coordinates"]]
    boundary = project_stop(itinerary, 59, 15.05, STAGES[1])
    assert boundary and boundary.fraction == 0
    assert route_metrics(lines, boundary)[1] == pytest.approx(30)
    missing = project_stop(itinerary, 59, 15.055, STAGES[1])
    assert missing and missing.fraction > 0
    assert route_metrics(lines, missing)[1] is None


def test_antimeridian_crossing_uses_short_edge_and_ignores_duplicate_point() -> None:
    line = [[179.0, 60.0], [179.0, 60.0], [-179.0, 60.0]]
    route = [{"properties": {"track_id": STAGES[0]}, "geometry": {"coordinates": [line]}}]

    stop = project_stop(route, 60.0, 180.0)

    assert stop is not None
    assert stop.edge == 1
    assert stop.fraction == pytest.approx(0.5)
    assert stop.coordinates == pytest.approx([-180.0, 60.0])


def test_shared_stage_boundary_requires_a_stage_choice() -> None:
    route = features()

    assert project_stop(route, 59, 15.03) is None
    selected = project_stop(route, 59, 15.03, STAGES[1])

    assert selected is not None
    assert selected.stage_id == STAGES[1]
    assert selected.fraction == pytest.approx(0)
