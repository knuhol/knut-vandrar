# Delivery operations

Send one JSON descriptor per invocation. Use the profile configured for the intended environment. A context call accepts `{"operation":"context"}`. Search with `{"operation":"find-hikes","query":"Bergslagsleden","pageOffset":0}`. Advance the offset by the number returned until the page is empty. Keep the UUIDs from discovery.

| Operations | Additional descriptor fields |
| --- | --- |
| `read-hike`, `read-metadata`, `list-photos`, `list-achievements` | `hike`. Collections accept `pageOffset`. |
| `read-text`, `write-text` | `hike`, `field` (title, tagline, summary_markdown or description_markdown). |
| `read-photo-text`, `write-photo-text` | `hike`, `item` (photo UUID), `field` (caption or alt). |
| `add-photo`, `replace-photo`, `read-photo`, `delete-photo` | `hike`, existing photo `item` when applicable. Uploads use an original raster file as `input`. Deletion can require `removeCover` and `removeFeatured`. |
| `read-order`, `write-order`, `read-featured`, `write-featured`, `read-cover`, `write-cover` | `hike`. Supply a complete `ids` array for ordering/featured selection or one `photo_id` for the cover. |
| `add-achievement`, `edit-achievement`, `read-achievement`, `delete-achievement` | `hike`, existing achievement `item` when applicable. |
| `read-image`, `read-track` | `hike` and a new private `output` file. For an image supply photo `item` and processed variant in `field`. For tracks use the listed kind as `field` and corresponding numeric `part`. |
| `receipt` | The exact original operation `key`. Lookup is scoped to the issuing credential for 90 days. |

Every mutation requires `etag` and `key`. For creates use the collection read. JSON mutations take a private `input` file. For a text field send e.g. `{"values":{"cs":"…","en":"…","sv":"…"}}`. Omit an edition to preserve it. Set it to null to clear it. Supply observed protected target revisions in `confirm_removal` only for intentional removals. For translated articles supply known origin in `article_source` keyed by target locale. An achievement accepts icon, sort_order, and localized title/description with the same values structure. Check the target deployment's `/api/editorial/v1/openapi.json` for the complete request contract.

The helper returns HTTP status, ETag and correlation identifier with the result. A transport failure can leave an operation uncertain. Use the receipt and delivery report rules in the skill.

Use this report for both a completed delivery and an interrupted one. Include all planned rows, even when the first write fails.

| Environment and hike (name, UUID) | Source and version | Intended change and item (ID, language) | Outcome | Request ID or operation key | Reason and remaining action |
| --- | --- | --- | --- | --- | --- |
| LOCAL preview · Example hike · selected UUID | Approved CS text · named draft | Replace CS tagline | Uncertain pending verification | Saved operation key | Look up the exact receipt before retrying |
