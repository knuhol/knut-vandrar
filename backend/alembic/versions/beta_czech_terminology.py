"""Publish the approved Czech terminology and refine the Czech-first prompt."""

import sqlalchemy as sa

from alembic import op

revision = "beta_004_czech_terminology"
down_revision = "beta_003_czech_editorial"
branch_labels = None
depends_on = None

NOTES_PAGE = "czech-translation-notes"
PAGE_TITLE = "Proč píšu hike a trail"
PAGE_SUBTITLE = (
    "Jak se mi do češtiny dostalo hikování a proč mi na jeden hike občas nestačí jeden trail."
)
PAGE_BODY = """## Jak se česky řekne hike?

Čeština je můj rodný jazyk a když se mě zeptáš, co budu dělat o víkendu, naprosto přirozeně ti česky odpovím, že jdu na hike.

Většinu hikovací terminologie jsem si totiž osvojil v angličtině a švédštině. V těchhle dvou jazycích si čtu o vybavení, plánuju hiky a bavím se s ostatními hikery. Když pak o tomtéž mluvím česky, dost často mě jako první napadne anglický výraz a u některých věcí upřímně řečeno ani nevím, jak se řeknou česky.

Když jsem se pustil do psaní těchhle článků, začal jsem tedy pročítat česká turistická fóra, abych zjistil, jak se o hikování vlastně píše česky. Mimo jiné jsem zjistil, že jsem vlastně „dálkový turista“. Musím říct, že ani po těch 639 km, které jsem ušel na Sörmlandsleden, se s tímhle označením nedokážu moc ztotožnit. Stejně tak si dost dobře nedovedu představit, že bych někomu vyprávěl, jak jsem byl na „přechodu Bergslagsleden“.

Takže jsem se nakonec rozhodl, že tu budu o hikování psát přesně tak, jak o něm přemýšlím a jak se o něm normálně bavím. Má to tu výhodu, že když chci napsat článek česky, nemusím si ho nejdřív do češtiny přeložit.

## Malý slovníček

Jaký je tedy rozdíl mezi hikem a trailem? V dubnu 2025 jsem si chtěl na pár nocí vyzkoušet nový batoh, karimatku a quilt. Järnsjöleden se mi na to zdála poněkud krátká, takže jsem si k ní přidal ještě Rövarleden. Trasu jednoho hiku jsem si tak naplánoval po dvou trailech.

S Bergslagsleden jsem to měl přesně naopak. Nejdřív jsem chodil na kratší hiky po jednotlivých etapách a teprve potom jsem ji prošel celou najednou. O rok později jsem ji pak prošel celou ještě jednou, tentokrát z druhé strany. Pořád jeden a ten samý trail, ale už dva thru-hiky.

**Hiky a plánování**

| Výraz                         | Co tím myslím                                                |
| ----------------------------- | ------------------------------------------------------------ |
| Hike                          | Pěší výlet. Když ráno vyrazím na hike, můžu být odpoledne zpátky doma, případně taky až za měsíc. |
| Hiker                         | Člověk, který chodí na hiky. Podle toho, jestli jde celý trail najednou nebo po částech, se mu taky říká *thru-hiker* nebo *section hiker*. |
| Trail                         | Zavedená turistická stezka, například Bergslagsleden. Trasa mého hiku může vést po několika různých trailech. |
| Thru-hike                     | Když během jednoho hiku projdu celý trail od začátku až do konce. |
| Section hike / section hiking | Když si na jeden hike vyberu jenom část trailu. Během několika takových hiků ho můžu postupně projít celý. |
| NOBO / SOBO                   | Na sever (*northbound*) nebo na jih (*southbound*). Bergslagsleden jsem šel v roce 2025 z Klotenu do Stenkällegården (SOBO) a v roce 2026 ze Stenkällegården do Klotenu (NOBO). |
| GPX                           | Soubor s trasou, kterou si můžu zobrazit v mapě nebo nahrát do hodinek. |
| Detour                        | Zacházka nebo obchůzka. Třeba když si z trasy odskočím do supermarketu nebo potřebuju obejít neprůchodný úsek. |
| Supported                     | Na hiku mám předem domluvenou pomoc. Na Bergslagsleden mi například manželka vozila krabice s jídlem. |
| Self-supported                | Zásobování si řeším sám, nikdo mi po cestě nic nevozí. Na Sörmlandsleden jsem si většinu jídla kupoval v supermarketech a zbytek si vyzvedával v balících poslaných z domova. |
| Unsupported                   | Všechno, co budu potřebovat, si nesu od začátku s výjimkou vody, kterou si nabírám v přírodě. Cestou nenakupuju, nevyzvedávám si balíky a nikdo mi nic nepřiváží. |
| Resupply                      | Doplnění zásob během hiku. Může to být nákup v supermarketu, vyzvednutí balíku nebo třeba krabice s jídlem od manželky. |
| Food carry                    | Jídlo, které si nesu do dalšího zásobování, případně až do cíle. Sedmidenní food carry znamená, že mám v batohu jídlo na týden. |

**Vybavení a oblečení**

| Výraz       | Co tím myslím                                                |
| ----------- | ------------------------------------------------------------ |
| Ultralight  | Snažím se mít v batohu všechno, co budu v daných podmínkách potřebovat, a přitom toho na zádech nést co nejmíň. |
| Base weight | Kolik váží batoh se vším vybavením, když z něj vyndám jídlo, vodu, palivo a ostatní věci, které po cestě spotřebuju. |
| Consumables | Věci, které během hiku spotřebuju, například jídlo, voda a palivo. Plyn do vařiče se mi tedy do base weight nepočítá, samotný vařič ano. |
| Quilt       | Přikrývka, kterou používám místo spacáku. Zespodu mě izoluje karimatka, ke které si můžu quilt připevnit pomocí popruhů. |
| Fly         | Tropiko, čili vnější část stanu, která mě chrání před deštěm a větrem. |
| Inner       | Vnitřní stan, ve kterém spím. Má podlážku a stěny z moskytiéry nebo látky, takže mám mimo jiné klid od komárů. |
| Footprint   | Ochranná podložka, která se dává ještě pod podlážku stanu. Já ji s sebou nenosím. |
| Guy lines   | Šňůry, kterými stan vypínám a kotvím.                        |
| Sun hoodie  | Lehké triko s dlouhými rukávy a kapucí, které nosím jako ochranu před sluncem. |
| Midlayer    | Vrstva oblečení, která mě má zahřát. Nosím ji třeba přes triko pod bundou, případně podle počasí i bez té bundy. |
| Merino      | Vlna z ovcí plemene merino. U oblečení z merina mě zajímá hlavně to, jak pohodlně se mi nosí a za jak dlouho začne být cítit. |
| Trailovky   | Běžecké boty do terénu, ve kterých chodím na hiky.           |
| Powerbanka  | Přenosná baterie, ze které po cestě dobíjím telefon, hodinky a další elektroniku. |

**Švédské výrazy**

| Výraz        | Co tím myslím                                                |
| ------------ | ------------------------------------------------------------ |
| Fjäll        | Hora nebo horská krajina, často s otevřenými pláněmi nad hranicí lesa. |
| Fjällstation | Horská stanice, kde se dá přespat a často taky zajít do restaurace nebo nakoupit v obchodě. |
| Fjällstuga   | Horská chata s podstatně jednodušším zázemím, než mívá fjällstation. |
| Vindskydd    | Otevřený přístřešek, ve kterém se dá schovat před nepřízní počasí, dát si oběd nebo přenocovat. |
| Fika         | Pauza na kafe, často i s něčím k jídlu. Když mi manželka přivezla do Blankhultu jídlo na další týden, byl to resupply. Jelikož s sebou měla i termosku s kafem, dali jsme si rovnou i fiku. |

Pokud ti ve slovníčku nějaký výraz chybí nebo ti ani po přečtení mého vysvětlení není jasné, co tím vlastně myslím, dej mi prosím vědět – rád to zkusím vysvětlit líp. Že ovšem budu vědět, jak se to řekne česky, ti slíbit nemůžu."""
OBSOLETE_NOTICE_SENTENCES = {
    "en": " An article’s notice identifies its original language when I can verify it.",
    "sv": " I artikelns notis anger jag originalspråket när jag kan bekräfta det.",
}

APPROVED_OPENING = (
    "Translate one Czech field for the Knut vandrar website into the requested language, "
    "English (en) or Swedish (sv). Translate directly from the Czech source, never through an intermediate language."
)
PREVIOUS_OPENING = (
    "Translate one Czech field for the Knut vandrar website directly into the requested language, "
    "English (en) or Swedish (sv)."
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


def insert_guidance(instructions, guidance):
    if guidance in instructions:
        return instructions

    anchor = "\n\nENGLISH\n"
    if anchor not in instructions:
        return f"{instructions}\n\n{guidance}"

    return instructions.replace(anchor, f"\n\n{guidance}{anchor}", 1)


def update_profiles(connection, configs):
    profiles = connection.execute(sa.select(configs)).mappings().all()
    for profile in profiles:
        original = profile["instructions"]
        normalized = original.replace(PREVIOUS_OPENING, APPROVED_OPENING, 1)
        if APPROVED_OPENING not in normalized:
            continue

        instructions = insert_guidance(normalized, CANONICAL_NAMES)
        instructions = insert_guidance(instructions, HIKING_TERMS)
        instructions = instructions.replace(OLD_SWEDISH_THRU_HIKE, NEW_SWEDISH_THRU_HIKE)
        swedish = dict(profile["swedish"])
        swedish["instructions"] = swedish["instructions"].replace(
            OLD_SWEDISH_THRU_HIKE, NEW_SWEDISH_THRU_HIKE
        )
        if instructions != original or swedish != profile["swedish"]:
            connection.execute(
                configs.update()
                .where(configs.c.id == profile["id"])
                .values(instructions=instructions, swedish=swedish)
            )


def update_pages(connection, pages):
    editions = (
        connection.execute(sa.select(pages).where(pages.c.page_key == NOTES_PAGE)).mappings().all()
    )
    for edition in editions:
        content = dict(edition["content"])
        locale = edition["locale"]
        if locale == "cs":
            content.update(title=PAGE_TITLE, introduction=PAGE_SUBTITLE, body_markdown=PAGE_BODY)
        elif locale in OBSOLETE_NOTICE_SENTENCES:
            content["body_markdown"] = content["body_markdown"].replace(
                OBSOLETE_NOTICE_SENTENCES[locale], "", 1
            )

        if content != edition["content"]:
            connection.execute(
                pages.update().where(pages.c.id == edition["id"]).values(content=content)
            )


def upgrade():
    connection = op.get_bind()
    metadata = sa.MetaData()
    metadata.reflect(connection, only=("page_locales", "translation_configurations"))
    update_pages(connection, metadata.tables["page_locales"])
    update_profiles(connection, metadata.tables["translation_configurations"])


def downgrade():
    raise RuntimeError("Restore the verified pre-migration archive to undo the editorial cutover.")
