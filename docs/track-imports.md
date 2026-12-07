# Route templates and recordings

## Templates

A route template has one owner. A location can own reusable templates, including
drafts. A hike owns its custom upload or recording-derived template. Promoting it
to a reusable template keeps the identity and the hike's selection. Duplication
creates an independent draft with new stage IDs that references the same
content-addressed GPX bytes.

A template's stage position, stage identity, and official stage number serve
different purposes. The position establishes the canonical itinerary. The ID
identifies the stage across metadata edits and both directions. The number is
optional display text.

A plain GPX is one stage. A numbered ZIP establishes file order by unsigned
numeric prefix. A Plotaroute ZIP uses the extension's manifest
`source_order` and any explicit endpoint or stage-number metadata. Imports
write directly to a draft template. Publication is an explicit template action
that checks the owner, name, geometry, itinerary, and stage endpoint names.

Published or associated templates permit descriptive changes. Only an unused,
location-owned draft permits geometry replacement, addition, deletion, or
reordering of stages. An associated template can be changed through explicit
replacement on the hike. Replacing it resets stage results and the stopping
stage. A reusable template remains available after replacement, while an
exclusively owned template is removed.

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
