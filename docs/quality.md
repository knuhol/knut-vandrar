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

`make analyze-changes BASE="$REVIEWED_BASE_SHA"` includes the committed
comparison and local coverage and duplication evidence. CI retains
`structure-<head SHA>`. Supply a real base and head. Missing revisions or a
failed parser invalidate the analysis. Keep the report with the PR.

Review functions above 50 lines, 30 statements, complexity 10, depth 3 or
five parameters and files above 300 lines. Python uses physical spans, AST
suite depth and Ruff counts. ESLint uses classic complexity and omits blank
and comment-only lines. Effects and nested functions are measured too.
Changed files are matched by qualified name, then unique normalized syntax.
New, ambiguous and increasing exceedances require decisions. Unchanged
and improving ones remain visible. Review changes to protected policy
inputs even when all numeric measures improve.

Record a JSON object in PR evidence with `base`, `head`, `reviewer` and
`decisions`. Each decision groups related `ids` with a `decision` of `keep`
or `measurement error`, a `reason` and supporting `evidence`. A revision
request stays unresolved until the correction has been reviewed. Save
the independent record outside the checkout and run
`make review-preflight BASE="$BASE" CANDIDATE="$HEAD" DECISIONS="$FILE"`.
The preflight remeasures both commits and rejects missing, stale or
unresolved decisions. It cannot authenticate the reviewer. Check the record
against the independent review and the live PR target and head.

The [policy manifest](../tools/reviewed-policy.sha256) binds a reviewed
file to its SHA-256 digest. For an authorized policy change, inspect the
diff, extend the controls and replace only the affected rows using
`shasum -a 256` on those paths. Review manifest edits together with the
underlying changes. An actor who can replace CI and approve their own
changes must be constrained by repository permissions outside this checkout.
