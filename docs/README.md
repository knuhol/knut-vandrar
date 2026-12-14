# Working on Knut vandrar

A reader follows a published hike. An editor assembles that hike from a plan, recordings, photographs and a story. A route can change while the author is walking. Keep the plan and the recorded evidence separate so the author can explain both later.

| Task | Guide |
| --- | --- |
| Follow a hike from plan to publication | [Architecture and domain rules](architecture.md) |
| Understand the storage, styling and release choices | [Architecture decisions](decisions.md) |
| Investigate a stalled live hike | [Tracking and recovery](tracking-recovery.md) |
| Implement or review code | [Readability](engineering-checks.md#readability), [frontend](../frontend/README.md) and [review procedure](code-review.md) |
| Change a rule or dependency | [Engineering standards](engineering-checks.md) |
| Work on the editor | [Admin UI](admin-ui.md) and [automation and section saves](admin-ui.md#automation-in-the-hike-editor) |
| Investigate public pages | [Search and sharing](search-and-sharing.md), [maps](dynamic-maps.md) and [analytics](analytics.md) |
| Check a package or its permitted use | [Extensions](../tools/downloader-extensions.md) and [licensing](licensing.md) |
| Select a local test or debug a failed CI job | [Quality checks](quality.md) |

## Run a first check

Start with the [local setup guide](local-development.md). Use a fresh checkout with its own local storage. Read `make help` to see which commands install tools, start services or run tests.

- `make setup` checks prerequisites and prepares local configuration and storage. Confirm the checkout and store identities before starting services. If a binding is missing or unexpected, stop and follow [local configuration](configuration.md#local-development). Preserve any existing files.
- `make up` starts the local services. Use `make status` to find the frontend and API host ports. Open the API’s `/health` endpoint on that port. If a service fails, `make logs SERVICE=backend` shows recent backend events. See [configuration ownership](configuration.md#configuration-ownership) for browser and service addresses.
- `make host-tools` installs the locked tools for host checks. `make check` runs the everyday checks with synthetic settings. Native database coverage runs separately on a disposable target with `make test-postgres`. See [test identities and databases](../backend/README.md#test-databases-and-request-identities).

## Find a business rule

| Question | Start here | Check the result |
| --- | --- | --- |
| Why does a hike appear in a category? | Compare `experience_category` with the SQL filter `category_condition` in [collection.py](../backend/src/knut_vandrar_backend/hikes/collection.py). | [Collection tests](../backend/tests/test_hike_collection.py) cover category boundaries and agreement between filtered pages and the compact collection. |
| Why did the editor keep my draft? | Trace [editor state](../frontend/src/admin/persistence.ts) through the [save flow](../backend/README.md#following-an-editor-save) to the [transaction](../backend/src/knut_vandrar_backend/hikes/editing.py). | [Save tests](../frontend/tests/specs/admin/hikeSave.spec.ts) and [native transaction tests](../backend/tests/test_kv55_postgres.py) cover acknowledgements, stale edits and rollback. |
| Where did this stage come from? | Compare [planned templates and recordings](track-imports.md) with the [archive reader](../backend/src/knut_vandrar_backend/tracks/import_zip.py). | [Stage tests](../backend/tests/test_stage_management.py) check order and original bytes. [Import tests](../backend/tests/test_hike_imports.py) exercise the HTTP endpoints. |
| Why does a climb differ from the recording? | Check [source selection](architecture.md#understand-a-calculated-value), then [distance and elevation](track-imports.md#distance-and-elevation). | [Metric tests](../backend/tests/test_v58_metrics.py) cover noise, reversal and partial stages. |
| Why is a position missing? | Begin at [polling](../backend/src/knut_vandrar_backend/tracking/worker.py) and follow a received point through [ingestion](../backend/src/knut_vandrar_backend/tracking/ingest.py). | Use [tracking tests](../backend/tests/test_garmin_tracking.py) and [connection tests](../backend/tests/test_mapshare_operations.py) with fake inputs. |
| Which translation can a reader see? | Trace [editor revisions](../backend/src/knut_vandrar_backend/translations/editing.py) and [public selection](../backend/src/knut_vandrar_backend/translations/public.py). | [Field tests](../backend/tests/test_field_translations.py) separate visibility, freshness and editorial choices. |
| Which bytes should a restore recover? | Read [database recoverability](database-backups.md) and [matched media](media-transfers.md) before following [media storage](../backend/src/knut_vandrar_backend/media/storage.py). | [Recovery tests](../backend/tests/test_media_transaction_recovery.py) exercise interrupted work on disposable files. |

For a first small change, follow a 100 km hike through the category rule and its SQL consumer. Distance must exceed 100 km or duration must exceed five days for long distance. Exactly 100 km over exactly five days leaves the decision to the remaining evidence. A confirmed overnight and an unknown overnight produce different results. Add the corresponding test before changing a rule.

For an editor change, reproduce a stale save in two disposable sessions. A 412 signals a stale editing context. A 422 identifies invalid input. Keep the unsaved draft in both cases. Check that the next successful save acknowledges only the relevant fields and preserves unrelated edits. See [section saves](admin-ui.md#section-saves-and-concurrent-edits).

## Verify and review

- For an API change, edit the FastAPI contract, run `make generate-api`, inspect the generated client schema diff and run `make check-api`. See the [API guide](../backend/README.md#hiking-content-api).
- For a screen change, check the [admin conventions](admin-ui.md) or the [frontend guide](../frontend/README.md) for the surface you changed. Compare the production render with the reviewed base using `make check-visual BASE="$REVIEWED_BASE_SHA"`, using an immutable target commit. Read the [browser guide](browser-visual-baseline.md) before interpreting differences.
- For an extension change, [build both downloaders](../tools/downloader-extensions.md) twice in fresh output directories. Compare each pair of ZIPs. Check both the export and the corresponding import with synthetic records.
- Before requesting review, read the [architecture checks](engineering-checks.md) and [review rules](code-review.md). Record the base and head, what changed for the user, the tests and their limits, and any decision the owner needs to make.
