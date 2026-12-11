# knut-vandrar

Knut vandrar publishes personal long-distance hiking stories in Sweden by Knut Holm. The stack is Next.js 16, React 19, TypeScript, Tailwind CSS 4, FastAPI, SQLAlchemy 2, Alembic, and PostgreSQL 18.

The application software is licensed under [GNU AGPL-3.0-only](LICENSE). Personal hiking stories, photographs, GPS and tracking data, logos, branding, and other personal or third-party content are excluded and remain subject to their existing rights and terms. See the [licensing notes](docs/licensing.md) for the transition from MIT and third-party notices.

See the [search and sharing guide](docs/search-and-sharing.md) for production metadata, crawler policies, sitemap discovery, sharing screenshots, and Google/Bing ownership setup.

Runtime versions are defined only in `.nvmrc` and `.python-version`, and CI reads those files. Docker builds use the official Node Alpine and Python slim images with the versions from those files. `make setup` reads both runtime files into the local Compose override. Use `nvm install` and `nvm use` locally; Python version managers such as pyenv can read `.python-version`.

npm saves exact dependency versions via `.npmrc`; keep direct dependency pins exact and synchronize both npm lockfiles when updating them. Python installs use `backend/constraints.txt` to pin transitive dependencies; keep it aligned with the pins in `pyproject.toml` and `requirements.txt`.

## Start the application

Install Docker Desktop (or Docker Engine with the Compose plugin), then run this from the repository root:

```sh
make setup
./scripts/compose.sh up --build
```

Setup creates a missing `.env` from the safe template, binds this checkout to its local PostgreSQL, gallery, tracks, session and preview stores, and records the binding in an ignored Compose override. Both `./scripts/compose.sh up --build` and `docker compose up --build` use that binding. A read-only check must pass before PostgreSQL starts, followed by its health check, migrations, API and frontend. `.env` is the source for local configuration. `.env.example` has the same variables and structure with safe local placeholders. The PostgreSQL database name, user, and password are required. Set `OPENAI_API_KEY` for the admin API to list available models and for the worker to process explicitly requested translations. The key needs read access to OpenAI’s Models endpoint. The translation worker starts only when explicitly selected. For local processing, start it with `./scripts/compose.sh --profile translations up -d translation-worker` and stop it with `./scripts/compose.sh stop translation-worker`. Submitting paid work still requires separate editorial confirmation. The existing host-run `DATABASE_URL` is preserved; Compose creates its container URL from the PostgreSQL variables because containers use Docker service DNS rather than the host address.

The root npm shortcut for the foreground startup command above is `npm run dev`. Other root shortcuts are listed below.

Use the configured host ports from `.env` (shown here with the template defaults):

- Frontend: `http://localhost:${FRONTEND_PORT}`
- API: `http://localhost:${BACKEND_PORT}`
- API docs: `http://localhost:${BACKEND_PORT}/docs`
- API health: `http://localhost:${BACKEND_PORT}/health` (also `/api/health`)

`FRONTEND_PORT`, `BACKEND_PORT`, and `POSTGRES_PORT` are host-published ports. `FRONTEND_INTERNAL_PORT`, `API_PORT`, and `POSTGRES_INTERNAL_PORT` configure the ports inside the containers. The browser uses the public `NEXT_PUBLIC_API_URL`; the backend container uses `DATABASE_SERVICE_HOST` and PostgreSQL's internal port. `127.0.0.1` in the backend health check refers to the backend container itself.

Stop services with Ctrl+C or `./scripts/compose.sh down`. The named database, gallery and session volumes are external to the Compose lifecycle, and tracks and preview attempts remain on the host. Normal shutdown preserves these stores. Keep the local override with its checkout. In-place adoption requires a verified matched restore, the stopped original PostgreSQL, backend and frontend containers, their recorded storage paths and the cleanly stopped PostgreSQL 18 cluster. If that evidence is unavailable, recover the matched set into a separately verified target. Fresh setup uses the nonsymlinked `backend/.media/tracks` directory in its checkout. Custom track locations require verified adoption of the original set. The guard checks nested mounts and refuses host stores that overlap Docker volumes or established storage. The setup command's help describes both choices.

### Root npm scripts

Run these commands from the repository root:

| Command                            | What it does                                                                                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                      | Builds and starts the Compose stack in the foreground.                                                                                             |
| `npm run build`                    | Builds the Compose service images without starting them.                                                                                           |
| `npm start`                        | Starts the Compose stack in the background without forcing an image rebuild.                                                                       |
| `npm stop`                         | Stops and removes the Compose containers while preserving volumes.                                                                                 |
| `npm run install:all`              | Installs npm workspace dependencies and backend Python requirements for local development outside Docker. Activate `backend/.venv` first.          |
| `npm run translations:retranslate` | Submits eligible fields up to the confirmed count for one model. Takes `-- --model MODEL --authorized-count COUNT --confirm-paid`.                 |

The Compose commands in this table use `scripts/compose.sh`, which verifies the local checkout binding.

## VPS deployment

See [the VPS deployment guide](docs/vps-deployment.md) for production and development deployment, Traefik routing, private PostgreSQL access, GitHub setup, and VPS preparation.

## Database backups and restores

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

After creating `backend/.venv`, installing `backend`'s `[dev]` dependencies, activating that environment, and creating the project `.env`, generate the checked-in client schema from the repository root:

```sh
npm --workspace frontend run generate:api
```

Check that the committed generated file matches the current backend schema:

```sh
npm --workspace frontend run check:api
```

When the Docker Compose stack is running, generate using the backend container's Python environment and the host-mounted frontend source:

```sh
make generate-api-docker
```

The generated `frontend/src/generated/openapi.ts` is committed. CI and `make check` verify it is current. After changing API routes or response/request models, regenerate the schema and include the updated file with the backend change. feTS itself does not require client code generation; this small exporter serializes FastAPI's OpenAPI output as a TypeScript `as const` document so feTS can infer the API types as its documented client workflow expects.

Run backend tests locally from the repository root:

```sh
cd backend
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -c constraints.txt -e ".[dev]"
python -m pytest
```

Tests use an isolated in-memory SQLite database. To run them inside Docker while the stack is up:

```sh
./scripts/compose.sh exec backend pytest
```

Create a new database migration from `backend/` with:

```sh
alembic revision --autogenerate -m "describe the change"
```

Review generated migrations before committing them.

## Formatting, linting, tests, and CI

Prettier formats the frontend. Ruff formats and lints the backend, and mypy checks its types. Run these commands from the repository root:

Local Make targets use `backend/.venv/bin/python`, so activating the virtual environment is not required. Create it and install the backend development dependencies as shown above first. To use another environment, set `BACKEND_PYTHON` to its absolute Python executable path, for example `make format-check BACKEND_PYTHON=/path/to/venv/bin/python`.

```sh
make format-check # check both applications without modifying files
make format-fix   # apply formatting to both applications
make lint         # run frontend and backend lint checks
make test         # run frontend Jest and backend pytest suites
make check        # run formatting checks, linting, and tests
```

Frontend tests use Jest and React Testing Library in `frontend/tests/specs`; run them with `npm --workspace frontend test` or use `npm --workspace frontend run test:watch` during development. CI runs `test:ci`, including the isolated admin integration checks. The backend request fixture uses a temporary SQLite file. The native integration lane uses PostgreSQL.

GitHub Actions runs frontend, backend, and Docker build/health checks on PRs targeting `dev`, `main`, or the dedicated KV-47 integration branch, on pushes to `main`, and on manual dispatch. Internal PRs and manual runs execute validation only. See the [code review and merge policy](docs/code-review.md) for reviewer independence and owner approval.

Successful `dev` → `main` pull requests deploy the proposed commit to development; pushes to `main` deploy production. The promotion workflow opens the `dev` → `main` pull request, and another workflow resets the `dev` branch to the merged `main` commit. The promotion workflow authenticates the GitHub CLI with the `PROMOTION_PR_TOKEN` Actions repository secret so checks start automatically on newly opened promotion PRs. The secret holds a fine-grained personal access token scoped to `knut-vandrar` with Pull requests read and write access. CI and deployment do not commit source changes.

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

Run the isolated authentication/API integration checks with `npm run --workspace frontend test:admin`. They start temporary local Next.js and mock API servers, use throwaway credentials/session storage, and never call the real backend or translation provider.

The persistent admin environment indicator shows LOCAL (green), DEV (yellow), or PROD (red), including on the login screen. `DEPLOYMENT_ENVIRONMENT` configures the label for local/non-Compose runs; the VPS routing overrides set it automatically. It is independent of the Next.js build mode.

The translation-request screen previews all matching entity/language pairs using paginated server-side filtering. It shows missing/outdated and review state plus active duplicates that would be skipped. This preview is read-only; the backend preview endpoint requires Bearer authentication and the admin proxy additionally requires a session.
