# VPS deployment

GitHub Actions deploys the current head of an eligible `dev` → `main` promotion PR to
`dev.vandrar.se` after validation. A validated push to `main` deploys to `knut.vandrar.se`. VPS
administration, deployments, and releases belong to the owner. Codex may run the
[restricted read-only diagnostics and production backup operations](../AGENTS.md#restricted-vps-access)
through its dedicated SSH alias.

## VPS preparation

Use separate checkouts at `/srv/knut-vandrar/dev` and `/srv/knut-vandrar/prod`. The deployment
account needs Docker access and a read-only deploy key if the repository is private. Provision the
matching encrypted [environment files and keys](configuration.md) before deployment.

Shared Traefik configuration and operations are maintained in
[knut-infra](https://github.com/knuhol/knut-infra). The base VPS Compose file attaches the frontend
and backend to the external `vandrar_web-net` network. The routing overlays specify the routers,
domains, entrypoints, and resolver. Traefik routes public backend API paths to FastAPI. The Next.js
server handles the website and its own routes, including the admin proxy and language endpoint.
PostgreSQL publishes only to loopback, normally 5433 for development and 5432 for
production. Use an SSH tunnel for authorized external database access.

### Frontend connections

Next.js uses the `backend-internal` alias on its project’s private network. Keep this address
private to the Compose project. Recreate services after changing runtime settings.
[Locale URLs and public metadata](search-and-sharing.md)

### Apex and www redirects

Production Traefik redirects `vandrar.se` and `www.vandrar.se` to `https://knut.vandrar.se` with
HTTP 301, preserving paths and queries. Point both hostnames at the VPS and keep unrelated DNS
records intact. The `web` and `websecure` entrypoints serve ports 80 and 443. The `myresolver`
certificate resolver must cover both source domains for HTTPS redirects. Verify both schemes and a
representative path with a query string.
[Production routing overlay](../docker-compose.vps.prod.yml)

## Persistent stores

Each project requires its own external `<project>_postgres_data_v19` volume mounted at
`/var/lib/postgresql`. A missing volume prevents startup. The database health check requires
both a responsive server and the owner-created `$PGDATA/<project>-accepted` file. Only the
owner may mark a cluster accepted after verifying its identity, schema, data and matched media.
Wait for Docker to report healthy before starting application services.

| Environment | Compose project             | Storage                                                                               |
| ----------- | --------------------------- | ------------------------------------------------------------------------------------- |
| Development | `knut-vandrar-dev-beta-001` | Existing external volumes for `postgres_data_v19`, `gallery_media`, and `admin_sessions`. |
| Production  | `knut-vandrar-prod`         | External `postgres_data_v19` and Compose-managed gallery and session volumes.            |

Verify project and store names before starting. Keep environments isolated and recover each database
with its [matched media and keys](database-backups.md). Serve media through the API. Stop writers
separately before backup cutover. [Development overlay](../docker-compose.vps.dev.yml)

## Private development preview

Development routing is enabled by a regular, non-symlink file named
`knut-vandrar-dev-beta-001.routes-enabled` in the deployment account’s state directory. The
directory is `$XDG_STATE_HOME/knut-vandrar` when `XDG_STATE_HOME` is set and
`$HOME/.local/state/knut-vandrar` otherwise. Reapply Compose after changing it. The development
overlay applies Traefik ForwardAuth to both frontend and API routes.
[Development routing overlay](../docker-compose.vps.dev.routes.yml)

Use a separate preview password of at least 24 characters and run the following command locally.

```sh
node frontend/scripts/admin-password.mjs /tmp/knut-preview-password.env --dev-gate
```

Copy the generated `DEV_GATE_PASSWORD_HASH` to the encrypted development configuration and remove
the temporary file. The preview requires its own valid hash and the configured website origin. Admin
still requires separate authentication. The gate uses an eight-hour host-only, Secure, HttpOnly
cookie. A hash change invalidates existing cookies. Attempt limits are stored in the environment’s
session volume.

The gate exposes its login route, robots policy, and static assets needed for sign-in. These include
the versioned Montserrat and Source Sans 3 font files. Gate responses are private and non-indexable.
Local `/preview` renders the interface with an inactive sign-in form.

## Translation processing

Standard VPS deployments for `dev.vandrar.se` and `knut.vandrar.se` enable the `translations`
profile in the [Compose launcher](../scripts/vps-compose.sh). Each environment supplies its own
encrypted `OPENAI_API_KEY`. The deployment reports success only after the worker is running with
that credential present. The worker claims eligible jobs already queued in its environment.

[Ordinary local development](local-development.md#translations) starts the worker explicitly.
[Managed local previews](local-previews.md#permissions-and-limits) omit the OpenAI credential and
start with the worker off.
[Translation processing rules](../backend/README.md#translation-processing)

## GitHub setup

Configure `development` and `production` with separate environment secrets and branch restrictions.
Allow `refs/pull/*/merge` for development and `main` for production. Leave Required reviewers off.
Require successful CI and a reviewed PR on `dev` and `main`, plus the **Deploy to VPS** check on
`main` for successful development deployment of an eligible promotion. Changes to release workflows
require owner review.

Add `SERVER_HOST`, `SERVER_USER`, `SERVER_SSH_KEY`, and `SERVER_KNOWN_HOSTS` to each deployment
environment. Install the corresponding public key for the deployment account and independently
verify the host fingerprint. The workflow uses strict host-key checking.

Scope `PROMOTION_PR_TOKEN` separately from SSH and synchronization credentials. Use the dedicated
synchronization GitHub App only for this repository. Grant Contents and Workflows write access and
allow only this app to bypass the `dev` reset restrictions with **Always allow**. Keep it outside
the `main` bypass list. Restrict the `dev-sync` environment to `dev` and `main`, leave Required
reviewers off, and configure the `DEV_SYNC_APP_CLIENT_ID` variable and `DEV_SYNC_APP_PRIVATE_KEY`
secret there.

## Branch behavior

1. The owner squash-merges a feature PR into `dev`. GitHub opens or updates the `dev` → `main`
   promotion. CI compares the squash result with the owner-merged feature head and checks the
   original base and all three successful CI results. A rewritten `dev` tip without a matching
   squash, or incomplete check evidence, runs the full suites. The promotion must include the
   current base and its test merge must match the selected `dev` tree.
2. The owner rebase-merges the promotion. CI matches the exact `main` result to the merged
   promotion, its previous base, source tree and successful **Deploy to VPS** check. Missing
   promotion or development deployment evidence stops production deployment.
3. The push to `main` triggers synchronization. The reset workflow matches the merged
   same-repository promotion and checks that the released trees match. It rebases later `dev`
   commits onto `main` and updates `dev` with an exact lease. A failed safety check leaves both
   remote tips intact. A push to `dev` also checks for a missed reset before opening a promotion.

Both releases scan their actual history for private data and secrets. Each VPS checkout builds
with its own configuration and migrates. The deployment job confirms the promotion is still open
at the selected DEV revision. The host launcher locks the environment, checks the branch tip and waits
for service health. Prepare and verify matching data before the owner merges a release that requires
a storage change. Use [matched recovery](database-backups.md) for rollback.

### Production deployment page

Before promoting this change, the owner verifies that the production GitHub environment uses a
production-only Unix identity and SSH key. The owner provisions the responder and grants that identity
access to the scoped `knut-vandrar-deployment-maintenance` helper. The existing `SERVER_USER` and
`SERVER_SSH_KEY` settings identify the caller. Follow the [shared infrastructure operations guide](https://github.com/knuhol/knut-infra/blob/main/docs/operations.md#production-deployment-holds)
for provisioning, responder verification and recovery.

Verify that production deployment and the owner’s production restore procedure use the same
effective state directory and can both see `prod.lock` and `prod.restore`. If changing the
production Unix identity, first pause deployment and restore and reconcile any existing hold
under its current lock. Bring both callers onto the same owner-verified state and permissions
before enabling the new identity in GitHub. Follow the [restore lock procedure](database-backups.md#restore-and-cutover).

Production builds its images while the current containers continue serving. The deploy script then
activates its own 503 hold, confirms Traefik serves it, and replaces the containers. Compose health
and the existing translation-worker credential check must pass before the script clears its hold.
An active planned window or previous deployment hold blocks a new deployment before it replaces services.

If a deployment fails or is cancelled after activation, the hold remains. The owner verifies the
intended release or a safe rollback before clearing the hold. Do not retry a release by discarding
the hold while readiness is unknown. Use the existing database recovery and maintenance locks for
any rollback involving data.
