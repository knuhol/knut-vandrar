from uuid import UUID

from fastapi.testclient import TestClient

from knut_vandrar_backend.main import app
from knut_vandrar_backend.models.location_photo import LocationCover
from tests.helpers import _save_translation, prepare_location


def test_transition_only_requirements(editor_client: TestClient, reader_client: TestClient) -> None:
    from tests.test_kv55_domain import location

    place = location(editor_client)
    path = f"/api/locations/{place}"
    publish = path + "/publication"
    response = editor_client.post(publish, json={"published": True})
    assert response.status_code == 422
    assert {problem["loc"][0] for problem in response.json()["detail"]} == {"cover", "tag_ids"}
    for locale in ("en", "sv"):
        assert _save_translation(
            editor_client, "location", "name", place, locale, "Test"
        ).is_success
    assert editor_client.patch(
        path,
        json={
            "changes": [
                {"path": ["source", "description_markdown"], "before": None, "value": "**Les**"}
            ]
        },
    ).is_success
    prepare_location(editor_client, UUID(place))
    assert editor_client.post(publish, json={"published": True}).is_success
    with app.state.testing_session_local.begin() as db:
        db.delete(db.get_one(LocationCover, UUID(place)))
    assert editor_client.post(publish, json={"published": True}).is_success
    assert reader_client.get(path + "?locale=cs").json()["description_markdown"] == "**Les**"
    assert reader_client.get(path + "?locale=en").json()["description_markdown"] is None
    assert editor_client.post(publish, json={"published": False}).is_success
    assert editor_client.post(publish, json={"published": True}).status_code == 422
