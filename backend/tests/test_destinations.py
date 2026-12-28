from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from knut_vandrar_backend.api.schemas.destination import Destination
from knut_vandrar_backend.api.schemas.location import RatingWrite
from knut_vandrar_backend.locations.classification import Terrain
from knut_vandrar_backend.locations.discovery import recommendations
from knut_vandrar_backend.models.enums import LocationKind
from knut_vandrar_backend.models.hike import Hike
from knut_vandrar_backend.models.location import HikingLocation
from knut_vandrar_backend.models.location_photo import LocationCover
from tests.helpers import _db_session, _save_translation, prepare_location
from tests.test_kv55_domain import location, publishable_plan
from tests.test_location_geometry import BOUNDARY


def test_filters_and_publication(
    postgres_editor_client: TestClient, postgres_reader_client: TestClient
) -> None:
    editor = postgres_editor_client
    reader = postgres_reader_client
    key = location(editor)
    path = f"/api/locations/{key}"
    payload = {
        "kind": "area",
        "country_codes": ["SE"],
        "source": {"name": "Park", "description_markdown": "Les"},
        "ratings": {"facilities": 0, "public_transport": -1, "difficulty": 2, "resupplies": 7},
        "hiking_months": list(range(1, 13)),
        "water_sources_status": "known",
        "water_sources": ["tap"],
    }
    result = editor.put(path, json=payload)
    assert result.is_success, result.text
    for language in ("sv", "en"):
        assert _save_translation(editor, "location", "name", key, language, "Park").is_success
    assert _save_translation(
        editor, "location", "description_markdown", key, "en", "Forest"
    ).is_success
    assert reader.get(path + "/destination").status_code == 404
    assert reader.get(path + "/preview").status_code == 401
    assert reader.get(path + "/availability").status_code == 401
    assert editor.get(path + "/availability").json()["public_locales"] == []
    assert editor.get(path + "/preview").json()["location"]["description_markdown"] == "Forest"
    assert editor.get("/api/locations/collection").json() == []
    assert editor.get("/api/locations/collection?cards_only=true").json() == []
    assert editor.get("/api/locations/collection-geometry").json() == {}
    assert reader.get("/api/locations/recommendations").json()["locations"] == []
    prepare_location(editor, UUID(key))
    with _db_session(editor) as db:
        location_row = db.get_one(HikingLocation, UUID(key))
        location_row.polygon = dict(BOUNDARY)
        location_row.area_m2 = 61e6
        db.commit()
    assert editor.post(path + "/publication", json={"published": True}).is_success
    assert editor.get(path + "/availability").json()["public_locales"] == ["cs", "en", "sv"]
    result = reader.get(path + "/destination").json()
    assert result["geometry"] == BOUNDARY and result["area_m2"] == 61e6
    assert result["location"]["description_markdown"] == "Forest"
    assert (
        reader.get(path + "/destination?locale=sv").json()["location"]["description_markdown"]
        is None
    )
    cover = result["cover_id"]
    assert reader.get(result["cover_url"]).is_success
    assert editor.put(
        path + "/photos/selection", json={"featured": {"expected": [], "ids": [cover]}}
    ).is_success
    query = "/api/locations/collection?min_facilities=0&max_difficulty=2&water_sources=tap&hiking_months=1&hiking_months=2&terrain=lowland"
    item = reader.get(query).json()[0]
    assert item["matches"] and not item["failures"]
    assert item["featured"][0]["id"] == cover
    cards = reader.get(query + "&cards_only=true").json()
    assert cards == [{**item, "geometry": None, "featured": [], "gallery_count": 0, "hikes": []}]
    assert reader.get("/api/locations/collection-geometry").json() == {key: BOUNDARY}
    assert reader.get(
        query + "&waymarking=waymarked&waymarking=partly_waymarked&waymarking=unmarked"
    ).json()[0]["matches"]
    item = reader.get(
        query
        + "&waymarking=unmarked&min_maintenance=0&min_public_transport=0&water_sources=shop&min_resupplies=8&overnight_options=tent"
    ).json()[0]
    assert not item["matches"]
    assert {f["criterion"]: f["reason"] for f in item["failures"]} == {
        "maintenance": "unrated",
        "public_transport": "not_applicable",
        "resupplies": "outside_range",
        "water_sources": "unavailable",
        "overnight_options": "unknown",
        "waymarking": "unknown",
    }
    assert reader.get(query + "&hiking_months=13").status_code == 422
    with _db_session(editor) as db:
        db.delete(db.get_one(LocationCover, UUID(key)))
        db.commit()
    recommended = reader.get("/api/locations/recommendations").json()["locations"][0]
    assert "score" not in recommended and recommended["cover_id"] is None
    assert recommended["cover_url"].endswith("fallback/cover-image?terrain=lowland")
    assert reader.get(query).json()[0]["matches"]


def test_associated_hikes(editor_client: TestClient, reader_client: TestClient) -> None:
    hike_id, _, _ = publishable_plan(editor_client)
    place = editor_client.get("/api/hikes/" + hike_id).json()["location"]["id"]
    path = f"/api/locations/{place}/destination?locale=cs"
    hike = reader_client.get(path).json()["hikes"][0]
    assert hike["id"] == hike_id and hike["actual_end_at"] is None
    with _db_session(editor_client) as db:
        db.get_one(Hike, UUID(hike_id)).private = True
        db.commit()
    assert reader_client.get(path).json()["hikes"] == []
    assert editor_client.get(path).json()["hikes"] == []


def test_season_pools(editor_client: TestClient) -> None:
    key = location(editor_client)
    base = Destination.model_validate(
        editor_client.get(f"/api/locations/{key}/preview?locale=cs").json()
    )

    def place(
        terrain: Terrain, month: int, score: int, title: str, trail: bool = False
    ) -> Destination:
        item = base.model_copy(deep=True)
        item.location.id = uuid4()
        item.location.name = title
        if trail:
            item.location.kind = LocationKind.TRAIL
        item.location.hiking_months = [month]
        item.location.ratings = RatingWrite(difficulty=10, maintenance=score, facilities=-1)
        item.terrain = terrain

        return item

    a = place(Terrain.LOWLAND, 12, 6, "B")
    b = place(Terrain.LOWLAND, 12, 6, "A")
    trail = place(Terrain.LOWLAND, 12, 0, "T", True)
    mountain = place(Terrain.MOUNTAIN, 1, 10, "M")
    other = place(Terrain.MOUNTAIN, 12, 1, "D")
    excluded = place(Terrain.MOUNTAIN, 12, 10, "E")
    excluded.location.ratings = RatingWrite(facilities=-1, difficulty=10)
    titles = {p.location.id: p.location.name for p in (a, b, trail, mountain, other, excluded)}
    assert recommendations([a, trail, b, mountain, excluded], 12, titles) == (
        "winter",
        [trail, b, a],
    )
    assert recommendations([a, trail, b, mountain, other], 12, titles) == (
        "winter",
        [trail, b, other],
    )
    assert recommendations([a, mountain], 12, titles) == ("winter", [a, mountain])
    for month, season in [(3, "spring"), (8, "summer"), (11, "autumn")]:
        assert recommendations([a, mountain], month, titles) == (season, [])


def test_missing_or_corrupt_stage_omits_only_its_whole_trail(
    postgres_editor_client: TestClient, postgres_reader_client: TestClient, tmp_path: Path
) -> None:
    from hashlib import sha256

    from knut_vandrar_backend.tracks.gpx import track_path
    from tests.test_hike_imports import archive
    from tests.test_kv55_domain import GPX, file

    editor, reader = postgres_editor_client, postgres_reader_client
    middle = GPX.replace(b"Test route", b"Middle")
    bundle = archive(
        ("01.gpx", GPX), ("02.gpx", middle), ("03.gpx", GPX.replace(b"Test route", b"End"))
    )

    def trail(data: dict[str, str]) -> str:
        place = location(editor)
        path = "/api/locations/" + place
        template = editor.post(
            "/api/track-collections",
            json={"name": place, "location_id": place, "orientation": "preserve", "file": data},
        )
        assert template.is_success, template.text
        assert editor.put(
            path,
            json={
                "kind": "trail",
                "source": {"name": "Trail"},
                "country_codes": ["SE"],
                "main_template_id": template.json()["id"],
            },
        ).is_success
        for locale in ("en", "sv"):
            assert _save_translation(editor, "location", "name", place, locale, "Trail").is_success
        prepare_location(editor, UUID(place))
        assert editor.post(path + "/publication", json={"published": True}).is_success

        return place

    affected = trail(file(bundle, "stages.zip"))
    good = trail(file())
    url = f"/api/locations/{affected}/destination"
    geometry_url = "/api/locations/collection-geometry"
    original = reader.get(url).json()["geometry"]
    assert len(original["coordinates"]) == 3
    assert reader.get(geometry_url).json()[affected] == original
    stage = track_path(tmp_path / "media", sha256(middle).hexdigest())
    stage.unlink()
    for attempt in range(2):
        if attempt:
            stage.write_bytes(b"corrupt")
        items = {
            item["location"]["id"]: item
            for item in reader.get("/api/locations/collection?terrain=mountain").json()
        }
        assert len(items) == 2 and items[good]["geometry"]["coordinates"]
        assert items[affected]["geometry"] is None and not items[affected]["matches"]
        assert items[affected]["failures"][0]["criterion"] == "terrain"
        assert reader.get(url).json()["geometry"] is None
        assert reader.get(geometry_url).json() == {good: items[good]["geometry"]}
    stage.write_bytes(middle)
    assert reader.get(url).json()["geometry"] == original
    assert reader.get(geometry_url).json()[affected] == original


def test_missing_featured_thumbnail_is_local_to_one_photo(
    postgres_editor_client: TestClient,
    postgres_reader_client: TestClient,
    caplog: pytest.LogCaptureFixture,
) -> None:
    from knut_vandrar_backend.media.inventory import media_references
    from knut_vandrar_backend.models.location_photo import LocationPhoto
    from tests.helpers import _png_image

    editor, reader = postgres_editor_client, postgres_reader_client

    def published_area() -> str:
        key = location(editor)
        for locale in ("en", "sv"):
            assert _save_translation(editor, "location", "name", key, locale, "Area").is_success
        prepare_location(editor, UUID(key))
        assert editor.post(f"/api/locations/{key}/publication", json={"published": True}).is_success

        return key

    affected, other = published_area(), published_area()
    path = f"/api/locations/{affected}"
    gallery = path + "/photos"
    healthy = editor.get(gallery).json()["cover_id"]
    damaged = editor.post(gallery, content=_png_image((72, 48))).json()["id"]
    assert editor.put(
        gallery + "/selection", json={"featured": {"ids": [damaged, healthy], "expected": []}}
    ).is_success
    other_before = reader.get(f"/api/locations/{other}/destination").json()
    with _db_session(editor) as db:
        photo = db.get_one(LocationPhoto, UUID(damaged))
        del photo.derivatives["thumbnail"]
        db.commit()

    collection = reader.get("/api/locations/collection")
    assert collection.status_code == 200
    places = {item["location"]["id"]: item for item in collection.json()}
    assert places[other] == other_before
    assert [item["id"] for item in places[affected]["featured"]] == [healthy]
    assert reader.get(path + "/destination").json() == places[affected]
    assert damaged in caplog.text
    assert editor.get(gallery).status_code == 503
    with (
        _db_session(editor) as db,
        pytest.raises(ValueError, match="Incomplete standard photo derivative metadata"),
    ):
        media_references(db.connection())
