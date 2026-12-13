# Backend

Start with the [business rules and owners](../docs/architecture.md), the [developer index](../docs/README.md#find-a-business-rule) and [local setup](../README.md#running-it-locally). Use [the quality guide](../docs/quality.md) to choose between fast tests and a disposable native database.

FastAPI API with SQLAlchemy 2 and Alembic. The application package is `knut_vandrar_backend` under `src/`; API routes, schemas, database setup, models, translation adapters, and settings each have separate modules. Hikes and reusable trails are exposed through public CRUD routes. Hike localized content has English source text plus stored Swedish and Czech translations; optional information cards use a typed API union backed by PostgreSQL JSONB. From the repository root, start the full development stack with `./scripts/compose.sh up --build`. `src/knut_vandrar_backend/settings.py` validates and loads backend configuration. Compose builds its connection using `DATABASE_SERVICE_HOST`, `POSTGRES_INTERNAL_PORT`, and the PostgreSQL credentials; a host-run backend uses the existing `DATABASE_URL` and `POSTGRES_PORT` from the root `.env`. `API_HOST` and `API_PORT` control the API listener, while `BACKEND_PORT` selects its host-published port.

## Database generation

PostgreSQL owns the database schema. [The initial Beta revision](alembic/versions/beta_initial.py) applies [fixed SQL](alembic/beta/schema.sql) to an empty schema. Its [reference rows](alembic/beta/reference.json) supply the initial languages, card types, authored pages, tags, field protections and translation settings. Later starts keep editorial changes. The API, translation worker and media inventory validate the active revision before processing data.

The Alpha migration chain ends at `065_hike_route_countries`. A populated Alpha database must stay with its matching application, files and recovery keys. Starting the Beta application against that store fails before migration. Never stamp an existing installation with a different revision. Retain the private Alpha archive for historical translation profiles and ordered glossaries. See [backup compatibility](../docs/database-backups.md#database-generations).

The [native contract tests](tests/test_migrations.py) compare the active schema with the frozen source map. The original 52 application tables become 51. The profile archive has no active table. The other changes are a wider target locale, a provenance check for imported KML, a renamed normalized evidence table and two photo digest columns represented by keyed derivatives. The catalogue keeps 58 foreign keys, the same seven enum types and all 66 physical defaults. Ten ORM declarations now also state their existing database defaults. Conditional uniqueness still limits ongoing hikes and active translation jobs.

Photo originals keep their own digest. Each photo requires thumbnail and fullscreen derivative rows with the encoded widths. The responsive variants keep their own keys. Selection of a cover preserves its separate byte history. An incomplete required pair blocks media inventory and cleanup.

## Hike categories

`GET /api/hikes?category=multi_day` filters before calculating the total and applying `offset` and `limit`. Accepted filters are `long_distance`, `multi_day`, `day` and `unknown`. Omit `category` for the whole visible listing. The same classification appears in `GET /api/hikes/collection` and its editor-only draft companion, with JSON `null` for unknown.

A hike is `long_distance` when its evidence supports more than 100 km or more than 120 elapsed hours. Either threshold can establish the category on its own. At or below the thresholds, the hike needs a distance, a positive duration and overnight evidence. Planned and ongoing hikes use their planned window and distance. Their overnight boundary is the next 04:00 in the hike’s time zone. Completed and aborted hikes use actual times and distance. A confirmed stay establishes `multi_day`. A window ending before the next overnight boundary establishes `day`. A terminal hike crossing that boundary without a confirmed stay has an unknown category.

Earlier clients used `multi_day` for the complement of the old long-distance filter. Callers selecting overnight hikes should keep `multi_day`. Callers showing every hike should omit the filter, and callers grouping the archive should use the compact collection’s category. The browser uses that collection for cards, map and homepage selection. The admin draft landing page uses the unfiltered listing. The CLI and packaging extensions do not submit a category filter.

Trail logos are stored in PostgreSQL. `PUT /api/locations/{location_id}/logo` accepts a raw PNG, JPEG, GIF, WebP, or SVG body (`application/octet-stream`) up to 5 MiB. Trail responses include an absolute `logo_url`. Replace a logo with another upload or remove it through the matching `DELETE` endpoint. For example, after creating a trail and saving its ID:

```sh
curl --fail-with-body --request PUT "$API_URL/api/locations/$LOCATION_ID/logo" \
  --header 'Content-Type: application/octet-stream' \
  --data-binary @trail-logo.svg
```

Information-card display order is configured per type in `info_card_types`:
`sort_order_active` applies to planned and ongoing hikes; `sort_order_finished`
applies to completed and aborted hikes. API detail responses (including create and
update responses) always return cards in that order, with the saved per-hike order
as the tie-breaker. Change either field independently to customize an
order. Lower numbers come first. Each hike can have at most one card per type.
The API rejects duplicate types with a validation error, and the database enforces
uniqueness on `(hike_id, type)`. The admin editor offers only unused types.

Hike records may also include optional `start_point` and `end_point` text. The `youtube_video` info card accepts YouTube URLs, including `youtube.com` and `youtu.be` links.

```sh
curl --fail-with-body --request PUT "$API_URL/api/hikes/$HIKE_ID/cover-image" \
  --header 'Content-Type: application/octet-stream' \
  --data-binary @hike-cover.webp
```

Create and activate a virtual environment, then install the development extras for Ruff, mypy, and pytest:

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -c constraints.txt -e ".[dev]"
```

From this directory, run Ruff, mypy and the backend test suite. The test command loads the scoped synthetic settings.

```sh
python -m ruff format --check .
python -m ruff format .
python -m ruff check .
python -m ruff check --fix .
python -m mypy
env -u TEST_POSTGRES_URL -u REQUIRE_NATIVE_POSTGRES_TESTS \
  python3 ../scripts/config.py run test backend -- .venv/bin/python -m pytest --no-cov
```

### Test databases and request identities

Use `reader_client` for anonymous HTTP requests and `editor_client` for authenticated requests. Both use the production request dependency on the same per-test SQLite file with foreign keys enabled on each connection. Request tests create tables from ORM metadata. The shared SQLite fixture also identifies itself as the current revision for standalone command and worker tests. The PostgreSQL migration lane exercises native constraints, locking and database recovery.

Request fixtures leave the scheduler stopped and give migrations a temporary media directory. Worker tests call the worker entry point with a synthetic session and controlled provider. The access-contract test checks the reviewed public route set, the actual FastAPI dependencies, protected HTTP reads and the OpenAPI bearer declarations. A change to this surface also requires regenerating the checked-in feTS schema.

The native lane uses one disposable PostgreSQL cluster. `make test-postgres` creates it using the repository image and streams archives through the matching client tools in that container. Direct pytest runs need compatible PostgreSQL client binaries on the host. `TEST_POSTGRES_URL` supplies an explicit account, IP loopback address, port and maintenance database named `kv_test`. The test account must be able to create databases and schemas. A private Unix socket uses the same URL with a single `host` query parameter containing its absolute, owner-only directory. Ambient libpq connection variables and additional query overrides are rejected. `REQUIRE_NATIVE_POSTGRES_TESTS=1` makes missing or unreachable native coverage fail before collection. Each native test owns a generated database or schema. The replay reconstruction fixture uses ORM-created tables. The migration fixture builds Beta from an empty schema and compares native definitions with the preservation catalogue and application models. A separate synthetic Alpha fixture retains the historical translation snapshots and tests rejection by the Beta application, standalone commands and migration runner.

### Listing baselines

`tests/test_listing_baselines.py` reproduces the audited 1, 5 and 10 published rows with a separate location per hike, three locales and no media or tags. It records both request identities on SQLite and migrated PostgreSQL. The fixture checks ordered identifiers, totals, matching responses for both identities and the ten-row response digests. Counts cover only the HTTP read. Run pytest with `-s` to see the engine, identity, path, locale, catalogue or page size, statement count, body bytes, SHA-256 and in-process elapsed milliseconds.

| Read before consolidation | English SQL at 1 / 5 / 10 | Swedish and Czech SQL at 1 / 5 / 10 | English bytes at 10 |
| --- | --- | --- | --- |
| Hikes | 18 / 66 / 126 | 20 / 76 / 146 | 11,377 |
| Locations | 12 / 48 / 93 | 13 / 53 / 103 | 5,705 |
| Compact collection | 10 / 10 / 10 | 10 / 10 / 10 | 4,554 |

The mixed workload seeds 1,000 hikes and 53 locations on SQLite and migrated PostgreSQL. It includes a private hike and location, shared locations, an absent Czech title, covers, gallery records, a logo and a tag. Both identities check 1, 5, 10 and 50 rows, the empty page and the full public collection. The 50-row and compact responses must reproduce the saved bytes for each identity and locale. SQL ceilings are 24 statements for hikes, 18 for locations and 12 for the compact collection. Within a batch, increasing a page from 1 to 50 rows may add at most two statements. A separate cover test exercises the 500-row eager-load boundary.

| PostgreSQL 18.6 mixed fixture | Previous SQL | Current SQL |
| --- | ---: | ---: |
| 50 hikes, English | 607 | 16 |
| 50 hikes, Swedish or Czech | 707 | 17 |
| 50 locations, English | 453 | 13 |
| 50 locations, Swedish or Czech | 503 | 13 |
| Full compact collection, all locales, warm connection | 13 | 4 |

On each PostgreSQL connection, the first compact collection or overnight-dependent filter also reads the server's available time zone names once. The compact projection and the category filter use the same intersection with the application's pinned IANA data. A reconnect refreshes the names. This lookup is independent of page size.

With the native fixture configured, pass `--profile-listings -s` to pytest for `tests/test_listing_baselines.py::test_mixed_catalogue[postgres]`. The profile records p50 and p95 for list and detail requests after five warmups and 30 measured reads, then checks response equality and connection acquisition for five concurrent 50-row requests. Compare timings on the same host and connection transport. The blocking checks use statement counts, response digests and visibility.

Container startup applies pending revisions. Review every proposed Alembic migration against a disposable migrated PostgreSQL instance and its backup. A database rollback requires the matching snapshot and application generation.

Translation requests use `OPENAI_REQUEST_TIMEOUT_SECONDS` from the root `.env` (default: 600 seconds). This is a network inactivity timeout, not a strict total generation deadline. Increase it for slower high-effort translations. A worker claim expires after the provider inactivity timeout plus a grace period.

## Hiking content API

`/api/locations` replaces `/api/trails`; hikes now reference `location_id` and return
`location`. Locations have kind `trail` or `area`, multiple enum terrain values,
translated regions, waymarking, loop/Arctic Circle attributes, hiking months, and
practical options. Facilities use explicit `unknown` / `known` states: known with
an empty collection means none identified. Ratings use integers 0–10, representing
half-star units; null means unassessed. Localized notes render each non-empty line
separately in the frontend.

`/api/regions` and `/api/achievements` provide typed CRUD contracts. Achievements
are manually authored text with enum icons and explicit ordering, not automatically
awarded. Hikes support paired coordinates, decimal kilometres, stage ranges in
either direction and route scope. Use the individual overnight stay endpoints to
record nights. Public hike summaries derive their accommodation counts from those stays.

Managed text belongs to a field type and owner. Each Swedish and Czech unit independently records the English content fingerprint, protection, approval and technical generation metadata. Field and target revisions are write preconditions. Existing text remains available when outdated. Required, Fallback and Optional policies apply when target text is missing. Pages retain independent locale authorship and publication.

Fresh installations contain reference content and no hikes. Synthetic development fixtures belong in tests.
The checked-in FastAPI OpenAPI export is the frontend contract; regenerate it with
`python scripts/export_openapi.py` and verify with `--check` after API changes.

### Following an editor save

`ResourceEditor.save` sends the changed fields and their acknowledged values through the admin client and same-origin proxy. The PATCH handler in `api/hikes.py` reads the incoming section and builds the response. `hikes/editing.py` owns the edit transaction, acquires the tracking lock before the hike row, and applies the selected changes. Route selection, tag assignments and conditional translation writes use the same session. A staged media reference stays pinned through commit or rollback.

`tags/service.py` checks registry scope and group exclusivity for hikes, locations and replay copies. `translations/editing.py` applies source and target revisions to the fields submitted by the editor. The HTTP boundary maps stale context to 412 and invalid controls to field-specific 422 responses. The editor keeps its draft on either failure and acknowledges saved fields after success.

`tests/test_hike_imports.py` verifies that the first acknowledgement of a successful automation edit can immediately authorize a dependent dataset write. The native transaction tests in `tests/test_kv55_postgres.py` exercise rollback, original receipt replay and competing edits.

## Backend write authentication

Content GET/HEAD reads are public. Translation editing, configuration, editorial queues and processing require admin authentication for reads. Every POST, PUT, PATCH and DELETE API operation inherits
Bearer authentication through the application's global dependency, including image
uploads, translation overrides, review-state changes and new routers. Browser CORS
preflight remains available. Write operations advertise `AdminBearer` in OpenAPI;
public reads do not require it.

Set `API_WRITE_TOKEN` in the root `.env` to a cryptographically random URL-safe token
of 43–128 characters. Keep it server-only: never use `NEXT_PUBLIC_`, send it in a URL,
embed it in the frontend, or log it. The setting is omitted from settings repr output.
An absent/empty setting disables writes with HTTP 503 while reads and health checks
continue working. Explicit invalid configuration prevents startup. Missing, malformed,
or incorrect credentials return HTTP 401 and `WWW-Authenticate: Bearer`.

Use `Authorization: Bearer <token>` over HTTPS in production. Rotate by updating the
private environment value and recreating the backend service to load it; the old token
then ceases to work. Compose forwards this secret only to the backend, including VPS
configuration. Each environment should have a different token. This is a single shared
credential for backend write access.

## Translation processing

The API uses `/api/translations/fields/{kind}/{name}/{owner_id}` for raw editor context. Target writes include the source fingerprint and revisions observed in the editor. Text edits protect and approve their unit, while review actions target unchanged text. Clearing English requires confirmation against the current protected target revisions.

`POST /api/translations/models/submit` requires a model, `authorized_count` and `confirm_paid: true`. A larger eligible workload requires fresh confirmation. Each job captures the effective configuration and is claimed and revalidated by the database-backed worker. Known recoverable failures and invalid output have at most five attempts. An uncertain provider outcome requires explicit retry with acknowledgment of possible additional charges. Active work locks its configuration, assignment and protection changes. Processing reports the latest submission per model and retains job history. Pages, ordinary saves and Garmin discovery create no paid work.

General content and Hike content have separate configuration and policy assignments. Preserve the effective prompts and field history independently of the archived Alpha profiles. Recreating defaults cannot reconstruct the recorded revisions or provider history.

## Hike covers

Hikes select a gallery photo as their cover through `PUT /api/hikes/{hike_id}/photos/cover`.
The original is stored privately in the media volume and may contain EXIF or GPS metadata.
Hike responses include `cover_image_url` and responsive URLs for the available cover variants.
Public cover URLs serve the full cover by default and also accept the `card`, `mobile`,
`desktop`, and `wide` variants. The database backup ZIP records the selected photo and
the checksums of the referenced media. The media ZIP contains the original and derivatives.

## Hike photo galleries

Media can be transferred between environments with the backend CLI and Docker/SSH
wrappers described in the [media transfer guide](../docs/media-transfers.md).
The tools verify file contents by checksum, reuse valid destination files, and
protect partially transferred inventories for retry.

`POST /api/hikes/{hike_id}/photos` accepts a single raw image body (admin Bearer token required). The admin UI uploads a selected batch sequentially, reports individual failures and retains successful uploads. Each photo accepts up to **25,000,000 bytes (25 MB)**, **64 megapixels** and **32,768 pixels per side**. Pillow processes one raster upload per worker at a time and generates gallery and cover derivatives from a bounded intermediate. HEIC/HEIF is decoded with pinned `pillow-heif`; JPEG, PNG, static GIF, WebP and AVIF use Pillow. Galleries accept static raster images.

Local macOS ARM64 measurements at the 64-megapixel cap used an 8,000 × 8,000 JPEG and a 16,000 × 4,000 WebP panorama with transparency. Gallery and cover encoding took 1–12 seconds per operation, with peak process RSS of approximately 473–1,301 MiB in those runs. Decoded memory dominates compressed file size. The pixel and edge limits, Pillow decompression guard and per-worker serialization bound the work each request can start.

Upload processing applies orientation, strips metadata from public derivatives, and writes a 640 px thumbnail and a 2560 px fullscreen WebP (quality 82, no upscaling). The untouched original is retained privately. A photo becomes public only after all files and its metadata have been saved. Processing is synchronous; the UI allows up to two minutes per request. Configure any external reverse proxy to allow 25 MB uploads and sufficient processing time.

`GET /api/hikes/{hike_id}/photos?locale=sv&limit=24&offset=0` returns ordered localized metadata and content-versioned public image URLs. Responses are paginated (maximum 100 entries); the frontend loads more metadata on demand, including during fullscreen navigation. `PUT /api/photos/{id}` edits English `alt` and optional `caption` inside `english`. Uploading and saving never request paid translations. Photo alt text and caption use independent managed translations and start with English fallback.

`PUT /api/hikes/{hike_id}/photos/order` accepts `{"ids": [...]}` containing every photo exactly once; writes lock the parent hike to serialize changes to its gallery. Deleting a photo or hike removes its database references. The media cleanup script checks current references and protected inventories before reclaiming files.

Gallery bytes live under centralized `MEDIA_ROOT` (`.media` by default for host development; set an absolute path in the root `.env` when needed). Both local and VPS Compose configurations mount a dedicated **gallery_media** volume at `/media`. Do not expose this directory through a web server or static mount. Only the two derivative endpoints are public; `GET /api/photos/{id}/original` requires admin authentication and returns `private, no-store`. Originals may contain GPS/EXIF data. Derived images use immutable cache URLs; removing an image cannot revoke copies already cached by visitors.

Keep the database ZIP and a verified copy of its matched media inventory off the running system.
Full VPS backups can serve the same purpose when they capture both volumes consistently.
See the [backup and restore guide](../docs/database-backups.md) for the archive format,
restore checks, and retained rollback data.

## Manually authored pages

The initial Beta revision supplies the About biographies, Czech translation notes and privacy policies. The API reads each locale from the database, including its independent publication and indexing choices.

The admin **Pages** resource edits one `(page_key, locale)` record at a time,
including publication and production indexing. Choose the matching content type:
`about` for About, `standard` for translation notes. These records have no source
locale, automatic translation jobs, or review status. New records default to draft
and noindex. Imported final copy is published and indexable in production;
nonproduction frontend environments remain noindex.

`GET /api/pages/{page_key}?locale=cs` returns only published content, with the
published locales for language switching and metadata. Missing/unpublished content
returns 404 without fallback. `GET /api/pages` exposes lightweight published-page
discovery for sitemaps. All `/api/page-locales` CRUD, including reads of drafts,
requires admin authentication.

The frontend owns routes and templates. Adding a logical page requires a backend
`PageKey` and definition migration, regenerated OpenAPI, and frontend route mapping.
About Markdown supports `[current_age]` and `[years_in_sweden]`, resolved at request
time from frontend identity configuration in Stockholm time. Birth and move dates
are not emitted in structured data.
