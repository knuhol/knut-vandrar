# Backend

The FastAPI application exposes public hiking content and authenticated operations for admin and
Field. SQLAlchemy maps application records to PostgreSQL. Alembic applies schema revisions, and
background workers process Garmin observations and explicitly submitted translations.

Start with [local setup](../docs/local-development.md) and
[application architecture](../docs/architecture.md). The Python package lives under
`src/knut_vandrar_backend`. API routers and request schemas define the HTTP boundary. Use the domain
modules for business rules, the database layer for transaction and persistence behavior, and
`settings.py` for runtime settings.

## HTTP API

FastAPI owns the API contract. After changing it, run `make dev/generate-api` and `make dev/lint` from
the repository root to regenerate and check the frontend’s typed client schema.

- **Hikes.** `GET /api/hikes` supports `category`, `offset`, and `limit`. Category filters apply
  before counts and pagination. Filter values are `long_distance`, `multi_day`, `day`, and
  `unknown`. The compact collection returns JSON `null` for an unclassified hike. Public hike
  summaries derive accommodation counts from individual overnight records.
  [Category rules](../docs/architecture.md#hike-categories)
- **Locations.** `/api/locations` contains trails and hiking areas. Facility state distinguishes
  unknown from known with an empty collection. Ratings use integer half-star units from 0 to 10 or
  `null` when unassessed. The authenticated logo endpoint accepts raw PNG, JPEG, GIF, WebP, or SVG
  up to 5 MiB. Logos live in PostgreSQL.
- **Information cards and achievements.** Each hike can have one card of each type. Card types
  configure separate order for planned/ongoing and completed/aborted hikes. Per-hike order breaks
  ties. Achievements are authored records with an icon and explicit order.
- **Pages.** `GET /api/pages/{page_key}?locale=cs` returns the requested published locale and its
  published language alternatives. Missing or unpublished content returns 404. Page authoring and
  discovery are described in [search and sharing](../docs/search-and-sharing.md#authored-pages).

## Location contracts

`GET /api/locations/collection?locale=cs` returns the complete published collection sorted by
localized name and UUID. Use `/api/locations/{id}/destination` for one entry. The UUID is stable
across locales. `/preview` and `/availability` under the same ID require Admin authentication.
Public responses include only public associated hikes. Count entries with `status=completed` and
use their latest non-null `actual_end_at` with the hike time zone. Leave the date unknown if
none is recorded. Optional localized Markdown has no language fallback. If any GPX stage is
unavailable, the affected trail keeps its filter results and returns null geometry.

For the discovery page, `cards_only=true` skips geometry, galleries and related hikes while
retaining cover selection and filter results. `GET /api/locations/collection-geometry?locale=cs`
returns the available geometries keyed by location UUID using the same publication and locale
rules. The browser requests these coordinates after navigation to Locations.

Remove an area's saved polygon with its expected revision before changing the type to trail.
A stale polygon operation returns 412 with the current filename and revision. Review the saved
boundary before explicitly retrying with that revision.

Repeat list parameters for `country`, `kind`, `terrain`, `waymarking`, `hiking_months`,
`water_sources` and `overnight_options`. The first four select alternatives. The last three
require every requested value. All criteria apply together. Omit a parameter to leave it
unrestricted. Selecting all waymarking values also accepts missing waymarking. Minimums
`min_facilities`, `min_maintenance`, `min_resupplies`, `min_public_transport` and
`max_difficulty` are inclusive half-star integers. Zero is assessed, -1 means N/A and null is
unrated. Inspect `matches` and `failures` on each result. A mismatch never removes a location.

`GET /api/locations/recommendations` returns a season and up to three entries, without map
coordinates or ranking internals. The Stockholm calendar month takes priority over the rest
of the season. Within each pool the selection favors one trail and one area per terrain,
then fills vacancies by mean numeric service rating. Ties use the Czech name and UUID.
An empty list means the homepage can omit the section.

`GET /api/locations/{id}/photos` pages through the gallery. Use the returned cover URL, including
the terrain artwork URL when the selection or its files are missing or the source hike is a draft.
A cover is optional. Admin can prepare linked photos with `pending_publication` set. Public
gallery counts, selections and image responses exclude them until the hike is published. Locations without a terrain
assignment use the lowland artwork. Admin can save visibility, cover and up to three featured IDs
together at `PUT /api/locations/{id}/photos/selection`. When hiding a photo, send its observed
`was_cover` and `was_featured` flags (both default to false). A mismatch returns 412 without
changing the gallery. Upload requests accept the same raster formats as hikes. Keep a request
UUID across retries. A stale selection or candidate requires a fresh read. Only direct uploads can be deleted here.

The gallery lists uploads and linked photos in one Location order. The public endpoint filters
hidden and ineligible entries before paging. Admin includes hidden entries and unedited candidates.
In Admin send the complete observed `expected` ID list, the saved visible and available IDs
in gallery order as `expected_visible` (before pending visibility edits), and a permutation in `ids` to
`PUT /api/locations/{id}/photos/order`. Use the Location entry ID even for a linked photo.
The Editorial API uses the same order within the credential’s scope and also requires the
collection ETag. [Location delivery](../tools/editorial/deliver-location/operations.md)

Apply `beta_012_gallery_order` after `beta_011_location_access` before starting the matching
application. It preserves the previous linked-first display order, including hidden candidates,
without copying photo text or media. New uploads and newly linked photos append to the sequence.
No new environment settings are required.

## Backend write authentication

Published content and health checks support anonymous reads. Private reads and all write methods
require the environment’s `API_WRITE_TOKEN` through the `AdminBearer` scheme. Send it as
`Authorization: Bearer <token>` over HTTPS in production. Keep the token server-side and use a
separate token for each environment. The Next.js admin proxy uses it for authorized requests.

A missing configured token disables protected endpoints with 503. Bad or missing credentials return
401 with `WWW-Authenticate: Bearer`. Explicit invalid configuration prevents startup. Rotate the
frontend and backend settings together. [Configuration](../docs/configuration.md)

## Database schema

The [initial Alembic revision](alembic/versions/beta_initial.py) applies the Beta schema and
[reference data](alembic/beta/reference.json) to an empty database. Reference data includes
languages, authored pages, card types, configuration, and policy assignments. A fresh database
contains no hikes. Local Compose runs migrations before API startup. The API, translation worker,
and media inventory validate the active revision.

Validate schema changes against disposable migrated PostgreSQL. Follow
[database and media backups](../docs/database-backups.md#database-generations) for existing data,
revision compatibility, and rollback.

## Translation processing

Managed fields use Czech as the source. Each English and Swedish unit carries its source
fingerprint, approval, protection, and generation metadata. Outdated text stays available. Complete
applicable fields in all three languages before publication. Leave unused optional editorial fields
empty in every language. Hiking locality may be partially translated on published hikes.
Public reads use the stored text for the requested locale.

When upgrading DEV or PROD, the operator can verify the hiking locality assignment using the
following read-only query. Record the `location.name` configuration ID before beta_008. Immediately
after migration, both rows should have that ID, including NULL when the peer is unassigned.
Display names can be edited independently.

```sql
SELECT field_type, configuration_id FROM translation_field_policies
WHERE field_type IN ('location.name', 'hike.hiking_locality')
ORDER BY field_type;
```

Raw editor context is available at `/api/translations/fields/{kind}/{name}/{owner_id}`. Submit the
observed source fingerprint and revisions with updates. Manual text edits protect and approve a
unit. Review actions target unchanged text. Clearing Czech requires confirmation against the
current protected target revisions.

Paid jobs require a model, `authorized_count`, and `confirm_paid: true` at
`POST /api/translations/models/submit`. If the eligible set grows, obtain fresh confirmation. The
worker claims and revalidates jobs against the Czech source, requested target and captured configuration. Recoverable errors and
invalid output have at most five attempts. An uncertain provider result requires a separate retry
acknowledgment. Active jobs lock changes to the configuration, assignments, and field protection.

The configured provider key needs model-list access. Admin discovers model IDs from the
[project inventory](https://developers.openai.com/api/reference/resources/models/methods/list)
once per minute on demand. New versions and dated snapshots of supported text families appear
automatically. The inventory omits structured output support and reasoning settings. Check the
[family rules](src/knut_vandrar_backend/translations/model_catalog.py) against the model cards
when a new family appears or capabilities change. Discovery never submits a translation.
A failed inventory lookup preserves saved
selections and blocks new paid submissions while access is unknown. A deprecated model can run an
existing valid configuration while available. New, edited, and duplicated configurations require a
supported selection.

`OPENAI_REQUEST_TIMEOUT_SECONDS` defaults to 600 seconds of network inactivity. Worker claims expire
after that interval plus a grace period. See
[local worker commands](../docs/local-development.md#translations).

## Hike photo galleries

`POST /api/hikes/{hike_id}/photos` accepts one static raster image per authenticated request.
Formats include JPEG, PNG, GIF, WebP, AVIF, and HEIC/HEIF. Limits are 25,000,000 bytes, 64
megapixels, and 32,768 pixels on either edge. The backend applies orientation, keeps the original
private, and publishes processed variants only after files and metadata are committed. The UI sends
batches sequentially and retains successful uploads. Reverse proxies must allow 25 MB uploads and
the UI’s two-minute processing window.

Gallery thumbnails and fullscreen derivatives are required. Responsive variants have independent
content-addressed keys. Public derivatives strip metadata and use immutable URLs. The authenticated
original endpoint returns `private, no-store` because originals can contain location and EXIF
metadata. Serve files through the API. [Media storage and cleanup](../docs/media-transfers.md)

The gallery endpoint returns localized, ordered metadata with a maximum page size of 100. Photo
metadata edits send Czech `alt` and optional `caption`, which have independent managed
translations. Reordering requires every photo ID exactly once and serializes changes on the parent
hike.

## Hike covers

Select an uploaded photo with `PUT /api/hikes/{hike_id}/photos/cover`. Send the proposed `photo_id`
and the acknowledged cover ID in `expected`. Use `null` for no cover. A stale selection needs
reconciliation before retrying.

Read the full cover or request the `thumbnail`, `card`, `mobile`, `desktop`, or `wide` variant from
`GET /api/hikes/{hike_id}/cover-image`. The database backup identifies the cover and its required
files. The matching media archive contains the bytes.

The shared fallback is packaged with the app and served from `GET /api/hikes/fallback/cover-image`.
Its master is kept alongside the derivatives in
[`media/fallback_cover`](src/knut_vandrar_backend/media/fallback_cover/). To replace it, generate
the cover variants with `optimize_cover_images` and the marker thumbnail with
`encode_gallery_images` using the gallery thumbnail profile. Update the frontend's version
digests to match the encoded files.

## Tests

Install the [development tools](../docs/local-development.md#development-tools). Run the backend suite from `backend/` with synthetic
settings.

```sh
python3 ../scripts/config.py run test backend -- .venv/bin/python -m pytest --no-cov
```

### Test databases and request identities

Use `reader_client` and `editor_client` for anonymous and authenticated requests against the same
SQLite fixture. Request tests build tables from models and leave the scheduler stopped. Native tests
exercise the migrated schema, PostgreSQL-specific constraints, locks, concurrency, and database
recovery.

From the repository root, `make .test-postgres` provisions disposable PostgreSQL and supplies
matching backup and restore clients. For a separately provisioned test server, set
`TEST_POSTGRES_URL` to an explicit loopback IP, port, user, and `kv_test` maintenance database. The
test account must be able to create databases and schemas. A private Unix socket uses the URL’s
single `host` query parameter with its absolute, owner-only directory. Use matching PostgreSQL
clients and a clean libpq environment. Set `REQUIRE_NATIVE_POSTGRES_TESTS=1` to fail before
collection when the server is unavailable. The scoped launcher forwards both settings.

### Listing baselines

[Listing tests](tests/test_listing_baselines.py) exercise visibility, sorted and paginated
responses, response digests, and query growth on SQLite and PostgreSQL. SQL ceilings are 24
statements for hikes, 18 for locations, and 12 for the compact collection. Growing a page from 1 to
50 rows may add at most two statements. Use `--profile-listings -s` with the PostgreSQL case of
`test_mixed_catalogue` to measure latency on a comparable host.

## Editorial REST API

`/api/editorial/v1` serves deployment-bound editorial credentials and the versioned schema. Human credential management is under `/api/admin/api-access` through the authenticated admin proxy. The Hikes and Locations routes enforce independent read and state-specific write grants, Manual translation targets and gallery ownership. Admin alone confirms linked publication changes through GET and POST `/api/locations/{location_id}/publication`. Apply `beta_011_location_access` after `beta_010_polygon` before starting the matching backend. Existing credentials retain only their previous grants. LOCAL, managed previews, DEV and PROD reuse their existing deployment binding and proxy keys. No new configuration is needed. [API specification and client setup](../tools/editorial/README.md)
