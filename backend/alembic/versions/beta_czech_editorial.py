"""Apply the approved Czech terminology and translation configuration follow-up."""

import hashlib
from uuid import uuid4

import sqlalchemy as sa

from alembic import op

revision = "beta_003_czech_editorial"
down_revision = "beta_002_czech_source"
branch_labels = None
depends_on = None

NOTES_PAGE = "czech-translation-notes"
OLD_PATH = "/cs/poznamky-k-prekladum"
NEW_PATH = "/cs/poznamky-k-terminologii"
OLD_SECTION = (
    "## Jak vznikají články\n\n"
    "Články píšu česky a anglická i švédská verze vznikají přímým překladem z hotového českého textu.\n\n"
)
SUBTITLE = "Proč v českých článcích používám anglické výrazy a co jednotlivé pojmy znamenají."
CZECH_CORRECTIONS = (
    ("ale většinu hikingové", "ale většinu hikovací"),
    (
        "Anglické výrazy mě proto často napadnou jako první. U některých ani nevím, jak se řeknou česky.",
        "Anglické výrazy mě proto často napadnou jako první – u některých ani nevím, jak se řeknou česky.",
    ),
    (
        "Takhle o tom mluvím a přemýšlím i mimo tenhle web. Nemám potřebu ta slova měnit jen proto, že píšu česky.",
        "Takhle o tom mluvím a přemýšlím i mimo tenhle web – nemám potřebu ta slova měnit jen proto, že píšu česky.",
    ),
)
NEW_EDITIONS = {
    "en": {
        "type": "standard",
        "eyebrow": "About the articles",
        "title": "Translation notes",
        "introduction": "How I make the English editions of the hike articles.",
        "body_markdown": (
            "I write the articles in Czech. The English and Swedish editions are translated directly "
            "from the finished Czech text. Earlier articles may have a different language history. "
            "An article’s notice identifies its original language when I can verify it."
        ),
    },
    "sv": {
        "type": "standard",
        "eyebrow": "Om artiklarna",
        "title": "Översättningsanteckningar",
        "introduction": "Så gör jag de svenska versionerna av vandringsartiklarna.",
        "body_markdown": (
            "Jag skriver artiklarna på tjeckiska. De engelska och svenska versionerna översätts "
            "direkt från den färdiga tjeckiska texten. Äldre artiklar kan ha en annan språkhistoria. "
            "I artikelns notis anger jag originalspråket när jag kan bekräfta det."
        ),
    },
}
OBSERVED_SHARED_PROFILE = "025dc1639f4211a35d4afc0632be1210f0c58890a52f592ccc1afa1e6720fc95"
OBSERVED_SHARED_PROFILE_LENGTH = 5684
REBASED_SHARED_PROFILE = "a90a404753299903147cbbfc4bd4334599c4a97b998e3d52be524af8fc8de2c0"
SHARED_INSTRUCTIONS = """Translate one Czech field for the Knut vandrar website into the requested language, English (en) or Swedish (sv). Translate directly from the Czech source, never through an intermediate language.

The field may be a caption, alt text, place name, geographic label, location or region description, seasonal note, overnight restriction, achievement, or other short website copy.

Match the source’s function and viewpoint. Keep labels short, captions conversational, alt text focused on the visual details supplied, and descriptions factual. A fragment can stay a fragment. If the field’s purpose is unclear, follow the source’s length, structure, and viewpoint.

Preserve factual details, including distances, stages, directions, dates, quantities, units, and approximations. Distinguish movement towards a place from arrival, departure, passing through, and passing by.

For restrictions, preserve the place, dates, conditions, and whether the source describes a permission, requirement, prohibition, or recommendation. For achievements, preserve thresholds and whether they apply to one hike or a cumulative total. Keep examples part of a larger set where the source indicates this.

Apply the glossary to the specific name or term it refers to. Preserve spelling and diacritics. Keep standalone place and trail names in their canonical form. In running text, use natural grammar and appropriate local forms. Preserve official names and translate generic descriptors around them.

The Czech source intentionally uses English hiking vocabulary and Czech-inflected borrowed terms. Interpret these according to their meaning and render them naturally in the target language.

Keep “sun hoodie” in both languages. Preserve Markdown, links, inline code, placeholders, and emoji.

GEOGRAPHIC LABELS AND CAPITALIZATION

Use sentence case for standalone geographic labels and for each part of a geographic label separated by “ · ”, subject to the normal capitalization conventions of the target language. Preserve the separator.

CS: Bergslagen a Tiveden · Střední Švédsko
EN: Bergslagen and Tiveden · Central Sweden
SV: Bergslagen och Tiveden · Mellersta Sverige

Apply the corresponding convention to directional labels such as Northern Sweden and Norra Sverige, or Southern Sweden and Södra Sverige.

In running text, follow the normal capitalization conventions of the target language. Preserve the established spelling and capitalization of formal proper names.

CS: Šli jsme na hike ve středním Švédsku.
EN: We went hiking in central Sweden.
SV: Vi vandrade i mellersta Sverige.

CS: Tábořiště v severním Švédsku.
EN: A campsite in northern Sweden.
SV: En tältplats i norra Sverige.

ENGLISH

Use natural, direct English and established hiking vocabulary. Preserve the author’s personal viewpoint and conversational tone.

Distinguish a hike from a designated trail, an itinerary or route, a physical path, and a section or stage. Use thru-hike for walking an entire long-distance trail where appropriate.

Translate resupply according to the actual action described.

Choose prepositions according to the geographic relationship in the source. Preserve distinctions between moving towards a place, arriving there, departing from it, passing through it, and passing by it.

Keep facility types distinct and use terminology that accurately describes the facilities available.

Do not add explanations, embellishments, or factual details that are absent from the source.

SWEDISH

Use idiomatic Swedish hiking vocabulary. Choose vandring or tur for an outing, led for a designated trail, stig for a path, and etapp or sträcka for a section. Use genomvandring or gå hela leden for a thru-hike. Keep facility types distinct: vindskydd, dagstuga, öppen övernattningsstuga, and hyrstuga.

Choose prepositions by the relationship in the source: i Trosa, i Jämtland, på Sörmlandsleden, längs leden, vid Peuronlampi, från Ramundberget till Storulvån, and mot Sylarna.

Use normal Swedish possessive forms where they read naturally, for example “Sörmlandsledens etapper”. Keep month names lowercase.

BEFORE RETURNING

Check names, capitalization, prepositions, grammar, and agreement. Verify that the translation still says where someone was, where they were going, and whether they arrived.

Verify that factual details, restrictions, and quantities retain their original meaning.

Read the field once on its own for natural phrasing.

Put only the finished translation in the API’s text field."""


def update_translation_settings(connection, tables):
    configs = tables["translation_configurations"]
    archive = tables["translation_configuration_history"]
    originals = connection.execute(sa.select(archive.c.snapshot)).scalars()
    for original in originals:
        instructions = original["instructions"]
        # Match the archived baseline exactly and carry any appended editorial instructions forward.
        baseline = instructions[:OBSERVED_SHARED_PROFILE_LENGTH]
        if hashlib.sha256(baseline.encode("utf-8")).hexdigest() != OBSERVED_SHARED_PROFILE:
            continue

        appendix = instructions[OBSERVED_SHARED_PROFILE_LENGTH:]
        if appendix and not appendix.startswith("\n\n"):
            continue

        approved = SHARED_INSTRUCTIONS + appendix

        active = (
            connection.execute(sa.select(configs).where(configs.c.name == original["name"]))
            .mappings()
            .one_or_none()
        )
        if active is None or active["instructions"] == approved:
            continue
        active_base = active["instructions"].removesuffix(appendix)
        active_hash = hashlib.sha256(active_base.encode("utf-8")).hexdigest()
        if active_hash != REBASED_SHARED_PROFILE or not active["instructions"].endswith(appendix):
            raise RuntimeError(
                "Review the updated shared translation profile before applying the approved prompt."
            )

        connection.execute(
            configs.update().where(configs.c.id == active["id"]).values(instructions=approved)
        )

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


def update_pages(connection, table):
    where_notes = table.c.page_key == NOTES_PAGE
    notes = connection.execute(sa.select(table).where(where_notes)).mappings().all()
    czech = next((row for row in notes if row["locale"] == "cs"), None)
    if czech is not None:
        page = dict(czech["content"])
        body = page["body_markdown"].replace(OLD_SECTION, "", 1)
        for old, new in CZECH_CORRECTIONS:
            body = body.replace(old, new, 1)

        page.update(introduction=SUBTITLE, body_markdown=body)
        if page != czech["content"]:
            connection.execute(table.update().where(table.c.id == czech["id"]).values(content=page))

        existing = {row["locale"] for row in notes}
        for locale, content in NEW_EDITIONS.items():
            if locale not in existing:
                connection.execute(
                    table.insert().values(
                        id=uuid4(),
                        page_key=NOTES_PAGE,
                        locale=locale,
                        published=czech["published"],
                        indexable=czech["indexable"],
                        content=content,
                    )
                )

    about = (
        connection.execute(
            sa.select(table).where(
                table.c.page_key == "about",
                table.c.locale == "cs",
            )
        )
        .mappings()
        .one_or_none()
    )
    if about is not None:
        page = dict(about["content"])
        page["body_markdown"] = page["body_markdown"].replace(f"({OLD_PATH})", f"({NEW_PATH})")
        if page != about["content"]:
            connection.execute(table.update().where(table.c.id == about["id"]).values(content=page))


def upgrade():
    connection = op.get_bind()
    metadata = sa.MetaData()
    names = (
        "field_translations",
        "page_locales",
        "translation_configurations",
        "translation_configuration_history",
        "translation_field_policies",
    )
    metadata.reflect(connection, only=names)
    update_translation_settings(connection, metadata.tables)
    update_pages(connection, metadata.tables["page_locales"])


def downgrade():
    raise RuntimeError("Restore the verified pre-migration archive to undo the editorial cutover.")
