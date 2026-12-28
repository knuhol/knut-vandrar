# Application architecture

## Components and data ownership

| Component                                               | Responsibility                                                                                                                                        |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Next.js](../frontend/README.md)                        | Renders public pages and the authenticated admin and Field interfaces. Server-side code calls FastAPI and keeps the editor token outside the browser. |
| [FastAPI](../backend/README.md)                         | Owns the HTTP contract, authorization, validation, and domain operations. Polling and translation workers use the same domain and persistence layers. |
| PostgreSQL                                              | Stores publication state, content, translations, route relationships, observations, and media references. Alembic manages the schema.                 |
| [Media storage](media-transfers.md)                     | Stores original uploads and generated image variants by content digest.                                                                               |
| [Browser extensions](../tools/downloader-extensions.md) | Export route and activity files for import. They run independently of the application.                                                                |

A hike belongs to a location where applicable and can select a route template. Templates belong to a
location or a hike. The selection identifies a traversal of the planned route. A stage UUID survives
a change in direction, and a completion belongs to the hike and stage pair. Official stage
identifiers are display values and can repeat. [Route templates and scope](track-imports.md)

## Locations

A location needs a Lowlands or Mountains assignment to move from draft to published, alongside
the country and translation checks. A cover is optional. Public reads use terrain artwork when
a cover is absent, unavailable or selected from a draft hike. Draft, missing geometry, missing description and missing
ratings have distinct meanings. Only the publication state and existing locale access policy
determine public access. Normal hike publication depends on the associated location being
published. Automatic Garmin discovery retains its existing exception.

Each location orders direct uploads and linked hike photos together. Uploads use their own
`sort_order`. A linked photo has a Location position keyed by source ID even before its first
local text or visibility edit. Source gallery edits do not move these positions. New links append
in hike order. Moving a hike, replacing an image or withdrawing a hike individually retires the
old usage. A joint withdrawal preserves the prepared gallery.

An area has one WGS84 GeoJSON Polygon with optional holes, a filename, revision and geographic
area. A replacement must match the current revision. Opt-in simplification uses a local metric
projection and a topology-preserving 10 m tolerance. Only the validated final ring coordinates
are stored. Garmin uses inclusive coverage and assigns only a unique published area. The area
measurement is for map overlap priority and has no effect on assignment. A trail can instead
select one of its own templates. Its ordered stage segments, including reversed geometry, become
map coordinates without a separate template publication action. Locations offer no GPX download.

Apply `beta_009_locations` and `beta_010_polygon` in order with the matching application build.
The first migration adds optional data and copies the corresponding translation policy references.
The second converts prior discovery rectangles to polygons before dropping the old column.
Publication states are unchanged. Rebuild Python services for Shapely and NumPy, keep old
writers stopped during the schema change and retain a verified, matched database and media
backup for rollback. Neither editorial backfill nor new environment variables are required.

## Hike lifecycle

Planned hikes can start as ongoing and finish as completed or aborted. Manual creation can also
enter a completed or aborted hike. Only past hikes accept actual recordings at creation. A creation
retry with the same request ID and payload returns the original outcome. A different payload under
the same ID conflicts.

Garmin discovery can create a provisional published hike on the first eligible fix after arming.
Arming time defines the tracking boundary, and the fix defines actual start. Discovery attaches a
location only when exactly one published area matches. Draft areas do not participate.
PostgreSQL permits one ongoing hike. The lifecycle rules
enforce the initial status floor, treat completed and aborted as equivalent for that floor, and
clear the tracking end when an eligible hike reopens. [Tracking operations](tracking-recovery.md)

### Dates and publication

| Field         | Editable states                |
| ------------- | ------------------------------ |
| Planned start | Planned                        |
| Planned end   | Planned or ongoing             |
| Actual start  | Ongoing, completed, or aborted |
| Actual end    | Completed or aborted           |

Use offset-aware timestamps at API boundaries, UTC instants for storage and elapsed time, and the
hike’s named time zone for calendar dates. The two occurrences of 02:30 during the autumn clock
change represent different instants. Confirm a calendar reset before changing the tracking start,
setting the tracking end or moving it earlier, or changing the time zone, because recalculation can
remove manual stage and overnight corrections.

Starting fills a missing tracking start with the later of now and the planned start. Finishing fills
a missing tracking end with now. Duration uses the planned pair for planned hikes and for ongoing
hikes with both planned dates. Otherwise it uses actual start through now when ongoing and the
actual pair when finished. Missing or nonpositive intervals have no duration. Public dates prefer
actual values.

Publication requires a Czech title, published location and route template, direction, valid time
zone, start and end dates, positive duration, complete start and end coordinate pairs, a tag, and
all applicable editorial text in Czech, English, and Swedish. An optional field can stay empty in
all languages. Hiking locality can also be partially translated on a published hike. Garmin discovery supplies
localized names and publishes immediately, even when the location, route or dates are unfinished. Draft hikes may link to draft areas or trails.
A published hike may only link to a published location. Converting a location to draft requires
confirmation of every linked published hike. Admin withdraws them together in one transaction.
When publishing a location, Admin can include individually selected eligible draft hikes.
The server rechecks the confirmation and publication rules under lock before changing either entity.

Publication and subsequent edits validate applicable text and dependencies in the write
transaction. Public hike and media reads require a published, non-private hike and an enabled
locale where applicable. Only replay creation sets the immutable private flag. Removing replay
metadata does not make the hike public.
[Publication validation](../backend/src/knut_vandrar_backend/hikes/publication.py)

### Hike categories

The collection uses the same classification for display and SQL filtering. Distance over 100 km or
duration over 120 elapsed hours qualifies as long distance. At or below these thresholds,
classification requires a distance, a positive duration, and overnight evidence. The card, hike
page, and category filter use the hike’s saved distance. Automation selects and saves that value.
Classification uses it regardless of its source. Planned and ongoing hikes use their planned window.
Crossing the next 04:00 in the hike’s time zone indicates a planned overnight. Completed and aborted
hikes use actual dates. A confirmed stay establishes an overnight for finished hikes. A window
that ends before the next 04:00 qualifies as a day hike. A finished hike that crosses that boundary
without a confirmed stay stays unclassified.
[Category implementation](../backend/src/knut_vandrar_backend/hikes/collection.py)

## Public reads

Next.js resolves the locale and slug on the server. FastAPI checks publication, privacy and the
enabled language before returning the record or redirecting a historical slug. A localized slug becomes reserved once published, including provisional
publication. Renaming or withdrawing the record preserves that history, and republication redirects
historical slugs to the current public URL. A slug that has only been used in a draft can be
released. [Search and metadata](search-and-sharing.md)

Administrators can list every saved hike at `/api/hikes` and open it by ID, even when a
translation is missing. The listing prefers the requested locale, then Czech, and returns empty
text when neither exists. Published website entries, announcements, and collection cards follow
public visibility even in an admin session. Draft previews and LOCAL replay remain private.

An aborted hike retains its planned destination for editing. Public views use the effective range in
traversal order and the actual stop. Label the unwalked endpoint as the planned finish. A stop
partway through a stage leaves it incomplete. Show the first and last official identifiers when the
range is complete, omitting ordinary single-stage ranges. An abort on the first stage can show that
stage’s identifier. Public stage dates appear only on completed stages.
[Route scope](track-imports.md#hike-route-scope)

## Editor writes

The editor maintains an acknowledged server baseline, a working draft, and the submitted snapshot.
The API forwards a scoped patch to
[hike editing](../backend/src/knut_vandrar_backend/hikes/editing.py), which locks tracking before
the hike and commits related domain updates together. A matching dataset retry returns its saved
receipt before stale-field validation. New changes compare submitted fields with the acknowledged
baseline, validate the result, and commit or roll back together. Staged media remains protected
through the transaction.

HTTP 412 indicates a stale editing context. HTTP 422 indicates invalid input or an invalid
combination of fields. Both responses preserve the working draft and allow the editor to resolve the
problem. [Editor persistence](admin-ui.md#section-saves-and-concurrent-edits)

Managed translations track field and target revisions. Ordinary saves and review status changes use
database writes. Paid translation jobs require a separately authorized submission. Tag writes
enforce scope and group exclusivity under the tag registry lock.
[Translation processing](../backend/README.md#translation-processing)

## Derived hike data

Automation chooses the first eligible candidate for each enabled field group. Manually entered
values and explicitly selected alternatives are protected, including intentional blanks. Re-enabling
automation selects an eligible candidate. A value can remain stored after its source becomes
unavailable. Record and display that provenance when reconciling changes.

| Field group                             | Source order and constraints                                                                                                                            |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Actual start and end                    | Recorded GPX, then inReach. A planned start can bound tracking.                                                                                         |
| Distance and ascent                     | Recorded GPX, planned route, then inReach. Each metric selects a source independently.                                                                  |
| Start and end coordinates               | Recorded GPX, planned route, then inReach. An aborted hike’s planned endpoint and actual stopping point are separate.                                   |
| Start and end names                     | Oriented stage endpoint, then reverse geocoding. Reconcile after pin changes.                                                                           |
| Stopping stage                          | First pending stage, then an unambiguous in-scope projection. A protected in-scope stop is retained.                                                    |
| Actual stopping coordinates             | Recorded GPX, then inReach. Without a template, the intended endpoint of an aborted hike is manually set or blank, subject to publication requirements. |
| Overnight register and individual stays | Recorded GPX, then inReach. Register membership and individual stay fields have separate protections.                                                   |
| Accommodation type and name             | Matching OpenStreetMap feature, then unnamed Tent.                                                                                                      |
| Stage status and completion time        | Recorded GPX crossing, then inReach crossing. Completion fixes the itinerary’s stage status while retaining recorded dates and times.                   |

Live inReach observations take precedence over imported MapShare KML once the hike has a valid live
fix. The source is selected before applying the tracking window. Changing the window changes which
fixes contribute without rewriting the source files.
[Route metrics](track-imports.md#distance-and-elevation)

### Overnight stays

Retrospective reconciliation allocates each local night once. Existing stays reserve their supported
dates before the algorithm assigns unclaimed dates. Preserve protected membership and grouping. An
enabled register can recreate a deleted stay if its date is free. Rejecting a detected night in
Field separates it from its group and suppresses overlapping detections.

Public markers require verified land. Automatically detected provisional stays also require a
successful accommodation match. Pins with no effective dates remain editor-only. Nearby
accommodation uses a shared cache and retries failed requests after backoff. A successful search
with no match retains the Tent fallback. Background enrichment respects manually protected
coordinates and accommodation values.

## Agent-assisted editorial delivery

The mounted FastAPI application at `/api/editorial/v1` has its own bearer scheme and OpenAPI contract. The admin application manages credentials via its authenticated Next proxy. Each operation applies to one existing hike or location. Separate grants protect each entity. The API reuses the Czech-source translation, gallery, achievement and location rules. Only Manual targets accept editorial translation writes. A successful mutation and its receipt commit together. Separate operations are independent. The access log retains minimal metadata for 90 days. [API and client contract](../tools/editorial/README.md)
