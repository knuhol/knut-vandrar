# Hike locator geography

Knut vandrar bundles separate geographic data for the homepage locator artwork and the backend
route-country classification. [Interactive maps](dynamic-maps.md) use the configured basemap and its
attribution independently.

## Locator artwork

The server renders locator covers from compact JSON in `frontend/src/maps/locator`. The data comes
from Natural Earth 5.1.1
[1:50m country polygons](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-admin-0-countries-2/)
and
[1:10m regional polygons](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/).
The artwork uses generalized boundaries and Natural Earth’s de facto conventions.
[Dataset terms](https://www.naturalearthdata.com/about/terms-of-use/)

Use [the preparation script](../scripts/prepare-locator-geography.py) with the original shapefile
archives to regenerate the data. It validates their version and emits deterministic JSON containing
identifiers, localized names, and polygon rings. The locator derives regions from known coordinates
and highlights verified participating countries for long routes.

## Route-country flags

The classifier uses the selected planned GPX for planned hikes. After departure it uses the original
recorded GPX or eligible tracking observations, falling back to the selected route template when no
actual positions are available. It applies the actual and tracking windows when timestamps are
available. An ongoing hike can also include eligible tracking observations beyond its recording. The
classifier checks positions in route order, omits ambiguous boundary positions, and
leaves unsampled crossings unconfirmed.

The backend ships a separate gzip-compressed Natural Earth 5.1.1
[1:10m country dataset](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/).
To regenerate it, pass the original 1:10m archive and an output path to the preparation script
without a region archive. The worker stores ordered country codes and freshness metadata. The
collection uses a current, nonempty route projection first, then classifies the saved start and
end positions using the same country boundaries. If neither source resolves a country, a linked
trail or hiking area supplies its country when it has exactly one. Public reads only use this
association for published trails and areas. Locator covers and footer flags use the same resolved
country codes.
