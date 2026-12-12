# Hike locator geography

The locally hosted locator uses Natural Earth 5.1.1 [1:50m Admin 0 country
polygons](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-admin-0-countries-2/)
and [1:10m Admin 1 state and province
polygons](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/).
Natural Earth releases these datasets into the [public
domain](https://www.naturalearthdata.com/about/terms-of-use/) and explicitly
waives attribution. The boundaries are generalised and reflect Natural Earth's
de facto conventions.

The preparation script reads the two original shapefile archives, checks their
versions, and retains ISO country identifiers, localized administrative names,
designations and polygon rings. It simplifies vertices with a maximum planar
error of 0.075° for countries and 0.065° for
regions, and rounds coordinates to 0.01°. It writes deterministic compact JSON
under `frontend/src/maps/locator`. The app uses that data on the server to render
the visible locator artwork inline. Regions are derived from known hike
coordinates. The locator draws participating country silhouettes and highlights
their full extent for long itineraries. Locator covers require no tiles, keys
or geometry in the database.

The interactive overview uses the site's existing basemap and retains its
OpenMapTiles and OpenStreetMap attribution.

## Route-country flags

Flag codes come from the selected planned GPX for a plan and original recorded
GPX or eligible actual tracking observations after departure. Recorded
positions use the hike's actual and tracking windows when timestamps are
available. An ongoing hike can also include eligible tracking observations
beyond its recording. The classifier tests observed positions and keeps
distinct countries in evidence order. It does not interpolate over gaps or use
the associated hiking area's country list.

The backend uses a separate, gzip-compressed Natural Earth 5.1.1 1:10m Admin 0
dataset for this test. The preparation script accepts the original 1:10m ZIP
with an output filename when no region archive is supplied. It simplifies
rings at 0.002° and rounds to 0.001°. The classifier omits ambiguous positions
within approximately 650 m of a boundary. This leaves short or sparsely
sampled border excursions unconfirmed. [Natural Earth 1:10m countries](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/)
[Public-domain terms](https://www.naturalearthdata.com/about/terms-of-use/)

The refresh worker derives bounded batches from existing evidence and stores
only ordered country codes and freshness metadata. Collection requests read
the projection, and a pending refresh leaves country flags empty if the
hike's recorded revision or lifecycle has changed. Locator covers use the
same verified country list. Route files and observations remain in their
existing sources.

The initial Beta schema retains the route-country records, inputs and computation status.
The refresh worker populates the projection after startup from the stored route
evidence. The country boundary datasets ship with the application.
