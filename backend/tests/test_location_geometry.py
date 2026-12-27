import json
from uuid import UUID, uuid4

import pytest
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from alembic import command
from knut_vandrar_backend.locations.geometry import covers, read_polygon
from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.tracking.discovery import _unique_area
from tests.test_kv55_domain import file, location

BOUNDARY = {
    "type": "Polygon",
    "coordinates": [
        [[15, 59], [15.05, 59.00001], [15.1, 59], [15.1, 59.1], [15, 59.1], [15, 59]],
        [[15.01, 59.01], [15.02, 59.01], [15.02, 59.02], [15.01, 59.01]],
    ],
}


def test_upload_replace_and_remove(editor_client: TestClient, reader_client: TestClient) -> None:
    place = location(editor_client)
    path = f"/api/locations/{place}/polygon"
    data = json.dumps({"type": "Feature", "geometry": BOUNDARY}).encode()
    params = {"expected": "none", "filename": "boundary.geojson"}
    assert reader_client.put(path, params=params, content=data).status_code == 401
    first = editor_client.put(path, params=params, content=data)
    assert first.is_success, first.text
    assert first.json()["polygon_filename"] == "boundary.geojson"
    preview = editor_client.get(f"/api/locations/{place}/preview?locale=cs").json()
    assert preview["location"]["polygon_filename"] is None
    assert preview["geometry"] == BOUNDARY
    conflict = editor_client.put(path, params=params, content=data)
    assert conflict.status_code == 412
    assert conflict.json()["detail"] == {
        "code": "polygon_changed",
        "polygon_revision": first.json()["polygon_revision"],
        "polygon_filename": "boundary.geojson",
    }
    params["expected"] = first.json()["polygon_revision"]
    for bad in [
        b"{}",
        b"not geojson",
        b'{"type":"Polygon","coordinates":[[[0,0],[1,1],[0,1],[1,0],[0,0]]]}',
        b'{"type":"Polygon","coordinates":[[[0,0],[1,1],[0,1],[0,999]]]}',
    ]:
        assert editor_client.put(path, params=params, content=bad).status_code == 422
    with app.state.testing_session_local.begin() as db:
        saved = db.get_one(HikingLocation, UUID(place))
        assert saved.polygon == BOUNDARY
        assert 60e6 < saved.area_m2 < 65e6
        assert _unique_area(db, 15, 59) is None
        saved.published = True
        db.flush()
        assert _unique_area(db, 15, 59) == saved.id
        assert _unique_area(db, 15.018, 59.012) is None
        overlap = HikingLocation(published=True, kind="area", polygon=BOUNDARY)
        db.add(overlap)
        db.flush()
        assert _unique_area(db, 15, 59) is None
    second = editor_client.put(path, params={**params, "optimize": "true"}, content=data)
    assert second.is_success
    with app.state.testing_session_local() as db:
        assert len(db.get_one(HikingLocation, UUID(place)).polygon["coordinates"][0]) == 5
    assert editor_client.delete(path, params=params).status_code == 412
    assert (
        editor_client.delete(
            path, params={"expected": second.json()["polygon_revision"]}
        ).status_code
        == 204
    )
    assert editor_client.get(f"/api/locations/{place}").json()["polygon_filename"] is None
    stale = editor_client.put(path, params=params, content=data)
    assert stale.status_code == 412
    assert stale.json()["detail"] == {
        "code": "polygon_changed",
        "polygon_revision": "none",
        "polygon_filename": None,
    }


def test_template_must_belong_to_trail(editor_client: TestClient) -> None:
    place = location(editor_client)
    template = editor_client.post(
        "/api/track-collections",
        json={"location_id": place, "orientation": "preserve", "file": file()},
    ).json()["id"]
    payload = {"source": {"name": "Trail"}, "country_codes": ["SE"], "main_template_id": template}
    path = f"/api/locations/{place}"
    assert editor_client.put(path, json={**payload, "kind": "area"}).status_code == 422
    assert (
        editor_client.put("/api/locations/" + location(editor_client), json=payload).status_code
        == 422
    )
    assert editor_client.put(path, json=payload).json()["main_template_id"] == template
    geometry = editor_client.get(path + "/preview?locale=cs").json()["geometry"]
    assert geometry["type"] == "MultiLineString" and geometry["coordinates"]
    assert (
        editor_client.patch(
            path,
            json={"changes": [{"path": ["main_template_id"], "before": template, "value": None}]},
        ).json()["main_template_id"]
        is None
    )


def test_date_line_and_holes() -> None:
    geo, _ = read_polygon(
        b'{"type":"Polygon","coordinates":[[[179,65],[-179,65],[-179,66],[179,66],[179,65]]]}', True
    )
    assert covers(geo, -179.5, 65.5) and covers(geo, 179.5, 65.5)
    assert not covers(geo, 0, 65.5)
    with pytest.raises(ValueError):
        read_polygon(b'{"type":"FeatureCollection","features":[{},{}]}', False)


def test_bounds_migration(empty_postgres: Engine) -> None:
    with empty_postgres.begin() as db:
        config = Config("alembic.ini")
        config.attributes["connection"] = db
        command.upgrade(config, "beta_009_locations")
        for published in (True, False):
            db.execute(
                text(
                    "INSERT INTO hiking_locations(id,kind,published,discovery_bounds) VALUES (:id,'area',:published,:bounds)"
                ),
                dict(
                    id=uuid4(),
                    published=published,
                    bounds=json.dumps(dict(west=170, east=-170, south=60, north=62)),
                ),
            )
        command.upgrade(config, "head")
        rows = db.execute(
            text("SELECT published,polygon FROM hiking_locations ORDER BY published")
        ).all()
        assert [row.published for row in rows] == [False, True]
        for row in rows:
            assert covers(row.polygon, -175, 61) and covers(row.polygon, 170, 60)
            assert not covers(row.polygon, 10, 61)


@pytest.mark.parametrize("latitude", [56.0, 68.0])
def test_dense_boundary_simplification(latitude: float) -> None:
    import math

    from knut_vandrar_backend.locations.geometry import shape

    ring = []
    for step in range(2000):
        angle = math.tau * step / 2000
        radius = 0.05 + 0.006 * math.cos(7 * angle)
        ring.append([18 + radius * math.cos(angle), latitude + radius * math.sin(angle)])
    ring.append(ring[0])
    data = json.dumps({"type": "Polygon", "coordinates": [ring]}).encode()
    original, area = read_polygon(data, False)
    optimized, smaller_area = read_polygon(data, True)
    assert original["coordinates"] == [ring]
    assert len(shape(optimized).exterior.coords) < len(ring) // 2
    assert abs(smaller_area - area) / area < 0.01
    assert covers(optimized, 18, latitude)
    assert not covers(optimized, 19, latitude)


def test_stale_type_change_cannot_remove_a_newer_boundary(
    postgres_editor_client: TestClient,
) -> None:
    client = postgres_editor_client
    path = "/api/locations/" + location(client)
    url = path + "/polygon"
    data = json.dumps(BOUNDARY).encode()
    first = client.put(
        url, params={"expected": "none", "filename": "old.geojson"}, content=data
    ).json()
    new = client.put(
        url, params={"expected": first["polygon_revision"], "filename": "new.geojson"}, content=data
    ).json()
    change = {"changes": [{"path": ["kind"], "before": "area", "value": "trail"}]}
    assert client.patch(path, json=change).status_code == 409
    assert (
        client.put(
            path, json={"kind": "trail", "source": {"name": "Trail"}, "country_codes": ["SE"]}
        ).status_code
        == 409
    )
    assert client.delete(url, params={"expected": first["polygon_revision"]}).status_code == 412
    saved = client.get(path + "?locale=cs").json()
    assert saved["kind"] == "area" and saved["polygon_revision"] == new["polygon_revision"]
    assert client.get(path + "/preview?locale=cs").json()["geometry"] == BOUNDARY
    assert client.delete(url, params={"expected": new["polygon_revision"]}).status_code == 204
    assert client.patch(path, json=change).json()["kind"] == "trail"
