# Maps and live progress

Knut vandrar uses MapLibre to render interactive hike maps and a collection overview. OpenFreeMap
supplies the basemap. Mapterhorn supplies [terrain data](../maps/TOPOGRAPHY.md) for contours and
hillshade. Locally rendered [locator artwork](hike-locator-geography.md) uses bundled geography.

## Public maps

The hike map shows the selected GPX route and applicable stage, live position, and overnight
overlays. Inline maps preserve page scrolling and use modifier-key zoom or two-finger panning.
Fullscreen maps accept ordinary scroll and touch gestures. A basemap failure displays a warning and
the GPX download in the inline map’s reserved space.

The overview shows published hikes with known start coordinates. Each marker displays the first
available label in the current language, in this order: hiking locality, associated trail or area,
start name, broader geographic label, then hike title. Markers cluster at low zoom and selection
highlights the corresponding card. The map reserves its space before loading. An
interactive loading state covers initial tiles, camera, and markers. Failed or stalled requests
release that state and leave the collection usable.

## Location maps

The overview and detail maps use the same single-line labels at weight 600. On the overview,
the label and its geometry share hover feedback. When a hiking area covers at least 75% of
the map viewport, only the label highlights. Coverage uses the projected polygon clipped to
the visible frame, excluding holes and the inline header backdrop. Coverage updates when
navigation settles. A selectable trail wins an overlap, followed by the largest eligible area.
Excluded locations remain visible at 45% opacity and cannot be selected. The selection
checkmark expands and collapses with the map overlay timing unless the visitor prefers
reduced motion.

Keep the stored boundary for Garmin discovery. The optional 10 m import simplification protects
topology in a local metric projection. On the map, MapLibre separately simplifies polygon tiles
at 1.1 tile pixels. This removes small shoreline details at a distance and restores detail as
the visitor zooms in. The fill, outline and casing use the same tiles. Clipping and pixel
rounding can obscure tiny inlets, so never use rendered tiles for geographic inclusion tests.
Trails retain the standard MapLibre tolerance. No polygon rewrite or migration is needed.

Both location maps start with **Places** off. The toggle sits above the credits at the
bottom right, clear of the mobile preview panel. It uses the hike map’s symbols from zoom 11.
Visible tiles only supply candidates. Keep the results for tiles that stay in view when
the camera moves, so newly arriving batches do not interrupt existing labels.
Trails use the Hike map’s 500 m route limit, reduced to 100 m for picnic sites, picnic
tables and generic shelters. Areas use their stored polygon including holes. The overview
includes each place once if any unfiltered geometry qualifies. Locations without geometry
contribute no places.

## Live tracking

Only published ongoing hikes show live progress. The backend polls Garmin when a hike is ongoing or
discovery is armed. It uses stored, valid inReach fixes inside the hike’s tracking window for public
progress. The browser refreshes progress every 30 seconds. After 30 minutes without a fresh fix, the
marker shows a stale status and its last update time. [Tracking operations](tracking-recovery.md)

The matcher projects fixes onto the ordered route and evaluates candidates using distance along the
route, elapsed time, prior matches, and available course. Ambiguous fixes, off-route points, and
backtracking retain the last reliable public position. Disconnected segments contribute no distance
across their gaps.

Elapsed time begins at the first valid Garmin fix. Average progress is calculated at local midnight
starting at least 72 hours after that fix, with a resolved hike time zone. The finish estimate
begins after 72 hours. Its final-day estimate uses at least three eligible forward walking intervals
and ignores gaps over 45 minutes. Insufficient qualifying intervals retain the day estimate. Route
completion requires both the matched route position and the GPS fix to be within 50 m of the
endpoint.

Overnight labels use local calendar days from the hike’s start. Multiple detections on one date
share a label. Missing dates leave gaps.

## Local replay

Local replay supports approved KML fixtures under `backend/dev-data/<hike-id>/` and synthetic
recordings in tests. Compose mounts the workstation source into the backend. Build images and Python
packages exclude these files.

An authenticated read-only replay on the original map uses the same parser and matcher against fixes
recorded before the selected replay time. It can show backward movement without writing tracking
records. Operational replay uses a duplicate hike and shares its clock with Field. Replay duplicates
and results require administrator access.
