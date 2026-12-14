# Accommodation types and icons

Public facts, map markers, and admin editors share the same accommodation categories and icon
registry.

| API value                  | Icon                | Use                                                                |
| -------------------------- | ------------------- | ------------------------------------------------------------------ |
| `tent`                     | Tabler Tent         | Wild camping, designated tent sites, and generic campsite matches. |
| `shelter`                  | Windshelter         | Open shelters.                                                     |
| `wilderness_hut`           | Wilderness Hut      | Wilderness huts.                                                   |
| `rental_wilderness_hut`    | Paid Wilderness Hut | Rental huts or controlled-access wilderness accommodation.         |
| `mountain_hut`             | Mountain Hut        | Mountain and alpine huts.                                          |
| `other_paid_accommodation` | Tabler Bed          | Other paid accommodation, including hotels and hostels.            |
| Unknown value              | Tabler Help         | Localized fallback label.                                          |

Basemap facilities retain their original POI sprites. The custom Mountain Station and Emergency
Shelter icons serve explicitly identified structures.

![Accommodation icons at 16, 20 and 24 pixels, and in confirmed and provisional 32-pixel markers](accommodation-icons.png)

## Artwork and extension conventions

Prefer an existing Tabler outline icon. Keep custom geometry in
[OutdoorIcons.tsx](../frontend/src/icons/OutdoorIcons.tsx) and category mappings in the
[accommodation registry](../frontend/src/icons/accommodation.ts). Custom icons use a 24 × 24
viewBox, rounded caps and joins, a two-unit default stroke, and `currentColor` with no fill. React
and the [map renderer](../frontend/src/maps/drawOutlineIcon.ts) share the same supported path and
circle geometry. Verify shapes at actual display sizes, and keep an icon decorative when adjacent
text supplies its name.

Project-authored artwork is covered by the [application license](../LICENSE). Tabler icons retain
their [upstream MIT license](https://github.com/tabler/tabler-icons/blob/main/LICENSE).
