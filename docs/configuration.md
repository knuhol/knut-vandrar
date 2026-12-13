# Runtime configuration

The launcher selects one source and uses the pinned dotenvx executable. It decrypts in a private subprocess, validates the resolved values and gives each command its own environment. The repository root and selected target determine the source even when the caller uses a different working directory.

| Target | Source | Private key |
| --- | --- | --- |
| Local | Ignored root `.env` | Plaintext local setup needs no key. Encrypted local inputs use the ignored root `.env.keys`. |
| Test | Tracked `.env.example` | Uses public synthetic values and an empty key file. |
| Development | Tracked `.env.development` | `/etc/knut-vandrar/development.keys` |
| Production | Tracked `.env.production` | `/etc/knut-vandrar/production.keys` |

Each deployment has its own recipient, credentials and key file. The file containing the private key has mode 0600 and holds only the selected environment's key. `DEPLOY_CONFIG_DIR` can select an explicit alternative key directory. The launcher rejects conflicting inherited settings, foreign keys, plaintext protected values and the original `# Awaiting owner provisioning` marker. It never writes decrypted deployment files. Keep secrets out of logs and public build inputs.

## What Git may disclose

The two root deployment files use selective encryption. Every nonempty secret must be encrypted. The empty `DATABASE_URL` selects the derived database URL. Only the owner-reviewed names and exact public values may remain readable.

The [Git guard](../scripts/check-backup-artifacts.py) checks the public names against `PUBLIC_SETTINGS`. For each selectively encrypted file it replaces only the validated ciphertext payloads with empty strings, leaving each `NAME=encrypted:` marker. It compares the SHA-256 of those remaining bytes with `APPROVED_PUBLIC_SHA256` for that path. This binds the values, headings, recipient, key hint and assignment layout while allowing fresh ciphertext under the same recipient. The guard checks envelope structure. Only a private round trip can verify decryption.

**Changes to the disclosure policy require explicit owner approval.** Review the visible diff and the corresponding guard changes together, including any new public value, comment or recipient. Require independent security review and both the Git guard and Gitleaks before merging. Never use a new fingerprint to clear an unexplained difference.

## Local development

`make setup` preserves an existing root `.env`. On a fresh checkout it creates a private input with a random local database password. It resolves that input into a private, ignored `.kv-local-services.json` containing each service’s own Compose settings. The checkout binding records the source and generated configuration digests. The isolated, read-only storage guard hashes both files before opening any writer. It runs without a network or dotenvx key. Both the wrapper and default `docker compose up --build` use the same service definitions and storage guard. Re-run setup after changing local configuration. Local host port overrides (`POSTGRES_PORT`, `BACKEND_PORT` and `FRONTEND_PORT`) are selected at setup time. The `translations` profile still requires an explicit local selection. Only a deployment file can enable `COMPOSE_PROFILES=translations`.

The database container and application database clients use internal DNS and ports. An explicit host/test `DATABASE_URL` retains its supplied port, IPv6 address, escaping and query. Without a DSN the launcher builds a loopback URL from the published PostgreSQL port and escapes its credentials. The frontend server gets its internal API URL separately from the browser URL. Only the public API origin, revision and generated layout settings are browser inputs.

Host commands can use `python3 scripts/config.py run local backend -- <command>` or select `frontend`, `frontend-build` or `operations`. The build scope passes only public application inputs. Use `run test` for isolated test commands. The Make interface selects the corresponding scope. The local frontend mounts its source, public assets, scripts and development configuration individually. This keeps edits visible to Next and leaves checkout-local env files outside the container. Operations help remains available before setup. Operational database credentials stay in the target service, and backup bytes pass through the command’s standard input unchanged.

## Recovery

Record the ciphertext revision with the application SHA, database revision, matched files and the credential-store and offline retrieval references. Independently retrieve the environment key and verify the matched configuration on an isolated target before rotation or cutover. Retain the previous matched ciphertext and key through acceptance. After compromise, replace the underlying exposed credentials as well as the encryption key. Coordinate a PostgreSQL password change with its role. The Garmin Fernet key protects persisted domain data independently and requires a separately verified re-encryption or matched restore. The same procedure applies before enabling owner-operated deployment.

## Configuration ownership

| Inputs | Authority and consumers |
| --- | --- |
| `POSTGRES_DATABASE`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `DATABASE_URL` | Database initialization and application database clients. Migration also needs the independent Garmin key for old data. The translation worker gets database and provider settings. |
| `POSTGRES_PORT`, `BACKEND_PORT`, `FRONTEND_PORT` | Local host port mappings are selected during setup. |
| `DATABASE_SERVICE_HOST`, `POSTGRES_INTERNAL_PORT`, `API_HOST`, `API_PORT`, `FRONTEND_HOST`, `FRONTEND_INTERNAL_PORT`, `PORT`, `DOCKER_TARGET` | The resolver selects the database service, the three listeners and the image target. Existing files can specify compatible listener settings. The frontend receives its resolved internal port as `PORT`. |
| `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SOURCE_REVISION` | Browser API origin and the revision derived from the checked-out Git commit. Both are public build inputs. |
| `NEXT_PUBLIC_BREAKPOINTS`, `NEXT_PUBLIC_FEATURED_COVER_SIZES`, `NEXT_PUBLIC_MAP_SURFACES` | Next computes the first two from the public design tokens. The map surfaces variable was retired before the Beta work. |
| `INTERNAL_API_URL`, `SITE_URL`, `ADMIN_ORIGIN`, `CORS_ORIGINS`, `DEPLOYMENT_ENVIRONMENT` | Server-to-server API address, website identity, admin origin, API browser policy and validated environment label. |
| `API_WRITE_TOKEN`, `ADMIN_PASSWORD_HASH`, `DEV_GATE_PASSWORD_HASH` | API write authorization, frontend login and development-only preview each use their own credential. |
| `ADMIN_SESSION_DATABASE`, `DEV_GATE_DATABASE` | Frontend session and preview-attempt SQLite locations follow the selected stores. Host tests use temporary directories. |
| `GARMIN_MAPSHARE_USERNAME`, `GARMIN_MAPSHARE_ENCRYPTION_KEY`, `GARMIN_POLL_SECONDS`, `OPENAI_API_KEY`, `OPENAI_REQUEST_TIMEOUT_SECONDS` | Backend integrations. The translation worker receives the provider settings only. |
| `MEDIA_ROOT`, `MEDIA_REMOTE_CHECKOUTS_DIR`, `KV_OPERATION_ROOT`, `DEPLOY_CONFIG_DIR`, `XDG_STATE_HOME` | Local track binding, workstation transport, derived checkout, owner key directory and deployment lock location. |
| `UMAMI_SCRIPT_URL`, `UMAMI_WEBSITE_ID` | Frontend server analytics policy. An enabled tracker requires a website UUID and HTTPS script URL. |
| `NODE_VERSION`, `PYTHON_VERSION`, `NODE_ENV`, `PATH`, `PYTHONPATH`, `NO_COLOR`, `TERM`, `TZ` | Runtime files, framework, host process and terminal settings. |
| `TEST_POSTGRES_URL`, `REQUIRE_NATIVE_POSTGRES_TESTS` | Native pytest uses one explicitly selected local test database, `kv_test`. Required coverage fails if it cannot connect. The former `KV45_TEST_POSTGRES_URL`, `KV48_TEST_POSTGRES_URL`, `KV54_TEST_POSTGRES_URL`, `KV55_TEST_POSTGRES_URL` and `KV56_TEST_POSTGRES_URL` inputs are retired. |
| `KV55_UNICODE_ARCHIVE`, `ADMIN_RADIO_PASSWORD`, `TEST_IGNORE_HTTPS_ERRORS`, `BACKUP_CHECK_BASE` | Explicit historical archive, browser fixtures and CI backup scan, outside runtime application configuration. |
| `GH_TOKEN`, `PROMOTION_PR_TOKEN`, `DEPLOY_ENV`, `DEPLOY_SHA`, `SERVER_HOST`, `SERVER_USER`, `SERVER_KNOWN_HOSTS`, `SERVER_SSH_KEY` | Read-only checks, promotion or protected owner deployment steps. These values never enter app services or builds. |
