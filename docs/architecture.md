# Follow a hike through the application

A hiker plans a route, starts walking and later imports a recording. The plan describes the intended journey. The recording and live fixes describe what happened. An editor can correct the story without changing the original files. Keep those three responsibilities separate when you change a rule.

[Next.js](../frontend/src/app/) renders the public site, admin and Field. [FastAPI](../backend/src/knut_vandrar_backend/main.py) owns the HTTP contract. The domain modules apply the rules, [SQLAlchemy](../backend/src/knut_vandrar_backend/models/) maps the records and PostgreSQL enforces relationships and uniqueness. Media files live outside the database. The [database generation](database-backups.md#database-generations) and [frontend style ownership](../frontend/README.md#public-interface) keep storage history and presentation responsibilities explicit.

## Find the record

This diagram shows the relationships needed to debug a hike. The selection arrow follows `hikes.track_collection_id`. A separate ownership constraint gives each template exactly one owner, either a location or a hike.

```mermaid
erDiagram
    track_collections |o--o{ hikes : "selected by"
    track_collections ||--o{ track_routes : contains
    track_routes ||--o{ stage_completions : identifies
    hikes ||--o{ stage_completions : records
    hikes ||--o{ hike_translations : localizes
    hikes ||--o{ overnight_stays : includes
    hikes ||--o{ hike_recorded_files : orders
    hikes ||--o| hike_mapshare_files : imports
    hikes ||--o{ garmin_points : receives
    hikes ||--o| garmin_sync : checkpoints
    hikes ||--o{ hike_photos : illustrates
    hike_photos ||--o{ hike_photo_derivatives : supplies
```

A stage UUID survives a change in travel direction. The pair of hike and stage IDs identifies a completion. A display number can repeat. The [route guide](track-imports.md) covers template ownership, selection, orientation and replacement.

## Follow the lifecycle

The diagram shows common paths. Publication, locale visibility and lifecycle are separate decisions.

```mermaid
flowchart LR
    Plan[Planned] -->|Start published hike| Live[Ongoing]
    Arm[Discovery armed] -->|First valid fix| Live
    Live -->|Finish| Done[Completed]
    Live -->|Stop early| Stop[Aborted]
```

[Manual creation](../backend/src/knut_vandrar_backend/api/hike_imports.py) starts
an unpublished planned, completed or aborted hike at an existing location.
Only past hikes accept actual recordings at creation. A time zone suggestion
uses a unique observed zone, then the route start and route evidence. Leave an
unresolved choice for the editor. Retrying the same request ID and payload
replays its outcome. Reusing the ID for different input conflicts.

Arming discovery records a trigger. The first eligible fix after activation creates one provisional, published hike and clears the trigger. Discovery uses the arming time for the tracking boundary and the first valid fix for the actual start. It attaches a location only when one area matches. A partial unique index allows at most one ongoing hike. Discovery uses provisional publication until the normal [publication requirements](../backend/src/knut_vandrar_backend/hikes/publication.py) are satisfied. Related entities keep their own publication actions. Field and the editor validate the resulting tracking interval and publication state before commit. The editor can also enter a historical hike directly. [Lifecycle rules](../backend/src/knut_vandrar_backend/hikes/lifecycle.py) prevent moving below the initial lifecycle level. Completed and aborted share a level. Reopening an eligible hike clears its tracking end.

Use offset-aware instants at the API boundary, normalize to UTC for storage and elapsed time, and use the hike’s named time zone for local nights. The two autumn occurrences of 02:30 in Stockholm are distinct. A changed tracking start, a new or earlier end, or a changed zone requires confirmation of the calendar reset because it can remove manual stage and stay corrections. [Restore coverage](../backend/tests/test_local_time_restore.py) checks both instants and their protections.

### Dates and publication

| Editable field | When |
| --- | --- |
| Planned start | Planned |
| Planned end | Planned or ongoing |
| Actual start | Ongoing, completed or aborted |
| Actual end | Completed or aborted |

On start, a missing tracking start becomes the later of now and the planned
start, or now without a plan. Finishing fills a missing tracking end with now.
For duration, use the planned pair for planned hikes and ongoing hikes with
both planned dates. Otherwise use actual start to now while ongoing and the
actual pair when finished. A missing or nonpositive interval gives no duration.
Public dates prefer actual values independently of that calculation.

Ordinary publication requires the English title, published location and route
template, direction, a valid zone, start and end dates, positive duration,
complete start and end coordinate pairs, at least one tag and all required
translations. Check the [publication predicate](../backend/src/knut_vandrar_backend/hikes/publication.py)
after applying the proposed edits. Discovery has a provisional exception.

## Trace a public read

1. The [hike page](../frontend/src/app/%5Blocale%5D/hikes/%5Bslug%5D/page.tsx) resolves the locale and slug on the server. The [API route](../backend/src/knut_vandrar_backend/api/hikes.py) checks visibility before redirecting an old slug to the canonical resource.
2. [Public selection](../backend/src/knut_vandrar_backend/translations/public.py) checks publication, replay exclusion, enabled language and required localized dependencies. A missing dependency can explain why a published hike appears in one language only.
3. The page can send the masthead before slower gallery, map and neighbouring-hike reads finish. Keep unrelated reads out of this first render. The [production browser check](browser-visual-baseline.md) exercises the result with synthetic content.

The home and Hikes pages use a compact collection. [Category rules](../backend/src/knut_vandrar_backend/hikes/collection.py) have a Python reader and a SQL predicate so filtering precedes totals and pagination. Change them together. Distance above 100 km **or** duration above five days qualifies as long distance. At exactly 100 km and five days, overnight evidence still matters. For a finished hike, crossing a local night boundary alone leaves an overnight uncertain. [Collection tests](../backend/tests/test_hike_collection.py) cover the neutral result.

## Trace a section save

```mermaid
sequenceDiagram
    participant E as Editor
    participant A as FastAPI
    participant D as Hike edit
    participant P as PostgreSQL
    E->>A: Changed fields and acknowledged values
    A->>D: Apply scoped patch
    D->>P: Lock tracking, then hike
    alt Matching dataset receipt
        D-->>A: Return saved outcome with current hike
    else New request
        D->>D: Compare, reconcile and validate
        D->>P: Commit once or roll back
    end
    A-->>E: Saved fields or actionable error
```

The [editor](../frontend/src/admin/persistence.ts) retains an acknowledged baseline and a working draft. [Hike editing](../backend/src/knut_vandrar_backend/hikes/editing.py) owns the transaction. A matching dataset retry returns its saved outcome before comparing stale fields. This matters when an upload committed but its response never arrived. On a new edit, route selection, assignments and translation revisions share the session. A staged media reference remains pinned through commit or rollback.

A **412** means the editor’s context has changed. Compare with the new server values before retrying. A **422** can identify a specific field or explain why the edit as a whole is invalid. Keep the draft in both cases. See [section saves](admin-ui.md#section-saves-and-concurrent-edits) and [concurrent edits and receipt replay](../backend/tests/test_kv55_postgres.py).

## Understand a calculated value

The [automation registry](../backend/src/knut_vandrar_backend/hikes/automation.py) groups fields that must change together. For each enabled group, [reconciliation](../backend/src/knut_vandrar_backend/hikes/reconcile.py) uses the highest-priority available candidate. A protected value stays under editorial control. Inspect the selected source and alternatives before changing a calculation.

| Value | Candidate order and exceptions |
| --- | --- |
| Actual start and end times | Recorded GPX, then inReach. A planned start can bound tracking but cannot prove an actual start. |
| Distance and ascent | Recorded GPX, planned route, then inReach. Each metric chooses independently. Convert planned metres to `distance_km` once. Keep ascent in metres and missing elevation unknown. |
| Start and end coordinates | Recorded GPX, planned route, then inReach. For an aborted hike the intended end comes from the plan. The actual stopping point has its own fields. |
| Start and end names | Oriented endpoint, then reverse geocoding. Reconcile names after pin edits. Keep the alternative for the same coordinates when a poll skips lookup. |
| Stopping stage | First pending stage, then an unambiguous projection inside the selected scope. Retain protected stops within scope. |
| Actual stopping coordinates | Recorded GPX, then inReach. Without a template, an aborted hike’s intended endpoint remains manual or blank, subject to publication checks. |
| Overnight register and individual nights | Recorded GPX, then inReach. Protect membership separately from each stay’s coordinates, date range, arrival and departure. |
| Accommodation type and name | Matching OpenStreetMap feature, then unnamed Tent. |
| Stage status and completion date or time | Recorded GPX crossing, then inReach crossing. The completed lifecycle fixes status across the selected itinerary. |

Copying an alternative protects its group, including an intentional blank.
Re-enabling automation selects the best eligible candidate. Losing a source
can leave a retained value without current backing. Keep conflicts inspectable
and reject invalid combinations on save. See [distance and elevation](track-imports.md#distance-and-elevation)
for the difference between a missing measurement and zero.

[Observation selection](../backend/src/knut_vandrar_backend/tracking/store.py) chooses live inReach when the hike has a valid live fix, otherwise imported MapShare KML. Selection happens before filtering by the tracking window. Moving a boundary changes the eligible observations while preserving the original evidence. See [automation cases](../backend/tests/test_kv55_automation.py) and [stage results](../backend/tests/test_stage_completion.py).

## Resolve overnight stays

For a finished hike with a resolved zone, the [retrospective register](../backend/src/knut_vandrar_backend/overnights/retrospective.py)
reserves each supported local night for its existing stay before allocating
unclaimed dates. A date counts once. Preserve protected membership and grouping.
An enabled register can recreate a deleted stay if its date is free.
[Field review](../backend/src/knut_vandrar_backend/api/field_overnights.py) checks
each night’s identity and revision. Rejecting one night separates it from
its group and retains evidence to suppress overlapping detections.

[Public markers](../backend/src/knut_vandrar_backend/overnights/service.py)
require verified land. An automatic provisional stay also needs a successful
matching accommodation lookup. A retained editing pin without effective dates
stays off the public map. A [point-of-interest lookup](../backend/src/knut_vandrar_backend/overnights/poi.py)
shares the durable cache with live processing. A failed lookup can retry
after backoff. A successful search with no match keeps the Tent fallback.
Respect manual accommodation and coordinate protection during background
enrichment and land checks. See [overnight tests](../backend/tests/test_overnights.py).

## Diagnose a stopped trail

Compare the last successful poll, feed coverage, latest valid point and retry time in Garmin or Field. A successful empty read can advance coverage. A failed request keeps the last confirmed window. API health alone cannot establish tracking continuity. The [poller](../backend/src/knut_vandrar_backend/tracking/worker.py) shares the tracking lease with editor operations. Follow [tracking and recovery](tracking-recovery.md#what-survives-a-restart) for overlap, transaction boundaries and the final read before finishing a hike.

## Distinguish the plan from the published hike

A draft can release a slug that has never been public. Once a localized URL has been public, its history survives renaming and withdrawal. After republication, an old slug redirects to the current canonical URL. An alias equal to the current slug resolves directly. Each language reserves its own slug. This also applies from the first public URL of a provisional hike. Follow [localized names](../backend/src/knut_vandrar_backend/translations/core.py), the [public reader](../backend/src/knut_vandrar_backend/api/hikes.py) and [slug history tests](../backend/tests/test_kv55_domain.py).

An aborted hike keeps its intended destination for editing. Readers see the effective range in travel order and the actual stop. The stopping stage identifies the correct pass through a repeated location. Stopping partway through a stage does not complete it. Label the unwalked destination as the planned finish. Use the actual stopping coordinates when the stop has no name. Show the first and last official identifiers in traversal order. Omit an incomplete range and an ordinary one-stage range. An aborted hike ending in its first stage can show that single identifier. [Projection tests](../backend/tests/test_kv55_batch14.py) distinguish the two views.

A [stage](../backend/src/knut_vandrar_backend/stages/service.py) keeps its documented date or instant when its status changes, including when completing a hike overrides a protected Pending status. The editor can inspect crossing evidence and pending documentation. Show public dates only on completed stages. See [automation in the editor](admin-ui.md#automation-in-the-hike-editor).

## Trace other side effects

| Question | Owner | Verification |
| --- | --- | --- |
| Can an edit create a paid request? | [Translation editing](../backend/src/knut_vandrar_backend/translations/editing.py) checks source and target revisions. Manual edits protect and approve the unit. Paid work requires separate confirmation of a model and count. The [worker](../backend/src/knut_vandrar_backend/translations/worker.py) rechecks the job before dispatch. | [Field translations](../backend/tests/test_field_translations.py) |
| Could a retry lose a point or a correction? | [Tracking diagnostics](../backend/src/knut_vandrar_backend/tracking/diagnostics.py) distinguish no new point, retry, stale and failed states. Field uses its own simulated clock during replay. | [Recovery](../backend/tests/test_expedition_recovery.py) and [status](../backend/tests/test_poll_diagnostics.py) |
| What if a file write stops halfway? | [Media storage](../backend/src/knut_vandrar_backend/media/storage.py) stages files on the same volume, checks size and digest, syncs and publishes atomically. PostgreSQL retains the references. Recovery needs the [matched inventory](database-backups.md). | [Interrupted publication and cleanup](../backend/tests/test_media_transaction_recovery.py) |
| Can a hike use two exclusive tags? | [Tag assignments](../backend/src/knut_vandrar_backend/tags/service.py) enforce entity scope and group exclusivity under the registry lock. | [Assignment races](../backend/tests/test_tags.py) |
