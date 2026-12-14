# Choosing and debugging checks

Run `make help` from the repository root for prerequisites and side effects. With the pinned Node and Python runtimes, `make host-tools` installs the locked workspace and backend development tools and generates Next.js types for the editor. Everyday checks use [synthetic settings](configuration.md) and run without Docker.

Open the repository root in PyCharm. Use `backend/.venv` as the Python interpreter and the workspace TypeScript package. Next.js generates `frontend/next-env.d.ts` and route declarations under `frontend/.next`. After adding or moving routes, refresh them without reinstalling dependencies with `python3 scripts/config.py run test frontend-build -- npm --workspace frontend run typegen`. The lint and type checks generate types in disposable copies, so they leave the editor's files alone.

## Match a local check to CI

Use the reviewed target commit for `BASE` and the proposed head for `CANDIDATE`. For example, `make check BASE="$REVIEWED_BASE_SHA"` includes committed changes in the secret and backup checks. Visual comparisons read commits, so uncommitted edits will be invisible. Their defaults are `origin/dev` and `HEAD`.

| [Make target](../Makefile) | What it checks | [Hosted job](../.github/workflows/ci.yml) |
| --- | --- | --- |
| `make check` | Formatting, lint, types, `make test` (Jest, fast pytest and repository Node/Python suites), OpenAPI reproduction, backup paths and Gitleaks | **Frontend** and **Backend** divide these checks. Backend runs pytest with native coverage required. |
| `make test-postgres` | Full pytest suite, including native tests in a disposable local Docker cluster with the pinned PostgreSQL image and matching clients | **Backend** fails if required native coverage is unavailable. |
| `make check-visual BASE="$REVIEWED_BASE_SHA" CANDIDATE="$CANDIDATE_SHA"` | Production renders on the same Chromium installation, with each revision serving its own application and synthetic data | **Production visual comparison** retains the paired images and report. |
| `make check-all` | All rows above, production browser checks, image builds and two builds of each extension ZIP for byte comparison | **Frontend** also checks bundles for private test values. **Docker build and health** adds clean Compose startup, service health, reload, storage isolation, persistence and matched restore. |

The [Python source checks](engineering-checks.md#python-conditional-expressions)
apply to the whole Git inventory in both local checks and CI. `BASE` only
affects checks that compare revisions. The reviewed policy includes the
checker, lint configuration, Make and CI wiring. Exercise changed rules
with passing and failing examples in `tools/tests/test_readability.py` and
`tools/tests/test_structure.py`. Use the backend `pyproject.toml` for pytest
and mypy. In strict type-checking roots, put annotations directly in the
implementation. A same-named stub or directory containing Python files can
hide the module from mypy, even without `__init__.py`. Keep source and
policy files and their parent directories free of symbolic links so that
checks and formatting stay inside the checkout.

## Exercise the boundary that can fail

For a visibility change, request the same records with [`reader_client` and `editor_client`](../backend/tests/conftest.py). The anonymous reader sends no credentials. The editor sends a synthetic bearer token through production authentication. Both share one SQLite database per test, with foreign keys enabled on each connection. Check totals, ordering and nested records as well as status codes. A private location can leak through a child or count even when the main row is hidden.

SQLite builds tables from models. Use the [migrated PostgreSQL fixture](../backend/README.md#test-databases-and-request-identities) for Alembic changes, native constraints, recovery and competing transactions. For example, [competing edits](../backend/tests/test_kv55_postgres.py) exercise rollback and receipt replay. Request fixtures leave scheduling off. Exercise workers directly with a synthetic session and controlled provider.

## Diagnose the first failure

- **API drift.** Compare [runtime access and OpenAPI declarations](../backend/tests/test_api_security.py) first. For an intended FastAPI contract change, run `make generate-api`, review the generated feTS diff and rerun `make check-api`.
- **Repository checks.** Follow the reported import or lockfile edge in the [engineering checks](engineering-checks.md). For a secret or backup finding, keep the evidence private and investigate the identified path and revision. `make check-secrets-history` scans all reachable history separately before public sharing.
- **Slow listings.** [Statement ceilings](../backend/README.md#listing-baselines) block at more than 24 for hikes, 18 for locations or 12 for the compact collection. Growth from 1 to 50 rows is limited to two extra statements. Run the [listing tests](../backend/tests/test_listing_baselines.py) with pytest’s `-s` to isolate the identity, locale and page size. Inspect repeated relationship loads for count growth and compare visibility, ordering and serialized fields for digest changes.
- **Rendering.** Open `report.json` and the affected region in `visual-<head SHA>`. Geometry, focus and stylesheet isolation can fail independently of pixel counts. More than 0.2% changed pixels in any measured region fails. Follow the [comparison guide](browser-visual-baseline.md) for prerequisites, thresholds and the full multilingual matrix. CI uses English at 390 and 1440 px. Changes to the harness, reference policy or budgets require independent review. The owner judges perceptual changes from the paired images. Report emulated input, browser semantics and computed contrast as automated results. Keep physical-device use, human screen-reader interaction and manual marker contrast over terrain separate. These deferred exercises do not block Beta completion or release.

## Review performance and maintainability

Run the full workloads before integration. Keep the fixture version, runner, cache state and output hashes with both revisions. The following signals trigger human review without automatically failing CI.

- **Latency.** Run the listing tests with `-s --profile-listings` on disposable migrated PostgreSQL. Compare p95 after five warmups and 30 reads under identical conditions. Investigate an increase exceeding both 20% and 20 ms in two controlled runs.
- **Browser timing.** Inspect `timingReview` in the full comparison. Repeat on a fixed runner with matching cache and device profiles if median LCP rises by more than 15% and exceeds the baseline by over 200 ms, or any CLS exceeds 0.10.
- **Maintainability.** `make coverage` records fast backend and frontend results by clean commit. Use `make analyze` or `make analyze-changes BASE="$MERGE_BASE_SHA"` to inspect coverage, complexity and duplication alongside the changed behavior.

The author records the revisions, evidence and any gaps. The independent reviewer checks the affected failure paths. Correct confirmed regressions or obtain an owner decision. Follow [review and merge authority](code-review.md#evidence-for-merging) when changes affect access, persistence, workflows or other high-consequence boundaries.

## Structural review

`make analyze-changes BASE="$REVIEWED_BASE_SHA"` reports changes in code size,
complexity and application policy alongside local coverage and duplication.
Use it when the review benefits from a comparison of the two revisions. Record
consequential findings on the PR.

The [application policy manifest](../tools/reviewed-policy.sha256) binds reviewed
application tool configuration and checks to their SHA-256 digests. For an
authorized application policy change, review the underlying diff and refresh
only the affected rows using `shasum -a 256`. GitHub PR review and branch rules
control changes to release workflow definitions.
