# Verification and review

Install the runtimes from `.nvmrc` and `.python-version`, then run `make host-tools`. Run `make help` for individual commands or `make check` for formatting, lint, types, host tests, OpenAPI and private-data checks. The host checks use synthetic settings.

For agent work, exercise the changed application journey in a headless browser against the ticket's
[managed preview](local-previews.md#agent-workflow) and share its URL for owner acceptance. Use the
disposable checks below when a test needs specific fixtures, recovery stores, or a production build.

| Change | Check the affected behavior |
| --- | --- |
| API or visibility | Use `reader_client` and `editor_client` against the same fixture. Compare nested records, counts, ordering and status. Check the generated OpenAPI contract. |
| Persistence or migration | Exercise the native checks on a disposable migrated PostgreSQL instance with `make test-postgres`. Test interrupted work and recovery where applicable. |
| Frontend rendering | Use the [production comparison](browser-visual-baseline.md) with committed revisions. Verify responsive breakpoints, long localized text and keyboard focus on affected screens. |
| Docker or recovery | Exercise the matching operation on disposable stores. CI checks the local stack, hot reload, configuration isolation and database/media recovery. |
| Extension archive | Build twice and compare the ZIPs. Exercise export and import with a synthetic route. [Extension guide](../tools/downloader-extensions.md) |

Use `make check BASE=<target-sha>` to include committed changes in the secret and backup checks. Run `make test-frontend`, `make test-backend` or `make test-tools` for one suite. Use `make test-postgres PYTEST_ARGS='-k import_edit_publish'` for a specific PostgreSQL case. `make check-all` uses the full backend run on disposable PostgreSQL and adds the browser comparison, image builds and extension packaging. Run local Docker checks only with permission. Use `make coverage` for local diagnosis and `make analyze-changes BASE=<target-sha>` when complexity or size needs closer review.

## Critical journeys

- Import GPX and MapShare evidence, derive independent distance, elevation and stage results, and preserve manual corrections after updates or rejected replacements.
- Recover a Garmin poll after a failed read, retain unique fixes across retries, and finish a hike with the final bounded read.
- Edit and publish a hike in English, Swedish and Czech. Verify anonymous lists, filters, aliases, visibility and withdrawal as well as the editor's saved state.
- Upload and reorder gallery photos, check derivatives and private originals, and reopen the saved gallery as a reader.
- Reuse the local stack's persistent stores and restore a matching database and media snapshot. Exercise an interrupted cutover on disposable PostgreSQL.

Use Jest for editor and map interactions that need precise failure or input control. Use the production browser for navigation, localization, actual proxy writes and responsive behavior. Exercise extension review and downloads with synthetic provider responses, alongside the backend archive import checks and repeatable packaging.

Review the diff and trace a normal path and the affected failure through their callers. In the PR, record what changed, the meaningful checks and any gaps. Have another reviewer inspect changes that can affect access, persistence or deployment. The owner resolves product or design changes and merges application PRs. [Repository authority](../AGENTS.md#authority)
