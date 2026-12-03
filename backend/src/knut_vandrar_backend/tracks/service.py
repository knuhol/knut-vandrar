"""Incremental draft persistence and atomic publication of reviewed collections."""

import re
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from knut_vandrar_backend.models.track import TrackCollection, TrackDraft, TrackRoute
from knut_vandrar_backend.tracks.gpx import clean_name, endpoints, normalize, store, track_path

FIELDS = ("name", "stage", "start", "end")


class MissingStagedRoute(FileNotFoundError):
    """The review can recover its staged route from the original ZIP."""


def ingest(data: dict[str, Any], item: dict[str, Any], staging: Path) -> None:
    if "collection_name" in item:
        data["source_name"] = item["collection_name"]
        data["expected"] = item["expected"]
        data["membership_complete"] = item.get("membership_complete", True)
        return
    identifier = item["source_id"]
    if identifier not in data["seen"]:
        data["seen"].append(identifier)
    if "error" in item:
        data["errors"][identifier] = item["error"]
        return
    metadata = item["metadata"]
    name = clean_name(metadata["RouteName"])
    start, end = endpoints(metadata.get("About", ""))
    if start is None:
        start, end = endpoints(name)
    content, geometry = normalize(Path(item["path"]).read_bytes(), name)
    digest = store(staging, content)
    previous = data["routes"].get(identifier, {})
    stage_match = re.search(r"(\d+[\w.]*)$", name)
    source = {
        "name": name,
        "stage": stage_match.group(1) if stage_match else "",
        "start": start,
        "end": end,
        "order": item["source_order"],
        "source_order": item["source_order"],
        "source": metadata,
        "source_digest": digest,
        "geometry": geometry,
    }
    changed = (
        previous.get("details") != source
        or previous.get("details", {}).get("source_digest", previous.get("digest")) != digest
    )
    data["routes"][identifier] = {
        "details": source,
        "digest": digest,
        "overrides": {
            key: value for key, value in previous.get("overrides", {}).items() if key != "order"
        },
        "reviewed": False if changed else previous.get("reviewed", False),
    }
    data["errors"].pop(identifier, None)


def publish(db: Session, draft: TrackDraft, staging: Path, media_root: Path) -> TrackCollection:
    data = draft.data
    routes = data["routes"]
    if (
        not data.get("discovered")
        or not routes
        or any(not route["reviewed"] for route in routes.values())
    ):
        raise ValueError("Finish discovery and review all downloaded stages first")
    collection = TrackCollection(
        source_id=draft.source_id,
        name=data["name"],
        direction=data["direction"],
        details={
            "source_name": data.get("source_name"),
            "admin_library": True,
            "staged": len(routes) > 1,
            "membership_complete": True,
        },
    )
    db.add(collection)
    db.flush()
    for identifier, route in routes.items():
        try:
            raw = track_path(staging, route["digest"]).read_bytes()
        except FileNotFoundError as error:
            raise MissingStagedRoute from error
        # Apply editorial names to the downloadable file too.
        content, _ = normalize(raw, route["overrides"].get("name", route["details"]["name"]))
        db.add(
            TrackRoute(
                collection_id=collection.id,
                source_id=identifier,
                details=route["details"],
                overrides=route["overrides"],
                digest=store(media_root, content),
            )
        )
    db.delete(draft)
    return collection
