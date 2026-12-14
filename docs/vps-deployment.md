# VPS deployment

See [search and sharing](search-and-sharing.md) for `SITE_URL`, production indexing,
the Google/Bing launch checklist, and sitemap and sharing-image configuration.

After validation, CI automatically deploys the current head of an eligible open `dev` → `main` promotion to `dev.vandrar.se` and the current `main` push to `knut.vandrar.se`.

## Translation processing

Enable the `translations` Compose profile in an environment only when its operator intends to process explicitly submitted jobs. Set `COMPOSE_PROFILES=translations` in that deployment environment’s private configuration together with its provider credential. A missing provider key stops the enabled worker before it recovers or claims any job. Ordinary site and tracking startup do not require the profile. A profile change applies to future starts. When disabling processing or switching installations, quiesce the existing worker before changing the binding and verify the stopped state.

## VPS preparation

Run these steps as the account that owns Docker deployments. Replace `<repository-url>` with the repository's SSH clone URL.

1. Confirm the Traefik Docker network name:

   ```sh
   docker network ls
   ```

   The deployment Compose files use the dedicated `vandrar_web-net` network. Traefik must be attached to it. The network name, domains, Traefik entrypoint, and certificate resolver are fixed in the Compose routing overlays, not configured in the environment files.

2. Create independent checkouts:

   ```sh
   sudo mkdir -p /srv/knut-vandrar /etc/knut-vandrar
   sudo chown -R "$USER":"$USER" /srv/knut-vandrar
   git clone <repository-url> /srv/knut-vandrar/dev
   git clone <repository-url> /srv/knut-vandrar/prod
   ```

   Configure a read-only deploy key for these checkouts if the repository is private. The deploy account needs Docker access and permission to bind the PostgreSQL ports.

3. The owner provisions the selected checkout's encrypted `.env.development` or `.env.production` and its separate mode-0600 key at `/etc/knut-vandrar/development.keys` or `/etc/knut-vandrar/production.keys`. The unprovisioned marker blocks release. Keep an independently retrievable offline key copy with the matched recovery set. PostgreSQL host bindings remain loopback-only, normally port 5433 for development and 5432 for production. The deploy script retains its revision lock, reads the pinned runtimes and invokes the scoped configuration launcher. See [configuration and recovery](configuration.md).

4. Ensure Traefik and these Compose projects share the `vandrar_web-net` external Docker network. The web containers have no host-published ports; Traefik routes HTTPS requests for each domain to the frontend and `/api` paths to FastAPI. PostgreSQL is reachable by application containers on the private Compose network and by authorized external operators through an SSH tunnel to its loopback-only host binding.

5. Confirm the DNS A/AAAA record for `dev.vandrar.se` points to the VPS. Production DNS for `knut.vandrar.se` can remain unchanged until ready.

## Apex and www redirects

`docker-compose.vps.prod.yml` configures permanent HTTP 301 redirects from both
`vandrar.se` and `www.vandrar.se` to `https://knut.vandrar.se`. Paths, percent-encoded
characters, and query strings are preserved. For example:

```text
https://www.vandrar.se/en/hikes/trail?source=instagram
→ https://knut.vandrar.se/en/hikes/trail?source=instagram
```

The HTTP router uses the Traefik `web` entrypoint (port 80); the HTTPS router uses
the existing `websecure` entrypoint (port 443). Ensure the shared Traefik instance
has both entrypoints. A global HTTP-to-HTTPS entrypoint redirect may add a hop
before the hostname redirect. The existing `myresolver` certificate resolver
requests a certificate covering `vandrar.se` and `www.vandrar.se`.

To replace the current Vercel redirect:

1. Prepare the production deployment with these routing labels. Confirm
   `knut.vandrar.se` already serves the production website from the VPS.
2. At STRATO, point the apex domain's A record at the VPS IPv4 address. Point
   `www` at the VPS too, using an A record or a CNAME to `vandrar.se`. Any AAAA
   records must point at the VPS's working IPv6 address, or be removed if IPv6 is
   not served. Preserve unrelated DNS records, including mail records.
3. Once DNS reaches the VPS, let Traefik obtain the source domains' certificates.
   The source domains need valid HTTPS certificates before they can redirect an
   HTTPS visit. The normal deployment loads the labels; do not configure a second
   forwarding rule at STRATO.
4. Verify HTTP and HTTPS for both hostnames, including a path and query string.
   Then remove the obsolete Vercel domain/redirect configuration.

These rules are production-only and do not redirect `dev.vandrar.se` or localhost.

## Private development preview

Only `dev.vandrar.se` has a branded, English-only password gate. The development routing overlay
attaches the same Traefik ForwardAuth middleware to both web and API routers, so
page URLs, backend reads, media, sharing images, and admin cannot bypass it.
Production and localhost routing are unchanged. The existing admin password is
still required separately after unlocking the preview.

Generate a separate preview password hash locally (use at least 24 characters):

```sh
node frontend/scripts/admin-password.mjs /tmp/knut-preview-password.env --dev-gate
```

Copy the generated `DEV_GATE_PASSWORD_HASH` entry into
the encrypted development configuration, then delete the temporary file. Do not reuse
the admin password. The next authorized development deployment loads this setting;
no manual Traefik configuration is required. A missing or invalid hash leaves the
preview locked. Authentication endpoints require the configured website origin
and the dev environment. With `DEPLOYMENT_ENVIRONMENT=local`,
`/preview` is available as a visual-only preview, with the form inert and no gate
applied to local pages. The page remains unavailable on production.

Successful entry sets an eight-hour, Secure, HttpOnly, host-only cookie and returns
to the requested page. Changing the hash invalidates existing cookies. Login
attempts are limited to ten per fifteen minutes across the preview; a successful
login resets the counter. The limit is independent of admin login, with a persistent SQLite file in the existing `admin_sessions`
volume. Clearing the browser's `__Host-dev_access` cookie locks that browser again.
This setup uses the current single frontend instance.

The only unauthenticated paths are `/preview`, its login POST, Next.js static
scripts/styles/fonts, `/brand/forest.svg`, and the restrictive `robots.txt`.
Responses from the gate are private/non-cacheable and non-indexable. The hostname
check on the ForwardAuth endpoint relies on Traefik's generated forwarded headers;
the middleware explicitly uses `trustForwardHeader=false`.

## Persistent stores

Development uses the `knut-vandrar-dev-beta-001` Compose project. Its external `postgres_data`, `gallery_media` and `admin_sessions` volumes must already contain a verified matched set. The production project `knut-vandrar-prod` uses Compose-managed volumes. Preserve these names across releases. Confirm the selected names before startup so Compose uses the intended data. [Development overlay](../docker-compose.vps.dev.yml)

The development selector enables the routing overlay when a regular file named `knut-vandrar-dev-beta-001.routes-enabled` is present in `${XDG_STATE_HOME:-$HOME/.local/state}/knut-vandrar`. Reapply Compose to change routing. Quiesce writers separately before a backup or restore. [Routing overlay](../docker-compose.vps.dev.routes.yml)

The backend reads each environment's private gallery volume at `/media`. Serve gallery files through the API. Back up PostgreSQL and the matching media inventory together. [Backups and restore](database-backups.md) · [Media transfer](media-transfers.md)

## GitHub setup

Configure `development` and `production` with their deployment branch restrictions and with **Required reviewers** turned off. Keep SSH credentials scoped to their respective environments. A job without token permissions checks the exact event identities before a deployment job can request either environment. Changes to the workflow itself require owner review because a PR workflow runs from its merge revision. Enforce that review, branch restrictions and administrator bypass policy in GitHub. [GitHub environment protection](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)

- `SERVER_HOST`: VPS hostname or address
- `SERVER_USER`: deployment account
- `SERVER_SSH_KEY`: private key that can SSH as that account
- `SERVER_KNOWN_HOSTS`: verified `known_hosts` entry for the VPS

Install the matching public key in the VPS deployment account's `authorized_keys`. Verify the host key fingerprint independently before adding it to GitHub. The workflow uses strict host-key checking.

The workflow assumes the environment checkouts are at `/srv/knut-vandrar/dev` and `/srv/knut-vandrar/prod`. If you choose different locations, update the paths in `.github/workflows/ci.yml`.

Require successful CI and a reviewed PR on `dev` and `main`. On `main`, also
require **Deploy to VPS**, which confirms a successful development deployment
for the eligible promotion. Configure the `development` environment to allow
`refs/pull/*/merge` and `production` to allow `main`. Keep `PROMOTION_PR_TOKEN`
separate from the deployment and synchronization credentials. It opens
promotion PRs and lets GitHub start their CI automatically.

Configure a dedicated GitHub App installed only on this repository for dev
synchronization. Give the app repository **Contents** and **Workflows** write
permissions so it can replay commits that change workflow files. Add only
that app to the `dev` ruleset bypass list with **Always allow**. Keep the force
push restriction for other actors and keep the app outside the `main` bypass
list. In the `dev-sync` environment, allow only `dev` and `main`, leave required
reviewers off and configure the `DEV_SYNC_APP_CLIENT_ID` variable and
`DEV_SYNC_APP_PRIVATE_KEY` secret. GitHub issues a short-lived installation
credential for each synchronization run.

## Branch behavior

1. The owner squash-merges a feature PR into `dev`. GitHub opens or updates the
   `dev` → `main` promotion PR. CI deploys the eligible PR head to development
   after validation.
2. The owner rebase-merges the promotion. CI deploys the validated `main`
   revision to production.
3. The push to `main` also triggers the reset. The workflow matches the pushed
   SHA to a merged same-repository `dev` → `main` PR and checks that its source
   and released trees match. `git rebase --onto` carries forward work added after
   the promotion. The push uses an exact lease on `dev` and retries if the tip
   moves. A conflict or failed safety check leaves both remote branch tips
   intact. If a dev push sees a missed reset, it runs the same synchronization
   before opening a promotion.

The deployment job checks that a development promotion is still open at the
selected revision. The host launcher uses a per-environment lock, verifies the
branch tip and waits for Compose health. This keeps queued deployments from
switching to an older checkout. Keep development and production databases
separate. For a data transition, verify the matched code and data preparation
and the write fence before the owner merges the change that triggers each
deployment. Production rollback requires matched code, configuration, database
and media recovery.

### Frontend connections

Next.js reads through the `backend-internal` alias on its project's private network. Traefik connects to the public frontend and API routes on a shared network. Keep the server-side alias private so requests reach the correct environment. Recreate services after changing runtime settings. [Locale URLs and public metadata](search-and-sharing.md)
