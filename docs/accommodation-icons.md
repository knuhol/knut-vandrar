# Accommodation icons

The API uses six accommodation types for hike summaries, trail overnight options and recorded or inferred stays. The admin editors, public facts and overnight markers share the same artwork.

| API type                   | Artwork             | Data coverage                                                                                                           |
| -------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `tent`                     | Tabler Tent         | Wild camping, designated tent sites and generic campsite matches.                                                       |
| `shelter`                  | Windshelter         | Open shelters. The taxonomy migration assigns this type to all former `free_shelter_or_hut` records.                    |
| `wilderness_hut`           | Wilderness Hut      | Wilderness huts, including new matches explicitly identified as wilderness huts.                                        |
| `rental_wilderness_hut`    | Paid Wilderness Hut | Rental huts. The taxonomy migration renames the former `paid_shelter_or_hut` type. The key indicates controlled access. |
| `mountain_hut`             | Mountain Hut        | Mountain huts and alpine-hut matches. The pictogram shows bunks.                                                        |
| `other_paid_accommodation` | Tabler Bed          | Includes hotel and hostel matches.                                                                                      |
| Unknown value              | Tabler Help         | A localized label accompanies the fallback in the facts and map popovers.                                               |

The trail map's nearby facilities layer uses the basemap's original POI sprites. Mountain Station and Emergency Shelter remain available for data that identifies those structures explicitly. The comparison includes Tabler Caravan and Building Skyscraper as review candidates for serviced campsites and hotels.

![Accommodation icons at 16, 20 and 24 pixels, and in confirmed and provisional 32-pixel markers](accommodation-icons.png)

## Artwork and extension conventions

The six local icons are based on the original project geometry approved in [KV-24](https://linear.app/knutvandrar/issue/KV-24/extend-tabler-with-custom-hiking-accommodation-icons). They are covered by the [application's AGPL-3.0-only license](../LICENSE). Tabler artwork comes from the installed package and retains the [upstream MIT license](https://github.com/tabler/tabler-icons/blob/main/LICENSE).

Prefer a suitable Tabler outline icon. Keep custom shapes in [OutdoorIcons.tsx](../frontend/src/icons/OutdoorIcons.tsx) and category mappings in the [accommodation registry](../frontend/src/icons/accommodation.ts). Local icons use a 24 × 24 viewBox, a default two-unit stroke, rounded caps and joins, no fill and `currentColor`. The factory accepts Tabler's sizing, stroke, title and ref props. The five building variants share one outline. The wilderness hut uses the outline alone. The other variants add an interior pictogram.

The React components and [map renderer](../frontend/src/maps/drawOutlineIcon.ts) consume the same geometry. Reused Tabler icons get their paths from the per-icon ESM modules in the pinned package. The renderer handles paths and circles. Check those exports when updating Tabler. Preserve decorative SVG treatment where accompanying text already supplies the name, and review new silhouettes at tag and marker sizes on both paper and forest backgrounds.
