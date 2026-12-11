# knut-vandrar

Knut vandrar publishes personal long-distance hiking stories in Sweden by Knut Holm. The stack is Next.js 16, React 19, TypeScript, Tailwind CSS 4, FastAPI, SQLAlchemy 2, Alembic, and PostgreSQL 18.

The application software is licensed under [GNU AGPL-3.0-only](LICENSE). Personal hiking stories, photographs, GPS and tracking data, logos, branding, and other personal or third-party content are excluded and remain subject to their existing rights and terms. See the [licensing notes](docs/licensing.md) for the transition from MIT and third-party notices.

See the [search and sharing guide](docs/search-and-sharing.md) for production metadata, crawler policies, sitemap discovery, sharing screenshots, and Google/Bing ownership setup.

## Start the application

Use a local Docker Engine with the Compose plugin, Make, and the Node and Python versions in `.nvmrc` and `.python-version`. From the repository root run:

```sh
make setup
make up
make status
```

Setup verifies the runtime pins, installs the checksummed dotenvx tool and prepares missing local configuration and storage. A fresh checkout needs no deployment key, provider account or existing database. Existing values in the ignored root `.env` are preserved. The generated Compose override binds PostgreSQL, gallery media, tracks, admin sessions and preview state to this checkout. Startup verifies these stores before PostgreSQL, migrations and the application can write. Historical storage adoption requires owner authorization and a verified matched recovery set. See `python3 scripts/local_storage.py setup --help` for the supported options.

Visit the frontend on the port published by `make status` (normally <http://localhost:3000>). The backend serves `/health` and `/docs` on its published port (normally <http://localhost:8000/docs>). `FRONTEND_PORT`, `BACKEND_PORT` and `POSTGRES_PORT` select local host ports. The browser uses `NEXT_PUBLIC_API_URL` and services use Docker-internal addresses. Local host database clients use the complete `DATABASE_URL`, including its own port.

Run `make help` for commands and effects. `make build` builds images. `make up` starts the stack and builds missing images. `make rebuild` rebuilds and recreates the containers. `make restart` restarts existing services and `make down` preserves persistent data. Raw `docker compose up --build` also uses the checkout binding after setup. The root npm aliases `dev`, `build`, `start` and `stop` delegate to Make. `npm run dev` keeps the stack in the foreground.

The optional local translation worker uses the `translations` profile and requires a configured provider key. Start it explicitly with `./scripts/compose.sh --profile translations up -d translation-worker` and stop it with `./scripts/compose.sh stop translation-worker`. Paid submission requires a specific model, authorized count and separate confirmation. Run `make translations-retranslate` for usage.

## VPS deployment

See [the VPS deployment guide](docs/vps-deployment.md) for production and development deployment, Traefik routing, private PostgreSQL access, GitHub setup, and VPS preparation.

## Database backups and restores

Run `make operations-help` to discover backup and media tools. Each operation has its own help. For example, `./scripts/db-restore.sh --help` lists verification and reconciliation options without opening an endpoint. Historical stage and overnight reconstruction tools describe their inputs with `PYTHONPATH=backend/src python3 -m knut_vandrar_backend.stages.cli --help` and the corresponding `overnights.cli` module.

Use [`scripts/db-dump.sh`](scripts/db-dump.sh) and [`scripts/db-restore.sh`](scripts/db-restore.sh) to back up and restore PostgreSQL from a ZIP that includes the matched media inventory. See the [backup and restore guide](docs/database-backups.md).

Use [`scripts/media-sync.sh`](scripts/media-sync.sh) for incremental media transfer, [`scripts/media-export.sh`](scripts/media-export.sh) and [`scripts/media-import.sh`](scripts/media-import.sh) for portable ZIPs, and [`scripts/media-cleanup.sh`](scripts/media-cleanup.sh) to verify integrity and reclaim unused media. See the [media transfer guide](docs/media-transfers.md). Hike maps use the selected GPX collection. See the [dynamic map guide](docs/dynamic-maps.md).

## Development

The frontend source and backend source are mounted into their development containers. Next.js and Uvicorn reload when files change. On frontend startup, the container compares the package manifests with a hash saved in its `node_modules` volume and runs `npm ci` if dependencies have changed; this keeps persistent volumes in sync after rebuilds. Database migrations run automatically each time the backend container starts. `CORS_ORIGINS` controls allowed browser origins. The frontend validates and uses `NEXT_PUBLIC_API_URL` for its API health request; it is browser-visible and must not contain credentials or other secrets.

Managed content uses English source text and independent Swedish and Czech translations for each field. Edit targets in the owning record and use **Translations** to review work or explicitly submit eligible translations for a configured model. **Translation configurations** manages shared model settings, language instructions, glossaries and field assignments. Pages and application strings continue to use their separate localization workflows.

## Homepage photo collage

Regenerate the hero collage from the public hike galleries using the backend Python
environment from the repository root.

```sh
backend/.venv/bin/python backend/scripts/generate_hero_collage.py --api-url https://knut.vandrar.se
```

The script rediscovers the full gallery pool on every run. It downloads only the
selected photos and writes `frontend/public/brand/hero-collage.webp`, which the
frontend serves as a static asset. The hero falls back to the cream design token
if the image is unavailable.

| Option             | Default         | Effect                                                                                |
| ------------------ | --------------- | ------------------------------------------------------------------------------------- |
| `--photo-count`    | 12              | Number of distinct gallery images, up to the available count                          |
| `--rotation`       | 14              | Maximum rotation in degrees in either direction                                       |
| `--scale`          | 1               | Multiplier for print dimensions                                                       |
| `--overlap`        | 0.25            | Extra print size relative to its grid cell                                            |
| `--tint-intensity` | 0.17            | Base visibility of the toned prints, with a stronger tint behind the glass navigation |
| `--seed`           | Random          | Integer seed for a repeatable result with unchanged inputs and tooling                |
| `--output`         | Hero asset path | Alternate WebP path for reviewing a variation                                         |

## API schema and typed frontend client

FastAPI is the source of truth for the API contract and serves its OpenAPI document at `/openapi.json`. The frontend uses the [feTS client](https://www.fets.dev/) with a generated TypeScript OpenAPI constant; the API client takes its endpoint from `NEXT_PUBLIC_API_URL`.

feTS is a TypeScript client library, so it is installed in `frontend/`. The backend remains FastAPI and uses its built-in `app.openapi()` method; no feTS Python package or server is needed. The exporter imports the FastAPI app directly, so schema generation does not require a running PostgreSQL connection.

Install the exact host dependencies once with `make host-tools`. It runs `npm ci` and installs the backend development environment with `backend/constraints.txt`. Run `make generate-api` after a contract change and commit `frontend/src/generated/openapi.ts` with the backend change. `make check-api` verifies reproducibility. Both use the tracked synthetic configuration and import FastAPI without connecting to a running database. The compatibility command `make generate-api-docker` uses the bound, running backend.

## Checks and debugging

| Command | What it checks |
| --- | --- |
| `make check` | Prettier, Ruff, ESLint, TypeScript after Next route generation, strict mypy, Jest, pytest, repository Python and Node tests, architecture and dependency checks, the API schema, tracked backup artifacts and changed-content secret scanning. |
| `make format` | Applies formatting and Ruff fixes. `make format-check` only checks formatting. |
| `make test` | Component, request and repository tooling tests. The SQLite request lane uses explicit anonymous and editor sessions and enforces foreign keys. |
| `make test-postgres` | Runs pytest with required native coverage against a new loopback-only PostgreSQL container on local Docker. Its database lives in memory and is discarded on exit. |
| `make check-secrets BASE=<reviewed-ref>` | Scans working and staged content plus the committed changes since the merge base. Findings show the rule and location. Use `make check-secrets-history` for the release review. |
| `make check-visual BASE=<reviewed-ref>` | Compares the base and candidate in production Chromium with the same synthetic dataset. The report records the measured regions alongside the images. Use the reviewed integration base for internal PRs. |
| `make check-all` | Adds native PostgreSQL, same-run visual comparisons, production image builds, browser theme/navigation checks and deterministic extension ZIP builds. The browser uses pinned Playwright Chromium. Install it with `node node_modules/playwright-core/cli.js install chromium`. |
| `make analyze` / `make analyze-changes BASE=<reviewed-merge-base>` | Reports advisory complexity, duplication and available coverage. Run `make coverage` in a clean checkout of each commit to produce the samples in `coverage/<full-commit-id>/`. Bring both sample directories into the reviewing checkout to compare. |

See [production visual comparisons](docs/browser-visual-baseline.md) for the full matrix, output locations and review threshold. The full release also uses hosted storage/restore checks and owner-held recovery evidence. Browser publish/edit workflows and performance comparisons require their dedicated fixtures and separate evidence.

For a startup failure, check `make status` for an unhealthy service or a nonzero exit. The storage check and migration services normally exit successfully. `make logs SERVICE=backend` shows recent sanitized request methods, statuses and lifecycle events. Check `/health` on the published API port and use the browser Network panel for the request path. The frontend and backend mount their source in development. Next.js and Uvicorn reload after edits. Use the browser Sources panel with development source maps to set a TypeScript breakpoint. Rebuild when image dependencies change. If a storage guard reports a mismatch, inspect the checkout and recovery set before changing configuration.

Run a focused test from the repository root, for example:

```sh
python3 scripts/config.py run test frontend-build -- npm --workspace frontend test -- --runInBand tests/specs/admin/LocationAutosave.spec.tsx
(cd backend && python3 ../scripts/config.py run test backend -- .venv/bin/python -m pytest tests/test_translations.py -k keyless_worker)
```

The translation tests inject worker and provider fakes. A missing provider key is a tested local state. Host Make targets default to `backend/.venv/bin/python`. Set `BACKEND_PYTHON` to an absolute executable to use an equivalent pinned environment. Keep direct dependencies exact, both npm lockfiles synchronized, and Python transitives pinned in `backend/constraints.txt`.

GitHub Actions runs frontend, backend, and Docker build/health checks on PRs targeting `dev`, `main`, or the dedicated KV-47 integration branch, on pushes to `main`, and on manual dispatch. Internal PRs and manual runs execute validation only. See the [code review and merge policy](docs/code-review.md) for reviewer independence and owner approval.

The promotion workflow opens a same-repository `dev` → `main` PR with a repository-scoped `PROMOTION_PR_TOKEN` that can create pull requests. After CI passes, that PR requests owner approval to deploy its current head to development. A push to `main` requests owner approval to deploy the selected revision to production. After merge, read-only verification compares the reviewed feature history and reports the observed tips of both branches. The owner handles any required reconciliation. See [promotion and deployment procedures](docs/vps-deployment.md#verifying-a-merged-promotion).

## Project layout

```text
frontend/          Next.js app and Tailwind styles
frontend/scripts/  Frontend container entrypoint
frontend/tests/    Jest setup and frontend regression specs
backend/src/knut_vandrar_backend/ FastAPI app, routes, schemas, models, and database code
backend/alembic/   Database migration environment and revisions
backend/scripts/   Backend schema exporter
backend/tests/     API tests
scripts/           Compose, deployment, and database backup/restore tooling
docker-compose.yml Local development services and persistent volumes
```

### Public hiking website

The homepage and hike detail pages support Swedish (default), English and Czech.
Unprefixed URLs select a language from the saved preference or browser settings;
explicit language URLs always win. The language menu keeps the same hike where
that translation is available.

The frontend fetches typed backend responses on each server request without
persisting them in the Next.js data cache. Content changes are available on the
next server request; currently open browser tabs do not receive live updates.

Visual assets in `frontend/public/brand` are optimized web copies of the supplied
forest artwork and individually extracted hiking icons. Source files are preserved.

### Admin UI

The responsive, English-only admin lives at `/admin` and uses scoped MUI components with Refine data access. It supports hikes, locations, tags and tag groups, achievements, image uploads/removal, Markdown previews, manual translation overrides and review changes. Editors follow the generated OpenAPI write schemas; backend cross-field validation remains authoritative. Related-record selectors load paginated options and search loaded records.

Set `API_WRITE_TOKEN` (the existing backend write credential), `ADMIN_PASSWORD_HASH`, and `ADMIN_ORIGIN` in the ignored root `.env`. `ADMIN_ORIGIN` must match the browser origin exactly, including its port. Production requires HTTPS. These variables are server-only; never prefix them with `NEXT_PUBLIC_`.

Generate a unique password of at least 24 characters in a password manager, then run from the repository root:

```sh
node frontend/scripts/admin-password.mjs /tmp/knut-admin-password.env
```

The prompt hides the password. Copy the generated `ADMIN_PASSWORD_HASH` entry into the root `.env`, then delete the temporary file. The script refuses to overwrite an existing output file. Do not reuse the API token as the password. Changing the password hash invalidates existing sessions.

Sessions expire after eight hours and use HttpOnly, SameSite=Strict cookies, marked Secure for HTTPS and production. Logout revokes the session server-side. A private SQLite database persists sessions and the global login throttle (ten attempts per fifteen minutes); Compose mounts the dedicated `admin_sessions` volume. For multiple frontend replicas, use shared session/rate-limit storage instead of replica-local SQLite. Do not expose the session database publicly.

Admin API routes require a session for reads as well as writes. Cookie-authenticated writes, including login/logout, check the exact Origin. The API adapter only forwards schema-declared operations and does not forward browser credentials or backend tokens to the browser. Existing public API reads remain public.

Translation review, protection and freshness are independent. Only missing Required translations block publication. Existing outdated or unreviewed translations remain public. Explicit model submission authorizes paid work. The Processing workspace shows persisted progress and actionable failures.

Run the isolated authentication/API integration checks with `python3 scripts/config.py run test frontend-build -- npm --workspace frontend run test:admin`. They start temporary local Next.js and mock API servers, use throwaway credentials/session storage, and never call the real backend or translation provider.

The persistent admin environment indicator shows LOCAL (green), DEV (yellow), or PROD (red), including on the login screen. `DEPLOYMENT_ENVIRONMENT` configures the label for local/non-Compose runs; the VPS routing overrides set it automatically. It is independent of the Next.js build mode.

The translation-request screen previews all matching entity/language pairs using paginated server-side filtering. It shows missing/outdated and review state plus active duplicates that would be skipped. This preview is read-only; the backend preview endpoint requires Bearer authentication and the admin proxy additionally requires a session.
