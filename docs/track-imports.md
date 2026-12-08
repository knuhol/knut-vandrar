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
requires confirmation.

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
Recorded GPX ZIPs retain numeric-prefix sequencing. When deriving a template
from the actual recording, Preserve makes the hike Forward and Reverse makes
it Backward. The actual recording stays intact.

Publication is explicit and checks the owner, name, geometry, itinerary and
stage endpoint names. Published or associated templates permit descriptive
changes. Only an unused location-owned draft permits geometry replacement,
addition, deletion and reordering. Stage management shows the complete
canonical itinerary. Reordering builds a draft order by stable UUID. Save order
persists the complete order in one transaction. Canonical reversal is an
import choice. The hike editor uses explicit replacement to choose a different
template. Replacement resets stage results and the stopping stage. A reusable
template stays available, while an exclusively owned template is removed.

## Hike route scope

A hike chooses a traversal of the whole template or a contiguous interval
between stable stage IDs. Whole-template and single-stage choices require a
direction. A range between distinct stages determines the direction from the
chosen itinerary positions. Geometry is oriented on read, including the order of
its disconnected segments. The same selection feeds maps, downloads, stage
progress, endpoint candidates, and planned metrics.

Aborted hikes keep their intended destination and stopping point separately.
The selected stopping stage guides projection when the route passes through the
same location more than once. Planned distance and ascent are clipped at the
projected stop.

## Actual evidence

Recorded GPX and imported inReach KML are independent current datasets. A new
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
