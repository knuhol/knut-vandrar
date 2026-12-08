"""One-time content transfer from a restored Alpha snapshot into an empty KV-55 database."""

import argparse
import json
import re
from collections import defaultdict
from pathlib import Path
from typing import Any
from uuid import UUID

from sqlalchemy import (
    JSON,
    Column,
    Connection,
    MetaData,
    Table,
    create_engine,
    delete,
    func,
    select,
    text,
    update,
)
from sqlalchemy.engine import make_url
from sqlalchemy.schema import sort_tables

import knut_vandrar_backend.models  # noqa: F401
from knut_vandrar_backend.maps.geometry import distance, segments, track_bytes
from knut_vandrar_backend.maps.progress import project_stop

SOURCE_REVISIONS = frozenset({"056_unified_photo_storage", "057_featured_gallery"})
DESTINATION_REVISION = "058_kv55_featured_gallery"
SEED_TABLES = frozenset(
    {
        "info_card_types",
        "languages",
        "pages",
        "tag_groups",
        "translation_configurations",
        "field_translations",
        "page_locales",
        "tags",
        "translation_field_policies",
        "tag_translations",
    }
)
RETIRED_TABLES = frozenset(
    {"track_drafts", "legacy_translation_configuration_snapshots", "alembic_version"}
)
HIKES = "hikes"
TEMPLATES = "track_collections"
STAGES = "track_routes"
ASSOCIATION = ("track_collection_id", "route_direction", "start_stage", "end_stage", "stop_stage")
ARCHIVED_BERGSLAGSLEDEN_NOBO = UUID("726473cd-c127-435a-87d3-f9e0622fb7a7")


def read(db: Connection, table: Table) -> list[dict[str, Any]]:
    return [dict(row) for row in db.execute(select(table)).mappings()]


def canonical_orientation(
    endpoints: list[tuple[list[float], list[float]]],
) -> list[bool]:
    """Minimize gaps between successive stages. Prefer the stored direction on ties."""
    if len(endpoints) < 2:
        return [False] * len(endpoints)
    options: list[tuple[float, int, list[bool]]] = [(0.0, 0, [False]), (0.0, 1, [True])]
    for previous, current in zip(endpoints, endpoints[1:], strict=False):
        candidates = []
        for reverse in (False, True):
            candidates.append(
                min(
                    (
                        total + distance(previous[not flags[-1]], current[reverse]),
                        flips + reverse,
                        [*flags, reverse],
                    )
                    for total, flips, flags in options
                )
            )
        options = candidates
    return min(options)[2]


def number(stage: dict[str, Any]) -> str:
    return str((stage["details"] | (stage.get("overrides") or {})).get("stage") or "").strip()


def stage_positions(stages: list[dict[str, Any]], display: int | str) -> list[int]:
    if isinstance(display, str):
        return [i for i, stage in enumerate(stages) if number(stage) == display]
    return [
        i
        for i, stage in enumerate(stages)
        if (match := re.match(r"^\d+", number(stage))) and int(match.group()) == display
    ]


def approved_direction(title: str) -> str | None:
    normalized = title.strip().casefold()
    if normalized in {"syöte: our first finnish national park", "syöte 2021"}:
        return "forward"
    if normalized == "bergslagsleden: my first thru-hike":
        return "forward"
    if normalized == "bergslagsleden: back to a quieter routine":
        return "backward"
    return None


def infer_from_overnights(
    stages: list[dict[str, Any]],
    geometries: dict[UUID, list[list[list[float]]]],
    stays: list[dict[str, Any]],
) -> str | None:
    itinerary = []
    for stage in stages:
        lines = geometries[stage["id"]]
        if stage["reverse_geometry"]:
            lines = [line[::-1] for line in lines[::-1]]
        itinerary.append(
            {"geometry": {"coordinates": lines}, "properties": {"track_id": stage["id"]}}
        )
    positions = []
    for stay in sorted(stays, key=lambda row: row["overnight_dates"]):
        if stay["deleted"] or not stay["overnight_dates"]:
            continue
        projection = project_stop(itinerary, stay["latitude"], stay["longitude"])
        if projection and projection.offset_metres < 300:
            positions.append((projection.line, projection.edge, projection.fraction))
    distinct = set(positions)
    if len(distinct) >= 2:
        if positions == sorted(positions):
            return "forward"
        if positions == sorted(positions, reverse=True):
            return "backward"
    return None


def infer_hike_direction(
    row: dict[str, Any],
    title: str,
    stages: list[dict[str, Any]],
    ends: dict[UUID, tuple[list[float], list[float]]],
    override: str | None,
    geometries: dict[UUID, list[list[list[float]]]],
    stays: list[dict[str, Any]],
) -> str:
    approved = override or approved_direction(title)
    if approved:
        return approved
    lower, upper = row["start_stage"], row["end_stage"]
    if lower is not None and upper is not None and lower != upper:
        start, end = stage_positions(stages, lower), stage_positions(stages, upper)
        if start and end and max(start) < min(end):
            return "forward"
        if start and end and min(start) > max(end):
            return "backward"
    selected = stages
    if lower is not None and upper is not None:
        anchors = stage_positions(stages, lower) + stage_positions(stages, upper)
        if anchors:
            selected = stages[min(anchors) : max(anchors) + 1]
    first = selected[0]
    last = selected[-1]
    begin = ends[first["id"]][bool(first["reverse_geometry"])]
    finish = ends[last["id"]][not last["reverse_geometry"]]
    cost = {"forward": 0.0, "backward": 0.0}
    samples = 0
    for prefix, candidate in (("start", begin), ("end", finish)):
        lon, lat = row[f"{prefix}_longitude"], row[f"{prefix}_latitude"]
        if lon is None or lat is None:
            continue
        pin = [float(lon), float(lat)]
        alternative = finish if prefix == "start" else begin
        cost["forward"] += distance(pin, candidate)
        cost["backward"] += distance(pin, alternative)
        samples += 1
    best, other = sorted(cost, key=cost.__getitem__)
    if samples and cost[best] + 30 < cost[other] and cost[best] < cost[other] / 2:
        return best
    if direction := infer_from_overnights(selected, geometries, stays):
        return direction
    raise ValueError(f"Confirm the route direction for hike {row['id']} ({title}).")


def route_scope(
    row: dict[str, Any],
    direction: str,
    stages: list[dict[str, Any]],
) -> dict[str, Any]:
    result: dict[str, Any] = {"route_direction": direction}
    for key in ("start_stage", "end_stage", "stop_stage"):
        value = row[key]
        if value is None:
            result[key] = None
            continue
        matches = stage_positions(stages, value)
        if not matches or (key == "stop_stage" and len(matches) != 1):
            raise ValueError(f"Confirm the {key} mapping for hike {row['id']}.")
        first = (key == "start_stage") == (direction == "forward")
        result[key] = stages[matches[0] if first or key == "stop_stage" else matches[-1]]["id"]
    return result


def protect_archived_stage_result(stage: dict[str, Any], hike_status: str) -> None:
    if stage["override_status"] == "skipped":
        raise ValueError(
            f"Confirm the saved Skipped result for {stage['hike_id']} / {stage['track_id']}."
        )
    if stage["override_status"] is not None:
        return
    completion_at = stage["automatic_at"]
    # Preserve the legacy effective result without claiming it as eligible crossing evidence.
    stage["override_status"] = (
        "completed" if completion_at is not None or hike_status == "completed" else "pending"
    )
    stage["override_at"] = completion_at
    stage["automatic_at"] = None


def normalize_archived_endpoint_labels(stage: dict[str, Any]) -> None:
    if stage["collection_id"] != ARCHIVED_BERGSLAGSLEDEN_NOBO or not stage["reverse_geometry"]:
        return
    # This reviewed archive stores the names in GPX order. The editor expects canonical order.
    endpoints = {"start": "end", "end": "start"}
    for field in ("details", "overrides"):
        if metadata := stage.get(field):
            stage[field] = {endpoints.get(key, key): value for key, value in metadata.items()}


def map_content(
    rows: dict[str, list[dict[str, Any]]],
    root: Path,
    overrides: dict[str, str],
) -> tuple[dict[UUID, dict[str, Any]], list[str]]:
    titles = {
        row["hike_id"]: row["title"]
        for row in rows["hike_translations"]
        if row["locale_code"] == "en"
    }
    hikes_by_template: dict[UUID, list[dict[str, Any]]] = defaultdict(list)
    for hike in rows[HIKES]:
        if hike["status"] not in ("completed", "aborted"):
            raise ValueError(f"Confirm the initial lifecycle for hike {hike['id']}.")
        if hike["track_collection_id"] is not None:
            hikes_by_template[hike["track_collection_id"]].append(hike)
    stages_by_template: dict[UUID, list[dict[str, Any]]] = defaultdict(list)
    ends: dict[UUID, tuple[list[float], list[float]]] = {}
    geometries: dict[UUID, list[list[list[float]]]] = {}
    stays_by_hike: dict[UUID, list[dict[str, Any]]] = defaultdict(list)
    for stay in rows["overnight_stays"]:
        stays_by_hike[stay["hike_id"]].append(stay)
    for stage in rows[STAGES]:
        stages_by_template[stage["collection_id"]].append(stage)
        geometry = segments(track_bytes(root, stage["digest"]))
        geometries[stage["id"]] = geometry
        ends[stage["id"]] = geometry[0][0], geometry[-1][-1]
    associations = {}
    for template in rows[TEMPLATES]:
        template_id = template["id"]
        linked = hikes_by_template[template_id]
        if template["location_id"] is None and template["hike_id"] is None:
            special = [
                hike["id"]
                for hike in linked
                if titles.get(hike["id"]) == "A shakedown hike on Rövarleden and Järnsjöleden"
            ]
            locations = {hike["location_id"] for hike in linked}
            if len(special) == len(linked) == 1:
                template["hike_id"] = special[0]
            elif len(locations) == 1 and None not in locations:
                template["location_id"] = locations.pop()
            else:
                raise ValueError(f"Confirm ownership for template {template_id}.")
        template["published"] = True
        stages = stages_by_template[template_id]
        positions = [stage["details"].get("source_order") for stage in stages]
        if (
            not stages
            or any(type(i) is not int or i < 0 for i in positions)
            or len(set(positions)) != len(positions)
        ):
            raise ValueError(f"Confirm the canonical itinerary for template {template_id}.")
        stages.sort(key=lambda stage: stage["details"]["source_order"])
        orientation = (
            [False] * len(stages)
            if (template["details"] or {}).get("preserve_order")
            else canonical_orientation([ends[stage["id"]] for stage in stages])
        )
        for stage, position, reverse in zip(stages, range(len(stages)), orientation, strict=True):
            stage["position"] = position
            stage["reverse_geometry"] = reverse
            normalize_archived_endpoint_labels(stage)
        for hike in linked:
            if template["hike_id"] != hike["id"] and template["location_id"] != hike["location_id"]:
                raise ValueError(
                    f"Confirm the location and template relationship for hike {hike['id']}."
                )
            if (hike.get("import_sources") or {}).get("optimised_recording"):
                template["details"] = {**(template["details"] or {}), "optimized_recording": True}
            title = titles.get(hike["id"], "")
            direction = infer_hike_direction(
                hike,
                title,
                stages,
                ends,
                overrides.get(str(hike["id"])),
                geometries,
                stays_by_hike[hike["id"]],
            )
            associations[hike["id"]] = {
                "track_collection_id": template_id,
                **route_scope(hike, direction, stages),
            }
    countries = {row["location_id"] for row in rows["location_countries"]}
    needs_country = []
    for location in rows["hiking_locations"]:
        referenced = [hike for hike in rows[HIKES] if hike["location_id"] == location["id"]]
        location["published"] = not referenced or any(hike["published"] for hike in referenced)
        if location["kind"] == "area" and location["id"] not in countries:
            needs_country.append(str(location["id"]))
    for hike in rows[HIKES]:
        if hike["actual_start_at"] is not None and hike["actual_start_at"] == hike["actual_end_at"]:
            raise ValueError(f"Confirm equal start and end dates on hike {hike['id']}.")
        hike["initial_status"] = hike["status"]
        hike["provisional"] = False
        sources = hike.get("import_sources") or {}
        cutoff = sources.get("completion_cutoff")
        if cutoff:
            from datetime import datetime

            hike["tracking_end_at"] = datetime.fromisoformat(cutoff)
        hike["discovery_naming"] = {}
        for field in ASSOCIATION:
            hike[field] = None
    for point in rows["garmin_points"]:
        role = point["source_id"].split(":", 1)[0]
        point["source"] = role if role in {"recorded", "mapshare"} else "live"
    hike_status_by_id = {hike["id"]: hike["status"] for hike in rows[HIKES]}
    for stage in rows["stage_completions"]:
        protect_archived_stage_result(stage, hike_status_by_id[stage["hike_id"]])
    for stay in rows["overnight_stays"]:
        if not stay["field_nights"]:
            stay["manual"] = False
            stay["manual_dates"] = None
            stay["suppressed_dates"] = []
    return associations, needs_country


def transfer(
    source: Connection,
    target: Connection,
    media_root: Path,
    overrides: dict[str, str],
) -> dict[str, Any]:
    source_revisions = source.scalars(text("select version_num from alembic_version")).all()
    if len(source_revisions) != 1 or source_revisions[0] not in SOURCE_REVISIONS:
        raise ValueError("Restore a matching unified-photo or featured-gallery source snapshot.")
    if target.scalars(text("select version_num from alembic_version")).all() != [
        DESTINATION_REVISION
    ]:
        raise ValueError("Initialize the empty KV-55 destination first.")
    source_meta = MetaData()
    source_meta.reflect(source)
    if source.scalar(select(func.count()).select_from(source_meta.tables["track_drafts"])):
        raise ValueError(
            "Review any unfinished Alpha template imports before transferring content."
        )
    # The transfer target is pinned to 058. Later application models may have different
    # columns or defaults and must not change the transfer into that revision.
    target_meta = MetaData()
    target_meta.reflect(target, only=lambda name, _: name not in RETIRED_TABLES)
    for table in target_meta.tables.values():
        for column in table.columns:
            if column.nullable and isinstance(column.type, JSON):
                column.type.none_as_null = True
    active_names = target_meta.tables.keys()
    unrecognized = source_meta.tables.keys() - active_names - RETIRED_TABLES
    if unrecognized:
        raise ValueError(f"Review unmapped source tables: {', '.join(sorted(unrecognized))}.")
    rows = {
        table: read(source, old)
        for table, old in source_meta.tables.items()
        if table in active_names
    }
    associations, needs_country = map_content(rows, media_root, overrides)
    tables = sort_tables(
        target_meta.tables.values(),
        skip_fn=lambda foreign: (
            isinstance(foreign.parent, Column)
            and foreign.parent.table.name == HIKES
            and foreign.parent.name in ASSOCIATION
        ),
    )
    for table in tables:
        if table.name not in SEED_TABLES and target.scalar(select(func.count()).select_from(table)):
            raise ValueError(f"The destination {table.name} table is not empty.")
    # Replace the fresh installer records with the source identities and authored values.
    for table in reversed(tables):
        if table.name in SEED_TABLES:
            target.execute(delete(table))
    for table in tables:
        batch = rows.get(table.name, [])
        for offset in range(0, len(batch), 250):
            records = [
                {column.name: row[column.name] for column in table.columns if column.name in row}
                for row in batch[offset : offset + 250]
            ]
            if records:
                target.execute(table.insert(), records)
    hikes = target_meta.tables[HIKES]
    for key, fields in associations.items():
        target.execute(
            update(hikes).where(hikes.c.id == key).values(**fields, updated_at=hikes.c.updated_at)
        )
    for table in tables:
        transferred = rows.get(table.name, [])
        expected = {}
        identifiers = tuple(table.primary_key.columns.keys())
        columns = [
            column for column in table.columns if transferred and column.name in transferred[0]
        ]
        for row in transferred:
            identity = tuple(row[key] for key in identifiers)
            expected[identity] = {column.name: row[column.name] for column in columns}
            if table.name == HIKES and identity[0] in associations:
                expected[identity].update(associations[identity[0]])
        received = {
            tuple(row[key] for key in identifiers): dict(row)
            for row in target.execute(select(*(columns or table.primary_key.columns))).mappings()
        }
        if expected.keys() != received.keys():
            raise ValueError(f"Verification failed for {table.name} identities.")
        changed_columns = {
            field
            for identity, values in expected.items()
            for field, value in values.items()
            if received[identity][field] != value
        }
        if changed_columns:
            raise ValueError(
                f"Verification failed for {table.name}: {', '.join(sorted(changed_columns))}."
            )

    return {
        "transferred": {key: len(rows[key]) for key in sorted(rows)},
        "country_assignment_needed": needs_country,
        "verified_stage_files": len(rows[STAGES]),
    }


def disposable_url(raw: str) -> Any:
    url = make_url(raw)
    host = url.query.get("host")
    if (
        url.get_backend_name() != "postgresql"
        or not isinstance(host, str)
        or not Path(host).resolve().is_relative_to("/private/tmp")
        or not url.database
        or not url.database.startswith("kv55_")
    ):
        raise ValueError(
            "Use a kv55_ database in an isolated local PostgreSQL cluster under /private/tmp."
        )
    return url.set(drivername="postgresql+psycopg2")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source", required=True, help="Local socket URL for the restored Alpha copy."
    )
    parser.add_argument(
        "--destination", required=True, help="Local socket URL for the empty KV-55 copy."
    )
    parser.add_argument(
        "--media", type=Path, required=True, help="Verified offline media directory."
    )
    parser.add_argument(
        "--direction-overrides", type=Path, help="Owner-approved hike UUID to direction mapping."
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Commit the verified transfer to the disposable destination.",
    )
    args = parser.parse_args()
    source_url, dest_url = disposable_url(args.source), disposable_url(args.destination)
    if (
        source_url.query["host"] == dest_url.query["host"]
        and source_url.database == dest_url.database
    ):
        parser.error("Use separate source and destination databases.")
    overrides = json.loads(args.direction_overrides.read_text()) if args.direction_overrides else {}
    if not isinstance(overrides, dict) or set(overrides.values()) - {"forward", "backward"}:
        parser.error("Direction overrides must map hike UUIDs to forward or backward.")
    with create_engine(source_url).connect() as source, create_engine(dest_url).connect() as target:
        source.exec_driver_sql("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        with target.begin() as transaction:
            report = transfer(source, target, args.media, overrides)
            if not args.apply:
                transaction.rollback()
    print(json.dumps({"applied": args.apply, **report}, indent=2))


if __name__ == "__main__":
    main()
