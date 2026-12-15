"""Switch managed translations to Czech and apply the approved editorial copy."""

import hashlib
import json
import logging
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from uuid import UUID, uuid4

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "beta_005_about_copy"
down_revision = "beta_001"
branch_labels = None
depends_on = None

SNAPSHOT = Path(__file__).resolve().parents[1] / "beta"
logger = logging.getLogger("alembic.runtime.migration")
LOCALES = ("cs", "en", "sv")
STORES = (
    (
        "hike",
        "hikes",
        "hike_translations",
        "hike_id",
        ("title", "tagline", "summary_markdown", "description_markdown"),
        "title",
    ),
    (
        "hike_geographic_label",
        "hike_geographic_labels",
        "hike_geographic_label_translations",
        "label_id",
        ("geographic_label",),
        None,
    ),
    (
        "achievement",
        "hike_achievements",
        "achievement_translations",
        "achievement_id",
        ("title", "description"),
        "title",
    ),
    ("photo", "hike_photos", "photo_translations", "photo_id", ("alt", "caption"), None),
    (
        "location",
        "hiking_locations",
        "location_translations",
        "location_id",
        ("name", "season_note", "overnight_restrictions_note"),
        "name",
    ),
    ("tag", "tags", "tag_translations", "tag_id", ("name",), "name"),
)
WHITESPACE = "\t\n\v\f\r\x1c\x1d\x1e\x1f \x85\xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000"
BAD_SLUG_CHARACTERS = set(WHITESPACE + "/\\?#%" + "".join(chr(i) for i in range(1, 32)) + "\x7f")
NOTES_BASELINES = {
    "4dc91deba9c480de7dc31c4feb6b0d56123f8e154784b1479825812addf56813",
    "b29477ebc80a428156bc9fd2c07a68c5409477932f0e5f926ef219a5d7483b53",
}
ENGLISH_INSTRUCTIONS = (
    "Write natural international English in the author's first-person voice. "
    "Keep the tone direct and conversational. Use established hiking vocabulary, preserve "
    "official names and distinguish trails, route sections, overnight accommodation and resupply."
)
OLD_PROFILE_OPENING = (
    "Translate one English field for the Knut vandrar website into the requested language, "
    "Czech (cs) or Swedish (sv)."
)
NOTES_PAGE = "czech-translation-notes"
PREVIOUS_NOTES_SUBTITLE = (
    "Proč v českých článcích používám anglické výrazy a jak vznikají anglické a švédské verze."
)
PREVIOUS_NOTES_PARAGRAPHS = (
    "Články píšu česky a anglická i švédská verze vznikají přímým překladem z hotového českého textu.",
    "Pokud ti ve slovníčku nějaký výraz chybí nebo ti něco není jasné, budu rád, když mi dáš vědět.",
)
OBSERVED_SHARED_PROFILE = "025dc1639f4211a35d4afc0632be1210f0c58890a52f592ccc1afa1e6720fc95"
OBSERVED_SHARED_PROFILE_LENGTH = 5684
REBASED_SHARED_PROFILE = "a90a404753299903147cbbfc4bd4334599c4a97b998e3d52be524af8fc8de2c0"
OBSOLETE_NOTICE_SENTENCES = {
    "en": " An article’s notice identifies its original language when I can verify it.",
    "sv": " I artikelns notis anger jag originalspråket när jag kan bekräfta det.",
}

PREVIOUS_CZECH_OPENING = (
    "Translate one Czech field for the Knut vandrar website directly into the requested language, "
    "English (en) or Swedish (sv)."
)
APPROVED_OPENING = (
    "Translate one Czech field for the Knut vandrar website into the requested language, "
    "English (en) or Swedish (sv). Translate directly from the Czech source, never through an intermediate language."
)
CANONICAL_NAMES = """Recognize Czech-inflected geographic names and restore their canonical forms in the target language. Do not carry Czech case endings into English or Swedish.

Preserve the distinction between the place name itself and the grammatical relationship expressed by the Czech source.

Examples:

CS: do Degerforse
EN: to Degerfors
SV: till Degerfors

CS: v Trose
EN: in Trosa
SV: i Trosa

CS: do Blankhultu
EN: to Blankhult
SV: till Blankhult"""
HIKING_TERMS = """Preserve the author's distinction between a hike as an outing and a trail as an established hiking route.

Preserve the distinctions between thru-hiking and section hiking, supported, self-supported and unsupported hiking, and between resupply and food carry.

Use the appropriate established terminology in the target language. Do not collapse distinct concepts into generic hiking vocabulary."""
OLD_SWEDISH_THRU_HIKE = "Use genomvandring or gå hela leden for a thru-hike."
NEW_SWEDISH_THRU_HIKE = "For a thru-hike, prefer natural expressions such as vandra hela leden or gå hela leden i ett svep, depending on context."


def present(value):
    return bool(value and value.strip(WHITESPACE))


def digest(value):
    if present(value):
        return hashlib.sha256(value.encode("utf-8")).hexdigest()
    return None


def keep_json(value):
    if isinstance(value, (UUID, datetime)):
        return str(value)
    return value


def inventory(connection, tables):
    rows = {
        name: list(connection.execute(sa.select(table)).mappings())
        for name, table in tables.items()
    }
    published = {
        "hike": {row["id"] for row in rows["hikes"] if row["published"]},
        "location": {row["id"] for row in rows["hiking_locations"] if row["published"]},
    }
    published["hike"].difference_update(row["hike_id"] for row in rows["hike_replays"])
    locations = published["location"] | {
        row["location_id"] for row in rows["hikes"] if row["id"] in published["hike"]
    }
    published["location"] = locations
    published["hike_geographic_label"] = published["hike"]
    published["achievement"] = {
        row["id"] for row in rows["hike_achievements"] if row["hike_id"] in published["hike"]
    }
    published["photo"] = {
        row["id"] for row in rows["hike_photos"] if row["hike_id"] in published["hike"]
    }
    published["tag"] = {
        row["tag_id"] for row in rows["hike_tags"] if row["hike_id"] in published["hike"]
    } | {row["tag_id"] for row in rows["location_tags"] if row["location_id"] in locations}

    fields = {}
    public_gaps = []
    missing_sources = []
    for kind, owner_table, translation_table, key, names, required in STORES:
        localized = {(row[key], row["locale_code"]): row for row in rows[translation_table]}
        for owner in rows[owner_table]:
            owner_id = owner["id"]
            editions = {code: localized.get((owner_id, code), {}) for code in LOCALES}
            if kind == "hike" and owner_id in published[kind]:
                for code, row in editions.items():
                    slug = row.get("slug")
                    if not slug or slug in (".", "..") or set(slug) & BAD_SLUG_CHARACTERS:
                        public_gaps.append(f"{owner_id} hike.slug {code}")
            for name in names:
                values = {code: row.get(name) for code, row in editions.items()}
                applicable = name == required or any(present(value) for value in values.values())
                if not applicable:
                    continue
                field = f"{kind}.{name}"
                fields[field, owner_id] = values
                if not present(values["cs"]):
                    missing_sources.append(f"{owner_id} {field}")
                if owner_id in published[kind]:
                    for code, value in values.items():
                        if not present(value):
                            public_gaps.append(f"{owner_id} {field} {code}")

    for missing in missing_sources:
        logger.warning("Missing Czech editorial source: %s", missing)
    if public_gaps:
        raise RuntimeError(
            "Published content has unresolved translation gaps:\n" + "\n".join(public_gaps)
        )

    return rows, fields


def archive_state(connection, tables, row, locale, action):
    payload = {key: keep_json(value) for key, value in row.items()}
    connection.execute(
        tables["field_translation_history"]
        .insert()
        .values(
            id=uuid4(),
            field_type=row["field_type"],
            owner_id=row["owner_id"],
            target_locale=locale,
            source_locale="en",
            snapshot=payload,
            action=action,
        )
    )


def rebase_states(connection, tables, rows, fields):
    source = tables["translation_source_revisions"]
    state = tables["field_translations"]
    old_sources = {(row["field_type"], row["owner_id"]): row for row in rows[source.name]}
    states = {
        (row["field_type"], row["owner_id"], row["target_locale"]): row for row in rows[state.name]
    }
    latest = {}
    for job in rows["translation_jobs"]:
        field, owner, locale = job["field_type"], job["entity_id"], job["target_locale"]
        key = field, owner, locale
        old = states.get(key)
        content_token = None
        if old is not None:
            content_token = old["content_revision"]

        versions = fields.get((field, owner), {})
        if (
            job["source_fingerprint"] is None
            or job["source_fingerprint"] != digest(versions.get("en"))
            or job["target_content_token"] != content_token
        ):
            continue
        prior = latest.get(key)
        if prior is None or (prior["created_at"], prior["id"]) < (job["created_at"], job["id"]):
            latest[key] = job
    unresolved = {
        key
        for key, job in latest.items()
        if job["provider_outcome"] == "uncertain" or job["status"] == "failed"
    }
    generated_articles = set()
    for row in rows["field_translation_history"]:
        if row["field_type"] != "hike.description_markdown" or row["action"] != "generated":
            continue
        timestamp = row["snapshot"].get("generated_at")
        if not isinstance(timestamp, str):
            continue
        try:
            generated_at = datetime.fromisoformat(timestamp)
        except ValueError:
            continue
        generated_articles.add(
            (row["owner_id"], row["target_locale"], generated_at, row["snapshot"].get("text"))
        )
    for key, old in old_sources.items():
        archive_state(connection, tables, old, "en", "english_source_before_cutover")
        connection.execute(
            source.update()
            .where(
                source.c.field_type == key[0],
                source.c.owner_id == key[1],
            )
            .values(revision=uuid4())
        )

    for (field, owner_id, locale), old in states.items():
        archive_state(connection, tables, old, locale, "target_before_source_cutover")
        generated_at = old["generated_at"]
        if (
            field == "hike.description_markdown"
            and generated_at
            and (
                owner_id,
                locale,
                generated_at,
                fields.get((field, owner_id), {}).get(locale),
            )
            in generated_articles
        ):
            table = tables["hike_translations"]
            connection.execute(
                table.update()
                .where(
                    table.c.hike_id == owner_id,
                    table.c.locale_code == locale,
                )
                .values(article_source_locale="en")
            )

    connection.execute(state.delete().where(state.c.target_locale == "cs"))
    for (field, owner_id), versions in fields.items():
        czech_hash = digest(versions["cs"])
        english_hash = digest(versions["en"])
        old_czech = states.get((field, owner_id, "cs"))
        czech_needs_review = (
            bool(
                old_czech
                and (
                    old_czech["retranslation_requested"]
                    or not old_czech["approved"]
                    or old_czech["source_fingerprint"] != english_hash
                )
            )
            or (field, owner_id, "cs") in unresolved
        )
        if czech_needs_review:
            logger.warning("Former Czech target needs source review: %s %s", owner_id, field)
        if czech_hash and (field, owner_id) not in old_sources:
            connection.execute(
                source.insert().values(field_type=field, owner_id=owner_id, revision=uuid4())
            )

        for locale in ("en", "sv"):
            old = states.get((field, owner_id, locale))
            if not present(versions[locale]):
                if (field, owner_id, locale) in unresolved:
                    job = latest[field, owner_id, locale]
                    archive_state(
                        connection,
                        tables,
                        {"field_type": field, "owner_id": owner_id, "job_id": job["id"]},
                        locale,
                        "source_cutover_retry_hold",
                    )
                    if old is None:
                        connection.execute(
                            state.insert().values(
                                field_type=field,
                                owner_id=owner_id,
                                target_locale=locale,
                                revision=uuid4(),
                                content_revision=uuid4(),
                                protected=False,
                                approved=False,
                                source_review_required=True,
                            )
                        )
                    else:
                        connection.execute(
                            state.update()
                            .where(
                                state.c.field_type == field,
                                state.c.owner_id == owner_id,
                                state.c.target_locale == locale,
                            )
                            .values(revision=uuid4(), source_review_required=True)
                        )
                continue
            if locale == "en":
                hold = czech_needs_review or czech_hash is None
                connection.execute(
                    state.insert().values(
                        field_type=field,
                        owner_id=owner_id,
                        target_locale=locale,
                        source_fingerprint=czech_hash,
                        revision=uuid4(),
                        content_revision=uuid4(),
                        protected=True,
                        approved=not hold,
                        source_review_required=hold,
                    )
                )
                continue

            if old is None:
                connection.execute(
                    state.insert().values(
                        field_type=field,
                        owner_id=owner_id,
                        target_locale=locale,
                        revision=uuid4(),
                        content_revision=uuid4(),
                        approved=False,
                        protected=False,
                        source_review_required=True,
                    )
                )
                continue

            was_current = (
                old["source_fingerprint"] is not None and old["source_fingerprint"] == english_hash
            )
            source_hash = None
            if was_current:
                source_hash = czech_hash

            hold = (
                czech_needs_review or czech_hash is None or (field, owner_id, locale) in unresolved
            )
            connection.execute(
                state.update()
                .where(
                    state.c.field_type == field,
                    state.c.owner_id == owner_id,
                    state.c.target_locale == locale,
                )
                .values(
                    source_fingerprint=source_hash, revision=uuid4(), source_review_required=hold
                )
            )


def rebase_tags(connection, table, rows, fields):
    proposed = defaultdict(list)
    for row in rows[table.name]:
        source = fields["tag.name", row["id"]]["cs"]
        normalized = row["name_key"]
        if present(source):
            normalized = " ".join(source.split()).casefold()

        proposed[normalized].append(row["id"])
    conflicts = [", ".join(map(str, owners)) for owners in proposed.values() if len(owners) > 1]
    if conflicts:
        raise RuntimeError(
            "Czech tag name collisions require editorial review:\n" + "\n".join(conflicts)
        )

    # Keys can swap under the unique index. Vacate all old keys before assigning the new values.
    for row in rows[table.name]:
        connection.execute(
            table.update().where(table.c.id == row["id"]).values(name_key=str(uuid4()))
        )
    for key, (owner_id,) in proposed.items():
        connection.execute(table.update().where(table.c.id == owner_id).values(name_key=key))


def insert_guidance(instructions, guidance):
    if guidance in instructions:
        return instructions

    anchor = "\n\nENGLISH\n"
    if anchor not in instructions:
        return f"{instructions}\n\n{guidance}"

    return instructions.replace(anchor, f"\n\n{guidance}{anchor}", 1)


def profile_instructions(row, approved):
    shared = row["instructions"]
    swedish = row["swedish"]["instructions"]
    baseline = shared[:OBSERVED_SHARED_PROFILE_LENGTH]
    appendix = shared[OBSERVED_SHARED_PROFILE_LENGTH:]
    if OLD_PROFILE_OPENING in shared and "\nCZECH\n" in shared:
        common, sep, localized = shared.partition("\nCZECH\n")
        _, sep_sv, localized_sv = localized.partition("\nSWEDISH\n")
        localized_sv, sep_final, closing = localized_sv.partition("\nBEFORE RETURNING\n")
        if not (sep and sep_sv and sep_final):
            raise RuntimeError(f"Review source-specific instructions for profile {row['id']}.")
        common, _, geography = common.partition("\nGEOGRAPHIC LABELS AND CAPITALIZATION\n")
        if geography:
            geography = (
                "\n\nUse the established English or Swedish name for regions where one exists. "
                "For example, use Central Sweden, Northern Sweden and Southern Sweden in English, "
                "and Mellersta Sverige, Norra Sverige and Södra Sverige in Swedish. "
                "Keep official names and use normal capitalization for the target language."
            )
        shared = common.rstrip().replace(OLD_PROFILE_OPENING, PREVIOUS_CZECH_OPENING, 1)
        shared += geography + "\n\nBEFORE RETURNING\n" + closing.lstrip()
        swedish = "\n\n".join(part for part in (swedish, localized_sv.strip()) if part)
    else:
        shared = shared.replace(OLD_PROFILE_OPENING, PREVIOUS_CZECH_OPENING, 1)

    if digest(baseline) == OBSERVED_SHARED_PROFILE and (
        not appendix or appendix.startswith("\n\n")
    ):
        if (
            not shared.endswith(appendix)
            or digest(shared.removesuffix(appendix)) != REBASED_SHARED_PROFILE
        ):
            raise RuntimeError(
                "Review the updated shared translation profile before applying the approved prompt."
            )

        shared = approved + appendix

    shared = shared.replace(PREVIOUS_CZECH_OPENING, APPROVED_OPENING, 1)
    if APPROVED_OPENING in shared:
        shared = insert_guidance(shared, CANONICAL_NAMES)
        shared = insert_guidance(shared, HIKING_TERMS)
        shared = shared.replace(OLD_SWEDISH_THRU_HIKE, NEW_SWEDISH_THRU_HIKE)
        swedish = swedish.replace(OLD_SWEDISH_THRU_HIKE, NEW_SWEDISH_THRU_HIKE)

    return shared, swedish


def rebase_profiles(connection, tables, rows, archive):
    configs = tables["translation_configurations"]
    policies = tables["translation_field_policies"]
    approved = (
        (SNAPSHOT / "shared_instructions_kv67.txt").read_text(encoding="utf-8").removesuffix("\n")
    )
    for row in rows[configs.name]:
        original = {key: keep_json(value) for key, value in row.items()}
        connection.execute(
            archive.insert().values(id=row["id"], source_locale="en", snapshot=original)
        )
        shared, swedish = profile_instructions(row, approved)
        # An invariant term can be reused in either direction. Keep other former Czech target
        # entries in the original profile history for editorial review.
        english_glossary = [
            entry
            for entry in row["czech"]["glossary"]
            if entry.get("do_not_translate")
            and entry.get("target_term") in (None, entry["source_term"])
        ]

        temporary_name = str(uuid4())
        connection.execute(
            configs.update().where(configs.c.id == row["id"]).values(name=temporary_name)
        )
        config_id = uuid4()
        connection.execute(
            configs.insert().values(
                id=config_id,
                name=row["name"],
                model=row["model"],
                reasoning_effort=row["reasoning_effort"],
                instructions=shared,
                english={"instructions": ENGLISH_INSTRUCTIONS, "glossary": english_glossary},
                swedish={"instructions": swedish, "glossary": row["swedish"]["glossary"]},
            )
        )
        connection.execute(
            policies.update()
            .where(policies.c.configuration_id == row["id"])
            .values(
                configuration_id=config_id,
            )
        )
        connection.execute(configs.delete().where(configs.c.id == row["id"]))


def clear_automatic_protections(connection, tables):
    fields = tables["field_translations"]
    policies = tables["translation_field_policies"]
    automatic = sa.select(policies.c.field_type).where(policies.c.configuration_id.is_not(None))
    connection.execute(
        fields.update()
        .where(
            fields.c.field_type.in_(automatic),
            fields.c.target_locale.in_(("en", "sv")),
            fields.c.protected,
        )
        .values(protected=False)
    )


def update_terminology(connection, table, rows):
    approved = json.loads((SNAPSHOT / "terminology_kv67.json").read_text(encoding="utf-8"))
    editions = {row["locale"]: row for row in rows if row["page_key"] == NOTES_PAGE}
    czech = editions.get("cs")
    for locale, edition in editions.items():
        page = dict(edition["content"])
        if locale == "cs":
            body = page["body_markdown"]
            recognized = (
                digest(body) in NOTES_BASELINES
                or body == approved["cs"]["body_markdown"]
                or (
                    page["introduction"] == PREVIOUS_NOTES_SUBTITLE
                    and all(paragraph in body for paragraph in PREVIOUS_NOTES_PARAGRAPHS)
                )
            )
            if not recognized:
                raise RuntimeError(
                    "Review and apply the approved Czech terminology copy to the edited Page."
                )
            page.update(approved["cs"])
        elif locale in OBSOLETE_NOTICE_SENTENCES:
            page["body_markdown"] = page["body_markdown"].replace(
                OBSOLETE_NOTICE_SENTENCES[locale], "", 1
            )

        if page != edition["content"]:
            connection.execute(
                table.update().where(table.c.id == edition["id"]).values(content=page)
            )

    if czech is not None:
        for locale in ("en", "sv"):
            if locale not in editions:
                connection.execute(
                    table.insert().values(
                        id=uuid4(),
                        page_key=NOTES_PAGE,
                        locale=locale,
                        published=czech["published"],
                        indexable=czech["indexable"],
                        content=approved[locale],
                    )
                )


def update_about(connection, table, rows):
    approved = json.loads((SNAPSHOT / "about_kv67.json").read_text(encoding="utf-8"))
    for edition in rows:
        locale = edition["locale"]
        if edition["page_key"] != "about" or locale not in approved:
            continue

        content = {**edition["content"], **approved[locale]}
        if content != edition["content"]:
            connection.execute(
                table.update().where(table.c.id == edition["id"]).values(content=content)
            )


def upgrade():
    connection = op.get_bind()
    metadata = sa.MetaData()
    names = {name for _, owner, texts, _, _, _ in STORES for name in (owner, texts)}
    names.update(
        (
            "languages",
            "hike_replays",
            "hike_tags",
            "location_tags",
            "page_locales",
            "translation_source_revisions",
            "field_translations",
            "field_translation_history",
            "translation_jobs",
            "translation_configurations",
            "translation_field_policies",
        )
    )
    metadata.reflect(connection, only=sorted(names))
    tables = {name: metadata.tables[name] for name in names}
    rows, fields = inventory(connection, tables)
    if any(
        row["status"] in ("queued", "running") or row["provider_outcome"] == "pending"
        for row in rows["translation_jobs"]
    ):
        raise RuntimeError(
            "Pause translation dispatch and reconcile active jobs before Czech-source cutover."
        )

    op.add_column("hike_translations", sa.Column("article_source_locale", sa.String(12)))
    op.add_column(
        "field_translations",
        sa.Column(
            "source_review_required",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    for table in ("translation_jobs", "field_translation_history"):
        op.add_column(
            table, sa.Column("source_locale", sa.String(12), nullable=False, server_default="en")
        )
        op.alter_column(table, "source_locale", server_default=None)
    op.add_column(
        "translation_configurations",
        sa.Column("english", JSONB(), nullable=False, server_default="{}"),
    )
    op.alter_column("translation_configurations", "czech", nullable=True)
    archive = op.create_table(
        "translation_configuration_history",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("source_locale", sa.String(12), nullable=False),
        sa.Column("snapshot", JSONB(), nullable=False),
    )
    for table in (
        "hike_translations",
        "field_translations",
        "field_translation_history",
        "translation_configurations",
    ):
        tables[table] = sa.Table(table, sa.MetaData(), autoload_with=connection)

    rebase_states(connection, tables, rows, fields)
    rebase_tags(connection, tables["tags"], rows, fields)
    rebase_profiles(connection, tables, rows, archive)
    clear_automatic_protections(connection, tables)
    update_terminology(connection, tables["page_locales"], rows["page_locales"])
    update_about(connection, tables["page_locales"], rows["page_locales"])
    connection.execute(
        tables["languages"].update().values(is_source=tables["languages"].c.code == "cs")
    )

    op.alter_column("translation_configurations", "english", server_default=None)
    op.drop_column("translation_configurations", "czech")
    op.drop_constraint("ck_translation_missing_policy", "translation_field_policies", type_="check")
    op.drop_column("translation_field_policies", "missing")


def downgrade():
    raise RuntimeError(
        "Restore the predecessor application's matched backup to reverse the source cutover."
    )
