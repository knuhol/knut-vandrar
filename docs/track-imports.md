# Track imports

**Track collections** in admin manages Plotaroute collection imports. The
[browser extension](../tools/plotaroute-extension/README.md) produces the JSON
manifest and GPX tracks that the admin importer reads from a ZIP. The manifest
defines stage order, including for backward itineraries.

Review progress is saved in PostgreSQL. Imported stages can be reviewed
individually or accepted in bulk. Uploading a corrected ZIP to the same review
preserves stage overrides, and changed files require review again. Collections
are saved after missing or invalid files are resolved and all stages are accepted.
Review tracks are stored privately and excluded from media exports. Finishing or
discarding a review removes its staged GPX files.

Collections have unique internal names. They can be shared by multiple hikes and
can be assigned to a trail. Saved collection names and stage display names can
be edited in admin. Geometry, stage order, stage identifiers, and endpoints are
set during review.

The hike importer accepts one GPX or a ZIP of numbered GPX files per source
type for stageless hikes. Numbered filenames determine their order. Recorded
GPX and MapShare KML are also accepted as supplementary inputs. Once a hike has
started, its planned route is locked.

Each imported hike starts as a draft with an existing location or a new hiking
area. An area attached only to draft hikes is visible in admin. Publishing an
attached hike makes the area public. The importer suggests a time zone when the
route coordinates resolve to one zone. Routes spanning multiple zones require
an editorial choice.

Publishing requires a route, a title and slug in English, Swedish and Czech,
and the dates applicable to the hike status. The backend generates slugs from
saved titles. Summaries, taglines, and long descriptions are optional.

[Media transfers](media-transfers.md) carry saved collections, GPX files and hike
selections between environments.
