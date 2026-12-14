# Local development

Use Docker with Compose and the runtimes pinned in `.nvmrc` and `.python-version`.

```sh
make setup       # creates missing .env and local mount directories
make up          # starts or recreates the stack
make status      # lists ports and health
make down        # removes containers and keeps persistent volumes
```

Compose gives each checkout path its own project and named database, gallery and session volumes. Keep the checkout path stable and take a [matched backup](database-backups.md) before moving it. Tracks and preview state are mounted from checkout-local directories. Set `MEDIA_ROOT` in `.env` to choose a checkout-local tracks parent. `make up` reads configuration changes. `make rebuild` rebuilds images and recreates containers. `make dev` stays in the foreground. `make logs SERVICE=backend` shows recent sanitized backend events. Use `make help` for the rest.

Use `./scripts/compose.sh` for direct Compose commands. It reads the runtime pins and loads the checkout's configuration. Edit `BACKEND_PORT`, `FRONTEND_PORT` and `POSTGRES_PORT` if another process uses the default loopback ports. [Configuration](configuration.md)

To use existing local stores, set `COMPOSE_FILE=docker-compose.yml:compose.local.override.yaml` in the root `.env`. In the ignored override, declare the existing `postgres_data_v18`, `gallery_media` and `admin_sessions` volumes with `external: true` and their exact Docker names. Compose requires those volumes to exist before startup. An override can set the project `name` too. Keep `MEDIA_ROOT` pointed at the checkout-local parent of the existing `tracks` directory and stop any other stack using the same stores before starting. [Compose external volumes](https://docs.docker.com/reference/compose-file/volumes/#external)

## Editor access

Set a random 43–128 character URL-safe `API_WRITE_TOKEN` and the browser's exact `ADMIN_ORIGIN` in the root `.env`. Generate a separate admin password and run `node frontend/scripts/admin-password.mjs <private-output-path>`. Copy the resulting `ADMIN_PASSWORD_HASH` to `.env`, delete the temporary output and run `make up`. Check that the editor header shows **LOCAL** before editing. The session database is part of the local state.

## Translations

With a local provider key, start the optional worker using `./scripts/compose.sh --profile translations up -d translation-worker`. Stop it with `./scripts/compose.sh --profile translations stop translation-worker`. `make translations-retranslate` shows the paid submission options.

## Homepage photo collage

Use `backend/.venv/bin/python backend/scripts/generate_hero_collage.py --api-url http://localhost:8000 --output <new-preview.webp>` to render a preview from the local approved gallery. `--help` lists layout and seed controls. The default output replaces the tracked public collage.
