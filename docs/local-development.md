# Local development

## Prerequisites

Install Git, Make, Docker with the Compose plugin, and the Node.js (with npm) and Python versions
listed in `.nvmrc` and `.python-version`. Use the repository root for the commands in this guide.
The Compose wrapper uses a local Unix-socket Docker context.

Use [local branch previews](local-previews.md) to start a Linear ticket in its own worktree,
application stack, and writable stores.

## Start the application

```sh
make setup
make up
make status
```

`make setup` creates the root `.env` from the example when needed, generates a local database
password, creates bind-mount directories, and validates the Compose configuration. `make up` starts
the application and applies pending migrations through the `migrate` service. A fresh database
contains reference data and starts with an empty hike collection.

The default website is [http://localhost:3000](http://localhost:3000), the admin interface is at
`/admin`, and the API health endpoint is at
[http://localhost:8000/health](http://localhost:8000/health). FastAPI serves interactive API
documentation at [http://localhost:8000/docs](http://localhost:8000/docs). Use `make status` for the
actual published ports.

| Command                     | Use                                                                       |
| --------------------------- | ------------------------------------------------------------------------- |
| `make dev`                  | Run the stack in the foreground with source reload.                       |
| `make rebuild`              | Rebuild images and recreate containers after image or dependency changes. |
| `make logs SERVICE=backend` | View recent sanitized service events.                                     |
| `make down`                 | Stop and remove containers while retaining persistent data.               |
| `make help`                 | List available repository commands.                                       |

Change `FRONTEND_PORT`, `BACKEND_PORT`, or `POSTGRES_PORT` in the root `.env` to resolve a local
port conflict, then run `make up`. Use `./scripts/compose.sh` for direct Compose commands. The
wrapper supplies runtime versions and the selected local configuration.
[Runtime settings](configuration.md)

## Local storage

The Compose project name derives from the checkout path. PostgreSQL, gallery media, and admin
sessions use named volumes. Tracks and preview state use bind mounts in the checkout. `MEDIA_ROOT`
selects the checkout-local parent of the `tracks` directory. Keep the checkout path stable, or plan
for the resulting project name before relocating it. Use [matched backups](database-backups.md) for
data you need to retain.

To attach existing volumes, set `COMPOSE_FILE=docker-compose.yml:compose.local.override.yaml` in the
root `.env`. In the ignored override, declare the logical volume keys `postgres_data_v18`,
`gallery_media`, and `admin_sessions` as `external: true` with their exact Docker names. The
override can also supply the project `name`. Keep `MEDIA_ROOT` pointed at the existing tracks
parent. Stop other containers that use the same stores before starting. Compose fails if a declared
external volume is missing.
[Compose external volumes](https://docs.docker.com/reference/compose-file/volumes/#external)

## Editor access

1. Set a cryptographically random, 43–128 character URL-safe `API_WRITE_TOKEN` in the root `.env`.
   Set `ADMIN_ORIGIN` to the exact browser origin, including its scheme and port.
2. Run `node frontend/scripts/admin-password.mjs <private-output-path>` and enter a separate admin
   password of at least 24 characters. Copy the generated `ADMIN_PASSWORD_HASH` to the root `.env`
   and delete the temporary output.
3. Run `make up` and sign in at `/admin`. Confirm that the editor displays **LOCAL**.

## Development tools

Run `make host-tools` to install the locked Node and Python development dependencies and generate
Next.js route types. Run `make check` before opening a PR. The host checks use synthetic settings
and can run with the Compose stack stopped. [Verification and review](quality.md)

## Translations

With a local provider key, start the worker with
`./scripts/compose.sh --profile translations up -d translation-worker`. Stop it with
`./scripts/compose.sh --profile translations stop translation-worker`. Run
`make translations-retranslate` to see the paid submission options.
[Translation processing](../backend/README.md#translation-processing)
