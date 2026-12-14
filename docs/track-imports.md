# Route templates and recordings

## Templates

A route template has one owner. A location can own reusable templates, including
drafts. A hike owns its custom upload or recording-derived template. Promoting it
to a reusable template keeps the identity and the hike's selection. Duplication
creates an independent draft with new stage IDs that references the same
content-addressed GPX bytes.

A template has a mandatory, unique name. Canonical positions determine order and
stable stage UUIDs preserve identity across edits and travel directions. An
official identifier is optional text. It can repeat, descend or use values such
as `27A` and `30:2`. A stage label combines the optional identifier with its
oriented endpoints. A separately authored Route name is optional and stored on
each stage. The common-name checkbox reflects the current names and copies an
entered value to all stages on save. Replacing different individual names
requires confirmation. The hike’s own Named route title and URL are separate
from the stage names. A trail location locks those two fields and preserves
the stored values.

Template preparation requires a choice between Preserve imported direction and
Reverse imported direction even for one stage. A plain template ZIP uses member
order. A Plotaroute collection uses manifest `source_order`. Reverse inverts the
entire sequence, each stage’s effective geometry, and its endpoint names. The
import preserves original GPX bytes, identifiers and source metadata. A plain
GPX can be imported without metadata. For an individual Plotaroute GPX, the
matching JSON uses the same route-record format as a collection.

The preparation feature shows the filename, GPX count, first and last stages and
omitted count where applicable. Only unambiguous source metadata supplies start
and end names or suggests an official identifier. A Plotaroute title can suggest
the template name. An uploaded file never supplies the editorial Route name.
For a hike title suggestion, distinguish an explicit planning title from a
filename. Only the former takes precedence over recorded metadata.
For a template derived from a recording, establish [recording order](#actual-evidence)
first. Preserve makes the hike Forward and Reverse makes it Backward. Both
choices retain the original recording.

Publication is explicit and checks the owner, name, geometry, itinerary and
stage endpoint names. Published or associated templates permit descriptive
changes. Only an unused location-owned draft permits geometry replacement,
addition, deletion and reordering. Stage management shows the complete
canonical itinerary. Reordering builds a draft order by stable UUID. Save order
persists the complete order in one transaction. Canonical reversal is an
import choice. The hike editor uses explicit replacement to choose a different
template. A selected template cannot simply be detached. A published hike
needs a published replacement. An ongoing hike locks replacement. Only a
discovered ongoing hike may receive its first template during tracking.
A confirmed replacement resets stage results and the stopping
stage. A reusable template stays available. [Selection](../backend/src/knut_vandrar_backend/tracks/selection.py)
retires the former hike-owned template only once its dependencies are gone.
A protected dependent result can keep it alive. Reconcile dependencies,
validate publication and retire eligible templates in the same transaction.
Rollback preserves the selection and stage results. Keep the editor draft
retryable and apply the normal media retention rules to unreferenced files. [Replacement tests](../backend/tests/test_hike_imports.py)
cover that case, retained GPX bytes and rollback on a publication failure.

## Hike route scope

A hike chooses a traversal of the whole template or a contiguous interval
between stable stage IDs. Whole-template and single-stage choices require a
direction. A range between distinct stages determines the direction from the
chosen itinerary positions. Geometry is oriented on read, including the order of
its disconnected segments. The same selection feeds maps, downloads, stage
progress, endpoint candidates, and planned metrics. Narrowing the scope
prunes excluded stage results, including retained results. An excluded stopping
stage returns to automation. Preserve in-scope stage identities and protections.
Replacing the template resets results across the entire selection.

Aborted hikes keep their intended destination and stopping point separately.
The selected stopping stage guides projection when the route passes through the
same location more than once. Planned distance and ascent are clipped at the
projected stop.

## Actual evidence

A multipart recording uses the earliest valid offset-aware trackpoint in
each file to establish order. When that cannot order the files uniquely,
every member needs a distinct prefix of one to nine digits and an underscore,
such as `001_lake.gpx` and `002_ridge.gpx`. The [recording reader](../backend/src/knut_vandrar_backend/tracking/recordings.py)
reports overlapping intervals separately. Deduplicate identical members by
digest and timed fixes by UTC instant, longitude and latitude. Distinct
overlapping geometry still contributes to distance. Preview and save follow the
same ordering rule. The [archive reader](../backend/src/knut_vandrar_backend/tracks/import_zip.py)
also checks paths, sizes and normalized filename collisions. An archive
with two equivalent Unicode filenames fails before either can mask the other.
Preview and import accept flagged or unflagged UTF-8, fall back to CP437 for
unflagged names and compare basenames in Unicode NFC. They skip hidden files
and macOS metadata. Unsafe paths, encrypted files and non-regular members fail
validation.

Recorded GPX and imported inReach KML are independent current datasets.
[Dataset edits](../backend/src/knut_vandrar_backend/hikes/datasets.py) are
locked during an ongoing hike. A new
valid upload replaces the preceding dataset of the same kind. Live observations
accumulate independently. Once a valid live fix has been collected, the live
dataset takes precedence in the inReach family and further KML uploads are
unavailable.

Tracking boundaries filter the retained observations. The lower bound is the
explicit start or the planned start. The upper bound comes from the explicit
tracking end. Actual dates are derived separately. Untimed imported GPX can
supply geometry and has no timestamp evidence.

The shared hike editor displays the actual source and available alternatives
for automated fields. Manual changes protect a functional group. Enabling
automation applies its highest eligible candidate. The selected route and files
are preserved through [media transfers](media-transfers.md).

An actual route edit can include both a GPX recording and a KML file. They
share one acknowledged baseline and [save transaction](../backend/src/knut_vandrar_backend/hikes/editing.py).
A rejected replacement must leave the saved files and provenance intact.
Reusing the same recovered KML bytes keeps the recovered origin. A distinct
upload has its own origin. See [retention tests](../backend/tests/test_kv55_batch14.py)
and [evidence precedence](architecture.md#understand-a-calculated-value).

The [admin proxy](../frontend/src/admin/uploads.ts) and [API](../backend/src/knut_vandrar_backend/api/upload_limits.py)
limit the encoded hike edit to 72 MB, including Base64, the baseline and metadata.
One save accepts one GPX or GPX ZIP plus one KML. Each GPX is limited to 25 MB,
the recording ZIP to 35 MB, its expanded contents to 150 MB and 500 GPX files,
and the KML to 16 MiB. Decoded files still undergo XML and archive validation.
Keep the original members byte for byte. A retry or a repackaged ZIP with the
same ordered content keeps the existing evidence identity and retrieval metadata.

## Distance and elevation

Choose distance and ascent [independently](architecture.md#understand-a-calculated-value).
For example, a recording can supply the distance while a template supplies
the ascent if some recorded heights are missing.

- **Geometry.** Sum horizontal [Haversine distances](../backend/src/knut_vandrar_backend/maps/geometry.py)
  with a radius of 6,371,008.8 m. Measure [recorded GPX](../backend/src/knut_vandrar_backend/tracking/recordings.py)
  in file order within the tracking window. Never bridge files, separate segments
  or excluded runs. Distinct overlapping recordings can both contribute.
- **Timed observations.** [Successive fixes](../backend/src/knut_vandrar_backend/tracking/statistics.py)
  must belong to the same segment, have coordinates and be more than zero and at
  most 45 minutes apart. A speed above 6 m/s breaks the run. With no valid
  pair, distance and elevation are unknown.
- **Elevation.** Split at missing or non-finite heights. In each continuous run,
  [the detector](../backend/src/knut_vandrar_backend/maps/elevation.py) tracks the
  lowest point until a rise reaches 3 m. Count the full rise from that low to
  the highest subsequent peak. A fall of at least 3 m confirms the peak and
  starts the next search from the current height. Include the last qualifying
  climb even without a fall. Measure descent by running the same calculation
  backwards. This filters noise but can omit real short climbs. A recorded or
  timed total needs heights at both ends of every eligible edge.
- **Full stages.** Keep the original Plotaroute strings in `TrackRoute.details.source`.
  [Source metrics](../backend/src/knut_vandrar_backend/tracks/source_metrics.py)
  override geometry individually for the associated file. Distance must be
  positive in km or mi. Ascent and descent accept zero or positive values in
  m or ft, optionally followed by a parenthetical rate. Convert to metres
  using 1,609.344 m per mile and 0.3048 m per foot. Check the original geometry
  digest, falling back to the older source digest or the co-stored original
  on older imports. Replacing geometry retains the association with the old
  file. A mismatch or invalid value falls back to measurement. Swap ascent and
  descent when the net effect of import direction and traversal reverses the file.
- **Partial stage.** [Clip at the projected stop](../backend/src/knut_vandrar_backend/maps/progress.py)
  before measuring. Interpolate the height between edge endpoints for an
  interior stop. At the start of an edge, ignore its unwalked end. Never
  prorate supplied totals. Earlier complete stages keep their own metrics.

Stage displays can use available pairs and round each stage separately.
The [compiled itinerary](../backend/src/knut_vandrar_backend/tracking/routes.py)
needs complete coverage or a valid supplied metric for every contributing
stage to report total ascent. Round hike distance to two decimal places in
kilometres and ascent to whole metres after aggregation. A [metrics-only
refresh](../backend/src/knut_vandrar_backend/hikes/metrics.py) recalculates
the same candidates and stored conflict alternatives. It leaves protected
values, stage results, stays and source records intact.

## Reusing imported evidence

[Imported evidence](../backend/src/knut_vandrar_backend/tracking/imported_evidence.py)
retains segment order and untimed points for geometry. Calendar, crossing and
endpoint calculations that use timed fixes order them by UTC instant and stable
source ID. PostgreSQL holds live fixes and compact imported results. It does
not need a second copy of every imported point.

[Cached candidates](../backend/src/knut_vandrar_backend/tracking/candidates.py)
include boundaries, metrics, crossings and each proposed night’s local date,
pin, arrival and departure. Keep these proposals even if the editor combines
or suppresses nights. Match ordered digests and the effective tracking window
per source. Crossings also depend on the oriented route, nights on the time
zone and detection cutoff. An empty calculation is reusable. Ordinary reads
and unaffected edits reuse valid results. Replacing one source leaves the other
intact. Explicit recalculation reads the evidence again. Keep the [matching
files and provenance](database-backups.md#database-generations) with the database.
