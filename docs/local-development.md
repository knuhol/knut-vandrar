# Local development

## Prerequisites

Install Git, Make, Docker with the Compose plugin, and the Node.js (with npm) and Python versions
listed in `.nvmrc` and `.python-version`. Use the repository root for the commands in this guide.
The Compose wrapper uses a local Unix-socket Docker context.

Use [local branch previews](local-previews.md) to start a Linear ticket in its own worktree,
application stack, and writable stores.

## Start the application

```sh
make dev/setup
make dev/start
make dev/status
```

`make dev/setup` creates the root `.env` from the example when needed, generates a local database
password, creates bind-mount directories, and validates the Compose configuration. `make dev/start` starts
the application and applies pending migrations through the `migrate` service. A fresh database
contains reference data and starts with an empty hike collection.

The default website is [http://localhost:3000](http://localhost:3000), the admin interface is at
`/admin`, and the API health endpoint is at
[http://localhost:8000/health](http://localhost:8000/health). FastAPI serves interactive API
documentation at [http://localhost:8000/docs](http://localhost:8000/docs). Use `make dev/status` for the
actual published ports.

| Command | Use |
| --- | --- |
| `make dev/restart` | Restart the containers without rebuilding. |
| `make dev/rebuild` | Stop, rebuild, and recreate containers while keeping persistent stores. |
| `make dev/logs service=backend` | Follow sanitized service events. Use `service=all` for all services. |
| `make dev/stop` | Stop and remove containers while retaining persistent data. |
| `make help dev` | Show development and preview commands. |
| `make help data` | Show data and editorial commands. |

The group help also works as `make help/dev` and `make help/data`. Use lowercase assignments
such as `dry-run=yes`, and quote values containing spaces. A parameterised command shows its
usage when called without arguments or with `help=yes`. Run one parameterised command per
invocation.

Change `FRONTEND_PORT`, `BACKEND_PORT`, or `POSTGRES_PORT` in the root `.env` to resolve a local
port conflict, then run `make dev/start`. Use `./scripts/compose.sh` for direct Compose commands. The
wrapper supplies runtime versions and the selected local configuration.
[Runtime settings](configuration.md)

## Local storage

The Compose project name derives from the checkout path. PostgreSQL, gallery media, and admin
sessions use named volumes. Tracks and preview state use bind mounts in the checkout. `MEDIA_ROOT`
selects the checkout-local parent of the `tracks` directory. Keep the checkout path stable, or plan
for the resulting project name before relocating it. Use [matched backups](database-backups.md) for
data you need to retain.

To attach existing volumes, set `COMPOSE_FILE=docker-compose.yml:compose.local.override.yaml` in the
root `.env`. In the ignored override, declare the logical volume keys `postgres_data_v19`,
`gallery_media`, and `admin_sessions` as `external: true` with their exact Docker names. The
override can also supply the project `name`. Custom Compose files must explicitly bind the
external PostgreSQL 19 database. The default launcher refuses to start a new database alongside
a retained PostgreSQL 18 store. Keep `MEDIA_ROOT` pointed at the existing tracks parent.
Stop other containers that use the same stores before starting. Compose fails if a declared
external volume is missing.
[Compose external volumes](https://docs.docker.com/reference/compose-file/volumes/#external)

## Editor access

1. Use the ordinary local checkout's ignored root `.env` for `ADMIN_PASSWORD_HASH`. Keep the existing
   hash if you already have a LOCAL administration password. To set or change it, run
   `node frontend/scripts/admin-password.mjs <private-output-path>` from that checkout and enter
   a LOCAL-only password of at least 24 characters at the hidden prompt. Move the generated
   `ADMIN_PASSWORD_HASH` entry into the root `.env`, replacing any previous entry, and delete the
   temporary output. [Runtime settings](configuration.md#configuration-sources)
2. Set a cryptographically random, 43–128 character URL-safe `API_WRITE_TOKEN` in the ordinary
   checkout's root `.env`. Set `ADMIN_ORIGIN` to the exact browser origin, including its scheme and
   port. Preview provisioning supplies separate API tokens and origins for its worktrees.
3. Run `make dev/start` for ordinary local development and
   `make dev/preview/start issue=KV-XX` for each existing preview to apply the shared password.
   Sign in at `/admin` and confirm that the editor displays **LOCAL**. The first start after replacing
   a preview password requires a fresh login. Each environment keeps its own session store.

Use one LOCAL 1Password Login with website `http://localhost` and the default **Fill anywhere on
this website** behavior. The same item works across the local frontend ports. Keep VPS login items
separate. [1Password autofill behavior](https://support.1password.com/autofill-behavior/)

## Development tools

Install the locked Node dependencies and the backend development environment from the repository root.

```sh
npm ci
python3 -m venv backend/.venv
(cd backend && .venv/bin/python -I -m pip install -c constraints.txt -e '.[dev]')
python3 scripts/config.py run test frontend-build -- npm --workspace frontend run typegen
```

Run `make dev/lint dev/test/quick` before opening a PR. These checks use synthetic settings and
can run with the Compose stack stopped. [Verification and review](quality.md)

## Translations

With a local provider key, start the worker with
`./scripts/compose.sh --profile translations up -d translation-worker`. Stop it with
`./scripts/compose.sh --profile translations stop translation-worker`. Run
`make data/retranslate help=yes` to see the paid submission options.
[Translation processing](../backend/README.md#translation-processing)
