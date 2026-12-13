"""Lossless transfer from the matched 065 snapshot to a fresh Beta transaction."""

from collections.abc import Iterator, Sequence
from itertools import batched

from sqlalchemy import Connection, TextClause, text
from sqlalchemy.exc import SQLAlchemyError

from knut_vandrar_backend.media.storage import MediaKind, file_key
from scripts.preservation.catalogue import SEQUENCE, TABLES, Table, require_snapshot
from scripts.preservation.evidence import Evidence
from scripts.preservation.rows import Row, compare_rows, sequence_state, source_rows

# All referenced tables in the Beta FK graph, in insert order. The remaining tables are leaves.
PARENTS = (
    "languages",
    "pages",
    "info_card_types",
    "hiking_locations",
    "tag_groups",
    "tags",
    "hikes",
    "track_collections",
    "track_routes",
    "hike_achievements",
    "hike_geographic_labels",
    "hike_photos",
    "hike_covers",
    "translation_configurations",
)
# These references form the only cycle. Direction shares a CHECK with the selected collection.
ITINERARY = ("track_collection_id", "route_direction", "start_stage", "end_stage", "stop_stage")
BATCH = 256
type Edges = dict[tuple[str, str], Evidence]


def _media_edges(media: tuple[Evidence, ...]) -> Edges:
    """Only these new relational facts depend on the independent file/provenance inventory."""
    result: Edges = {}
    for item in media:
        photo = item.evidence_class == "image-variant" and item.role in {
            "photo/thumbnail",
            "photo/fullscreen",
        }
        kml = item.evidence_class in {"original-kml", "recovered-kml"} and item.role == "mapshare"
        if not (photo or kml):
            continue

        kind: MediaKind = "mapshare"
        if photo:
            kind = "images"

        key = (item.owner, item.role)
        if (
            key in result
            or item.namespace != "media"
            or not item.lineage.strip()
            or item.sha256 is None
            or item.size is None
            or item.size < 0
            or item.relative_name != file_key(item.sha256, kind=kind)
            or (photo and (type(item.width) is not int or item.width <= 0))
        ):
            raise ValueError("Invalid or duplicate transformed media evidence")

        result[key] = item

    return result


def _take(edges: Edges, owner: str, role: str, digest: str | None, ordinal: int | None) -> Evidence:
    edge = edges.pop((owner, role), None)
    if edge is None or edge.sha256 != digest or edge.ordinal != ordinal:
        raise ValueError("Missing or mismatched transformed media evidence")

    return edge


def _insert(name: str, columns: Sequence[str]) -> TextClause:
    # All identifiers are literals or members of the reviewed 11a field map.
    names = ", ".join(f'"{c}"' for c in columns)
    binds = ", ".join(f":{c}" for c in columns)

    return text(f'INSERT INTO "{name}" ({names}) VALUES ({binds})')


def _target_settings(target: Connection) -> None:
    # Match the source snapshot's PostgreSQL text format, including bytea and timestamptz.
    for setting in (
        "TIME ZONE 'UTC'",
        "DateStyle TO 'ISO, YMD'",
        "bytea_output TO 'hex'",
        "extra_float_digits TO 3",
    ):
        target.exec_driver_sql(f"SET LOCAL {setting}")


def _copy_table(source: Connection, target: Connection, table: Table, edges: Edges) -> None:
    columns = [c for c in table.fields if c not in table.derivatives]
    if table.lineage:
        columns.append(table.lineage)

    insert = _insert(table.destination, columns)
    derivative_insert = _insert("hike_photo_derivatives", ("photo_id", "kind", "sha256", "width"))
    for batch in batched(source_rows(source, table.name), BATCH):
        records = []
        derivatives = []
        for row in batch:
            values = row.values
            if table.name == "hikes":
                values = {**values, **dict.fromkeys(ITINERARY)}
            if table.lineage:
                origin = _take(
                    edges, f"hike/{values['hike_id']}", "mapshare", values["digest"], None
                )
                values = {**values, table.lineage: origin.evidence_class}

            for column, kind in table.derivatives.items():
                owner = f"hike/{values['hike_id']}/photo/{values['id']}"
                position = values["sort_order"]
                if position is None:
                    raise ValueError("hike_photos/sort_order")

                edge = _take(edges, owner, f"photo/{kind}", values[column], int(position))
                derivatives.append(
                    {
                        "photo_id": values["id"],
                        "kind": kind,
                        "sha256": edge.sha256,
                        "width": edge.width,
                    }
                )

            records.append({column: values[column] for column in columns})

        target.execute(insert, records)
        if derivatives:
            target.execute(derivative_insert, derivatives)


def _restore_itineraries(source: Connection, target: Connection) -> None:
    # Re-read only the five deferred attributes. Both passes see the same source snapshot.
    fields = ", ".join(ITINERARY)
    update = ", ".join(f"{column} = :{column}" for column in ITINERARY)
    present = " OR ".join(f"{column} IS NOT NULL" for column in ITINERARY)
    query = text(f"SELECT id, {fields} FROM hikes WHERE {present} ORDER BY id")
    with source.execute(query.execution_options(yield_per=BATCH)) as rows:
        for batch in rows.partitions(BATCH):
            target.execute(
                text(f"UPDATE hikes SET {update} WHERE id = :id"), [row._asdict() for row in batch]
            )


def copy_rows(source: Connection, target: Connection, media: tuple[Evidence, ...]) -> None:
    """Populate an empty Beta schema in the caller's transaction, including sequence state."""
    try:
        _target_settings(target)
        edges = _media_edges(media)
        leaves = [
            name for name, table in TABLES.items() if not table.archive and name not in PARENTS
        ]
        for name in (*PARENTS, *leaves):
            _copy_table(source, target, TABLES[name], edges)
        if edges:
            raise ValueError("Unmatched transformed media evidence")

        _restore_itineraries(source, target)
        value, called = sequence_state(source)
        target.execute(
            text("SELECT setval(CAST(:sequence AS regclass), :value, :called)"),
            {"sequence": SEQUENCE, "value": value, "called": called},
        )

        return
    except SQLAlchemyError:
        # Native constraint errors may include complete rows. Discard their context.
        pass

    raise ValueError("copy: native database operation failed")


def _projected_rows(db: Connection, table: Table, *, beta: bool) -> Iterator[Row]:
    """Project both databases into Alpha's field map, independently of the copy operation."""

    if beta:
        name = table.destination
    else:
        name = table.name

    fields = {column: f'p."{column}"::text' for column in table.fields}
    joins = ""
    where = ""
    if beta and table.name == "hike_photos":
        for column, kind in table.derivatives.items():
            joins += (
                f" LEFT JOIN hike_photo_derivatives {kind}"
                f" ON {kind}.photo_id = p.id AND {kind}.kind = '{kind}'"
            )
            fields[column] = f"{kind}.sha256::text"
    elif beta and table.name == "hike_photo_derivatives":
        # Reserved rows are the inverse of two columns on Alpha photos, not Alpha named variants.
        where = " WHERE p.kind NOT IN ('thumbnail', 'fullscreen')"
    # Qualify the underlying PK fields: ORDER BY an unqualified output name would sort a
    # numeric key by its text spelling. Character keys compare in byte order on both clusters.
    ordering = []
    for key in table.key:
        field = f'p."{key}"'
        if table.fields[key].native_type.startswith("character varying"):
            field += ' COLLATE "C"'

        ordering.append(field)

    query = (
        f'SELECT {", ".join(fields.values())} FROM "{name}" p{joins}{where}'
        f" ORDER BY {', '.join(ordering)}"
    )
    with db.execute(text(query).execution_options(yield_per=BATCH)) as rows:
        for record in rows:
            values = dict(zip(table.fields, record, strict=True))
            yield Row(tuple(values[key] for key in table.key), values)


def _verify_media_columns(target: Connection, media: tuple[Evidence, ...]) -> None:
    edges = _media_edges(media)
    derivatives = text("""
        SELECT p.hike_id, d.photo_id, p.sort_order, d.kind, d.sha256, d.width
        FROM hike_photo_derivatives d JOIN hike_photos p ON p.id = d.photo_id
        WHERE d.kind IN ('thumbnail', 'fullscreen')
    """)
    with target.execute(derivatives.execution_options(yield_per=BATCH)) as rows:
        for hike_id, photo_id, position, kind, digest, width in rows:
            edge = _take(
                edges, f"hike/{hike_id}/photo/{photo_id}", f"photo/{kind}", digest, position
            )
            if width != edge.width:
                raise ValueError("hike_photo_derivatives/width")

    origins = text("SELECT hike_id, digest, evidence_origin FROM hike_mapshare_files")
    with target.execute(origins.execution_options(yield_per=BATCH)) as rows:
        for hike_id, digest, origin in rows:
            edge = _take(edges, f"hike/{hike_id}", "mapshare", digest, None)
            if origin != edge.evidence_class:
                raise ValueError("hike_mapshare_files/evidence_origin")
    if edges:
        raise ValueError("Unmatched transformed media evidence")


def verify_rows(source: Connection, target: Connection, media: tuple[Evidence, ...]) -> None:
    """Verify all active per-PK fields, new media facts and the next sequence behavior."""
    try:
        _target_settings(target)
        require_snapshot(source)
        for table in TABLES.values():
            if not table.archive:
                compare_rows(
                    table,
                    _projected_rows(source, table, beta=False),
                    _projected_rows(target, table, beta=True),
                )

        _verify_media_columns(target, media)
        actual = target.execute(text(f'SELECT last_value, is_called FROM "{SEQUENCE}"')).one()
        if tuple(actual) != sequence_state(source):
            raise ValueError("sequence/state")

        return
    except SQLAlchemyError:
        pass

    raise ValueError("verify: native database operation failed")
