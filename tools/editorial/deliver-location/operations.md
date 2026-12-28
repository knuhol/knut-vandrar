# Location delivery operations

Use the [shared curl and DEV gate instructions](../deliver-hike/operations.md#verify-the-target) through the end of “Verify the target”. Use the requested preview’s actual loopback port or the specified environment’s fixed HTTPS origin. Confirm private config permissions and exact origin, then match the unauthenticated identity and authenticated context. Never print the config or bearer. Require `read_locations` and, for mutations, `write_draft_locations` or `write_published_locations` as applicable. Never follow redirects. For DEV add the gate cookie to every call.

Paths below are relative to `/api/editorial/v1`. Read the live `/openapi.json` for exact schemas. Search `GET /locations` by q, kind, published, offset and limit. Read `GET /locations/{id}`. The following paths are relative to this location.

| Resource | Contract |
| --- | --- |
| /text/{field} | GET and PATCH name, description_markdown, season_note or overnight_restrictions_note. Use a values object keyed by cs, en, sv. Omitted locales stay unchanged. Only manual permits target keys. To clear Czech include null for each existing Manual translation and confirm_removal revisions for intentional protected removals. |
| /facts | GET and PATCH with changes containing path, before and value. Send only approved paths. Arrays are atomic. Preserve null hiking months, unknown status, known empty lists, unrated null, N/A −1 and numeric zero. Ratings are half-star units with assessed_at. |
| /tags | GET assignable IDs, groups, terrain and waymarking. Use the complete reviewed tag_ids array in facts, preserving unrelated tags. |
| /photos | GET all pages. A hike_id indicates a linked image. Draft hike photos require Read hikes. With pending_publication true, a selection stays off the public site until the hike is published. Private photos cannot be selected. A location needs no cover to publish. POST original raster bytes for direct uploads. Use the collection ETag for upload, order and selection. |
| /photos/order | PUT the complete sequence, including hidden linked candidates and hidden uploads. Read all pages with one ETag, restarting if it changes. Set `expected` to the observed list of entry `id` values and `ids` to the approved permutation, each ID exactly once. Never substitute `source_id`. Send If-Match and Idempotency-Key. Entries outside your grants keep their slots. No hike write grant is needed. On 412 reread and reconcile. Verify the order across all pages, visibility, cover and featured selections. |
| /photos/selection | Send visibility changes with id, source_id for linked photos and visible. Include was_cover and was_featured when hiding. Cover takes photo_id or null and expected. Featured takes up to three visible ids and expected. Read back all affected selections. |
| /photos/{id} | GET metadata and ETag. For a lazy candidate append ?source_id={source_id} on this read, derivative reads and first text write. GET /photos/{id}/images/{variant} for a processed image. PATCH /photos/{id}/alt or /caption with the item ETag. DELETE direct uploads only, adding ?was_cover=true for an approved cover deletion. Hide inherited photos instead. |
| /logo | GET digest and ETag, even when absent. GET /logo/image for bytes. PUT original logo bytes up to 5 MiB, or DELETE. |

Use private temporary files with umask 077. Example for an approved fact change at the selected location, with `api` and `config` verified above. For DEV add the cookie option. Check HTTP 200 after each call.

```sh
url="$api/locations/$location/facts"
curl -q --config "$config" --no-location --silent --show-error --dump-header "$work/read.headers" \
  --output "$work/read.json" --write-out '%{http_code}\n' "$url"
etag=$(awk 'tolower($1)=="etag:" {sub(/\r$/, "", $2); print $2}' "$work/read.headers")
key="$(date -u +%s).$(uuidgen | tr -d '-' | tr '[:upper:]' '[:lower:]')"
```

Prepare the approved body, for example `{"changes":[{"path":["hiking_months"],"before":null,"value":[6,7]}]}`. Record the operation before sending. For media use application/octet-stream and original bytes.

```sh
curl -q --config "$config" --no-location --silent --show-error --request PATCH \
  --header "If-Match: $etag" --header "Idempotency-Key: $key" --header 'Content-Type: application/json' \
  --data-binary "@$work/change.json" --output "$work/result.json" --write-out '%{http_code}\n' "$url"
```

Reread and verify the saved data. On 412 reread and reconcile. On 403 check the grants, publication state and translation mode. On 409 inspect the conflict. After a disconnect, timeout or server error check GET /receipts/{key} with the same credential. A missing receipt may still be in flight. Matching data alone cannot identify the writer. Retry only identical bytes, URL, ETag and key within 24 hours, with bounded backoff. Stop dependent actions if uncertain. Receipts expire after 90 days. If access expired, give the owner the operation key to reconcile against the Access log.
