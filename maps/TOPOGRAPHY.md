# Terrain configuration

MapLibre uses worldwide Mapterhorn Terrarium tiles as the elevation source for contour lines and
hillshade. Both layers use the same source and can be enabled independently. Tiles load on demand,
contour labels vary with zoom, and the elevation source is capped at zoom 12.

Edit terrain settings in [topography.json](../frontend/src/maps/topography.json). Keep the
[terrain data credits](https://mapterhorn.com/attribution/) alongside OpenFreeMap’s OpenMapTiles and
OpenStreetMap credits. [Map rendering](../docs/dynamic-maps.md)
