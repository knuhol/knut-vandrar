# Route templates and recordings

## Templates

A route template describes planned geometry and an ordered itinerary. A location owns reusable
templates. A hike owns its custom upload or recording-derived template. Promoting a hike-owned
template retains its identity and selection. Duplicating a template creates an independent draft
with new stage IDs and references the same GPX bytes.

Templates require unique names. Canonical positions determine order and stable stage UUIDs identify
stages. Official identifiers are optional text and can repeat, descend, or include suffixes. The
stage label uses the identifier and oriented endpoints. The optional Route name is a separate stage
field. Setting a common Route name copies it to all stages on save and requires confirmation if
individual names differ.

### Import a template

| Source                | Ordering                             |
| --------------------- | ------------------------------------ |
| GPX                   | Single stage.                        |
| Plain GPX ZIP         | Archive member order.                |
| Plotaroute collection | Manifest `source_order`.             |
| Recorded GPX          | [Recording order](#actual-evidence). |

Choose **Preserve imported direction** or **Reverse imported direction** for every template,
including single-stage templates. Reversal changes the itinerary order, effective geometry, and
endpoint names. Original bytes, identifiers, and source metadata are retained. For a Plotaroute
single route, supply its GPX and matching route-record JSON. A plain GPX can be imported without
metadata.

The preview shows the files and resulting route. Unambiguous source metadata can suggest endpoints,
identifiers, and a template title. Route name remains editorial input. When deriving a template from
a recording, Preserve makes the hike Forward and Reverse makes it Backward. Both use the same
original recording.

### Publish or replace a template

Publication validates ownership, name, geometry, itinerary, and stage endpoint names. Published and
associated templates allow descriptive edits. Geometry replacement, stage addition or deletion, and
reordering are available only for unused location-owned drafts. Save a reordered itinerary as one
transaction using stage UUIDs.

Replace a selected template with the explicit replacement action. A published hike needs a published
replacement. An ongoing hike locks replacement. A discovered ongoing hike can receive its first
template. A confirmed replacement resets stage results and the stopping stage. The transaction
retires a former hike-owned template only after its remaining dependencies are cleared. Failed
validation rolls back selection and stage changes.
[Selection rules](../backend/src/knut_vandrar_backend/tracks/selection.py)

## Hike route scope

A hike selects the whole template or a continuous stage range. Whole-template and single-stage
selections require a direction. A range between distinct stages determines direction from their
canonical positions. Maps, downloads, stage progress, endpoint candidates, and planned metrics use
the same selection and read geometry in travel order.

Narrowing scope removes results outside the new interval and restores automation for an excluded
stopping stage. Stage identities and protections inside the interval are retained. For an aborted
hike, the selected stopping stage identifies the correct pass through a repeated location and
determines where to clip the planned distance and ascent. The intended endpoint remains available
separately.

## Actual evidence

A multipart recording is ordered by the earliest valid offset-aware trackpoint in each GPX file. If
those times cannot uniquely order the files, each filename must have a distinct prefix of one to
nine digits followed by an underscore, such as `001_stage.gpx`. Preview and save use the same
ordering. Identical members are deduplicated by digest, and timed fixes by UTC instant, longitude,
and latitude. Distinct overlapping geometry can still contribute to distance.

The importer checks ZIP member paths, file types, sizes, and normalized filename collisions. It
accepts UTF-8 filenames and falls back to CP437 for unflagged names. It compares basenames in
Unicode NFC, skips hidden files and macOS metadata, and rejects unsafe paths, encrypted files, and
non-regular members. [Archive validation](../backend/src/knut_vandrar_backend/tracks/import_zip.py)

Recorded GPX and imported MapShare KML are independent datasets. A valid upload replaces the
preceding dataset of the same kind. Dataset edits are locked during an ongoing hike. Live
observations accumulate separately and take precedence over KML once the hike has a valid live fix.
The effective tracking window uses the explicit start or planned start, and the explicit tracking
end when set. Untimed GPX can supply geometry.

| Upload limit                                     | Maximum                                          |
| ------------------------------------------------ | ------------------------------------------------ |
| Encoded hike edit, including Base64 and metadata | 72 MB                                            |
| Each GPX                                         | 25 MB                                            |
| GPX recording ZIP                                | 35 MB compressed, 150 MB expanded, 500 GPX files |
| KML                                              | 16 MiB                                           |

A save can include one GPX or ZIP and one KML. It uses one baseline and transaction. A retry or
repackaged ZIP with the same ordered content retains the evidence identity and metadata. Reusing the
same recovered KML preserves its recovered provenance. Keep original files in the
[matching media inventory](media-transfers.md).

## Distance and elevation

Distance and ascent select eligible sources independently.
[Candidate order](architecture.md#derived-hike-data)

| Calculation                 | Rule                                                                                                                                                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Horizontal distance         | Sum Haversine distances using a radius of 6,371,008.8 m. Compute recorded GPX in file order within the tracking window and split at disconnected or excluded runs.                                                                                                                          |
| Timed fixes                 | Use successive fixes in the same segment with coordinates and a positive gap of at most 45 minutes. Break the run above 6 m/s. A run without an eligible pair has unknown metrics.                                                                                                          |
| Elevation                   | Split at missing or non-finite heights. Count climbs and falls using the 3 m noise threshold and include the final qualifying climb. Descent applies the same calculation in reverse. Recorded or timed totals require heights on both ends of each eligible edge.                          |
| Full-stage provider metrics | Use valid Plotaroute values per metric when they match the original GPX digest. Distance must be positive in km or mi. Ascent and descent accept zero or positive values in m or ft. Fall back to geometry when the association or value is invalid. Net reversal swaps ascent and descent. |
| Partial stages              | Clip at the projected stopping point and interpolate height within the edge. At the start of an edge, use only the reached point. Recalculate from clipped geometry.                                                                                                                        |

The itinerary reports total ascent only when every contributing stage has sufficient measurement or
a valid supplied metric. Stage displays can use available pairs. Round aggregate distance to two
decimal places in kilometres and ascent to whole metres after aggregation.
[Metric implementations](../backend/src/knut_vandrar_backend/tracking/routes.py)

## Reusing imported evidence

Keep segment order and untimed points for geometric calculations. Use UTC time and stable source
order for timed observations. Imported results are cached against the ordered source digests and
effective tracking interval. Crossing results also depend on the oriented route. Overnight proposals
depend on the time zone and detection cutoff. Empty results can be reused. Edits unrelated to these
inputs can reuse a valid result, while explicit recalculation reads the evidence again. Preserve
each independent source and its provenance when replacing another.
