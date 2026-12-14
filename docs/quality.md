# Verification and review

Install the runtimes from `.nvmrc` and `.python-version`, then run `make host-tools`. Run `make help` for individual commands or `make check` for formatting, lint, types, host tests, OpenAPI and private-data checks. The host checks use synthetic settings.

| Change | Check the affected behavior |
| --- | --- |
| API or visibility | Use `reader_client` and `editor_client` against the same fixture. Compare nested records, counts, ordering and status. Check the generated OpenAPI contract. |
| Persistence or migration | Exercise the native checks on a disposable migrated PostgreSQL instance with `make test-postgres`. Test interrupted work and recovery where applicable. |
| Frontend rendering | Use the [production comparison](browser-visual-baseline.md) with committed revisions. Verify responsive breakpoints, long localized text and keyboard focus on affected screens. |
| Docker or recovery | Exercise the matching operation on disposable stores. CI checks the local stack, hot reload, configuration isolation and database/media recovery. |
| Extension archive | Build twice and compare the ZIPs. Exercise export and import with a synthetic route. [Extension guide](../tools/downloader-extensions.md) |

Use `make check BASE=<target-sha>` to include committed changes in the secret and backup checks. `make check-all` adds native, production browser, visual, image and extension checks. Run local Docker checks only with permission. Use `make coverage` for local diagnosis and `make analyze-changes BASE=<target-sha>` when complexity or size needs closer review.

Review the diff and trace a normal path and the affected failure through their callers. In the PR, record what changed, the meaningful checks and any gaps. Have another reviewer inspect changes that can affect access, persistence or deployment. The owner resolves product or design changes and merges application PRs. [Repository authority](../AGENTS.md#authority)
