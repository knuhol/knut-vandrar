# Local development

Start with the [checkout instructions](../README.md#running-it-locally). Choose a fresh local target for experiments. Existing databases, tracks, media and authentication stores form a matched set. [Configuration](configuration.md) explains the storage guard and [backup and recovery](database-backups.md) describes the evidence needed for a restore.

Use `make setup-new` for separate empty stores in an unbound checkout when
another local installation exists. Choose empty tracks and preview paths.
The command resumes an interrupted fresh binding or verifies a ready one.
It refuses established storage and never resets an existing binding.

## Start and diagnose the stack

`make build` builds images. `make up` starts the stack and builds missing images. `make dev` keeps the stack in the foreground. Use `make restart` for existing services and `make rebuild` to recreate them after an image change. After setup, `docker compose up --build` also uses the checkout binding. The npm aliases `dev`, `build`, `start` and `stop` delegate to Make.

Use `make status` to check the published ports and service health. The storage and migration checks normally exit successfully. Read recent sanitized events with `make logs SERVICE=backend` and check `/health` on the API port. The frontend server uses the internal service address. Use the browser Network panel to check requests to the public API origin. The Sources panel can set TypeScript breakpoints with development source maps. After editing local configuration, rerun `make setup` before starting the services. Keep the existing binding if a storage check fails.

## Editor access

Keep existing settings intact. For a fresh local editor, use a unique random `API_WRITE_TOKEN` of 43–128 URL-safe letters, digits, underscores or hyphens in the ignored root `.env`. Set `ADMIN_ORIGIN` to the exact browser origin, including the port. Generate a separate password of at least 24 characters in a password manager. From an interactive terminal run

```sh
node frontend/scripts/admin-password.mjs "$HOME/knut-admin-password.env"
```

The hidden prompt writes a new private file and refuses to overwrite an existing one. Copy the `ADMIN_PASSWORD_HASH` entry into the root `.env` and remove the temporary hash file. Run `make setup` and `make up`. Changing the hash revokes existing sessions. Keep these values server-side.

Check the environment indicator before editing. The local workspace shows **LOCAL**. The private SQLite session database holds sign-in throttling and session state. Sessions expire after eight hours. Logout revokes the session. The Next.js adapter requires a session for editor reads and writes and checks the origin for writes. The browser never needs the API token.

For isolated authentication and API checks, use `python3 scripts/config.py run test frontend-build -- npm --workspace frontend run test:admin`. The checks use temporary services and generated credentials.

## Translations

English is the source for managed content. Review Swedish and Czech fields independently. A missing required translation can block publication. Freshness, protection and review state are separate checks. Page content and application messages have their own localization workflows.

The local translation worker is optional. It needs a configured provider key and the translations profile. Start it with `./scripts/compose.sh --profile translations up -d translation-worker` and stop it with `./scripts/compose.sh stop translation-worker`. Review duplicates, the selected model and the count before authorizing any paid work. `make translations-retranslate` prints usage.

## Homepage photo collage

Use a local gallery of approved photographs. For the default API port, preview a variation at a new destination with

```sh
backend/.venv/bin/python backend/scripts/generate_hero_collage.py --api-url http://localhost:8000 --output "$HOME/knut-collage-preview.webp"
```

The script discovers the gallery pool and downloads only the selected photographs. Without `--output` it writes the static asset `frontend/public/brand/hero-collage.webp`. The hero uses the cream design token if the image is unavailable.

| Option | Default | Effect |
| --- | --- | --- |
| `--photo-count` | 12 | Maximum number of distinct photographs |
| `--rotation` | 14 | Maximum rotation in degrees in either direction |
| `--scale` | 1 | Print size multiplier |
| `--overlap` | 0.25 | Extra print size relative to the grid cell |
| `--tint-intensity` | 0.17 | Visibility of the toned prints |
| `--seed` | Random | Repeat a result with unchanged inputs and tools |

See [media transfer](media-transfers.md), [public maps](dynamic-maps.md), [search and sharing](search-and-sharing.md), [analytics](analytics.md) and [the deployment guide](vps-deployment.md) for the corresponding workflows.
