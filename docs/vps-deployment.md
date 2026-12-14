# VPS deployment

See [search and sharing](search-and-sharing.md) for `SITE_URL`, production indexing,
the Google/Bing launch checklist, and sitemap and sharing-image configuration.

After validation and owner approval, CI deploys the current head of an open `dev` → `main` promotion to `dev.vandrar.se` and the current `main` push to `knut.vandrar.se`.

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

## Gallery media storage (`/media`)

The current deployment uses a Docker-managed named volume for gallery files. No
manual `mkdir /media`, host directory ownership changes, or additional server mount
is required. During the normal deployment, Compose creates each environment's volume
if it does not already exist and mounts it into the backend container:

```yaml
environment:
  MEDIA_ROOT: /media
volumes:
  - gallery_media:/media
```

The [VPS Compose selector](../scripts/vps-compose.sh) binds deployment, backup
and media operations to the same project in each environment.

| Environment | Docker volume                     | Path inside its backend container |
| ----------- | --------------------------------- | --------------------------------- |
| Dev         | `knut-vandrar-dev-beta-001_gallery_media` | `/media`                   |
| Production  | `knut-vandrar-prod_gallery_media` | `/media`                          |

Development uses the `knut-vandrar-dev-beta-001` project. Its
[development overlay](../docker-compose.vps.dev.yml) requires three existing
external volumes with that prefix and the suffixes `_postgres_data`,
`_gallery_media` and `_admin_sessions`. Provision and verify the complete
matched generation before deployment. Compose rejects missing volumes.
An existing volume name alone cannot establish its contents or schema.

Development routing stays off unless the deployment account has a regular,
non-symlink file named `knut-vandrar-dev-beta-001.routes-enabled` in
`${XDG_STATE_HOME:-$HOME/.local/state}/knut-vandrar`. The selector adds the
[routing overlay](../docker-compose.vps.dev.routes.yml) when applying that
project. Changing the file alone leaves running containers unchanged.
Reapplying Compose can recreate the API and frontend. Verify both routes
and service health after a change. The routing hold only affects incoming
Traefik traffic. Backend startup can migrate the database and run scheduled
jobs even while routing is off. Quiesce writers separately for backups.

`/media` is the container's view of the mounted volume. Reading or writing
`/media/photos/...` reads or writes that volume's files directly; there is no second
copy or synchronization step. Each container sees its own environment's files at
the same container path. The VPS host's own `/media` directory is a separate path
and has no connection to these volumes under the current configuration.

Keep `MEDIA_ROOT=/media` in the VPS environment templates/files. Compose explicitly
sets the backend's `MEDIA_ROOT` to `/media`, so editing that environment-file value
alone does not change the container path or where Docker stores the volume. When
running the backend directly on a host, outside Docker, `MEDIA_ROOT` instead selects
an ordinary host directory. That host-run directory is independent of the Compose
volume.

Docker manages the volume's physical location on the VPS. If needed, the deployment
account can inspect it manually without printing application credentials:

```sh
docker volume inspect --format '{{ .Mountpoint }}' knut-vandrar-dev-beta-001_gallery_media
docker volume inspect --format '{{ .Mountpoint }}' knut-vandrar-prod_gallery_media
```

Use the application and media-transfer commands to manage image files. Do not serve
the volume as a public static directory: gallery originals and import recovery
journals are private. Public thumbnails/fullscreen images and authenticated original
downloads are delivered through FastAPI. Ensure the Docker storage filesystem has
space for originals, derivatives, and temporary import staging. The backend creates
its photo and recovery subdirectories with private permissions.

Volumes persist across normal container rebuilds and replacements. Include each
`gallery_media` volume and its matching PostgreSQL volume in consistent backups;
PostgreSQL dumps alone omit gallery file bytes. Preserve the Compose project names
and volume declarations across deployments, and never use `docker compose down -v`
unless deletion of that environment's persistent data has been explicitly authorized.
Choosing a specific host directory instead would require a bind-mount configuration
change and migration of existing volume contents; changing `MEDIA_ROOT` alone does
not perform that migration.

### Where media export and import read and write

The operational scripts use the selected environment’s running backend and its
private `/media` volume. For remote targets, the scripts require an explicit SSH
host or alias. `MEDIA_REMOTE_CHECKOUTS_DIR` selects the parent of the remote
`dev/` and `prod/` checkouts when it differs from `/srv/knut-vandrar`.

The database ZIP contains the PostgreSQL dump and a matched media inventory.
The separate media ZIP contains physical originals, image derivatives and GPX
files. Import publishes verified physical files to the destination volume.
Database restore switches the editorial snapshot.

Archive paths refer to the invoking machine. Store archives in private storage
outside the checkout. The default `backups/` directory is ignored by Git.
[Database and media backups](database-backups.md) · [Media synchronization and backups](media-transfers.md)

## GitHub setup

The owner configures `development` and `production` with the repository owner's user account as the sole required reviewer. GitHub allows any listed reviewer to approve. Keep each environment's SSH credentials in that protected environment. Ordinary repository and PR jobs must have no access to them. Before selecting an environment, a read-only job verifies exact event identities and checks the required reviewer through the GitHub API. A missing rule, unavailable metadata or a different reviewer fails the required **Deploy to VPS** check. The current policy supports a user-owned repository. Changes to the workflow itself require owner review because a PR workflow runs from its merge revision. Enforce that review, branch restrictions and administrator bypass policy in GitHub. [GitHub environment protection](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)

- `SERVER_HOST`: VPS hostname or address
- `SERVER_USER`: deployment account
- `SERVER_SSH_KEY`: private key that can SSH as that account
- `SERVER_KNOWN_HOSTS`: verified `known_hosts` entry for the VPS

Install the matching public key in the VPS deployment account's `authorized_keys`. Verify the host key fingerprint independently before adding it to GitHub. The workflow uses strict host-key checking.

The workflow assumes the environment checkouts are at `/srv/knut-vandrar/dev` and `/srv/knut-vandrar/prod`. If you choose different locations, update the paths in `.github/workflows/ci.yml`.

Protect application `dev` and `main` from direct agent writes. Require the reviewed PR, successful validation checks and applicable owner-approved deployment. Only the owner merges into either branch. Keep the token that opens promotion PRs separate from deployment and branch-update credentials. Post-promotion Actions verification has read-only access. The owner checks actual rulesets, environment reviewers, bypass actors and secret locations before enabling release. On every PR targeting `main`, the required **Deploy to VPS** check fails unless the eligible development deployment succeeded. PRs targeting `dev` or the integration branch run validation and skip deployment.

## Branch behavior

- A new `dev` revision with work ahead of main opens a same-repository `dev` → `main` PR or updates the existing one. Equal source and destination trees, including a rebase replay with different SHAs, need no new promotion. Divergent histories with differing content require owner reconciliation. A qualified open PR runs validation and requests owner approval to deploy that exact head to development.
- The owner rebase-and-merges the accepted promotion to retain the sequence of feature commits. A push to `main` requests owner approval to deploy its exact revision to production. Internal PRs, fork PRs, ordinary feature PRs and manual CI dispatches never select a deployment.
- The deployment job confirms the current branch tip, the original revision, and for development the still-open PR and its source repository. The host checks the same tip again under the deployment lock before switching checkouts, then waits for Compose health. Keep the development and production databases separate. Before a data transition, hold the environment approval until the matched code/data preparation and write fence have been verified.

### Verifying a merged promotion

The read-only **Verify merged promotion** workflow checks the merged PR and reports both branch SHAs from one Git ref advertisement, including when a tip has advanced. For manual replay, select `main` and supply the original PR number, reviewed dev SHA and promoted main SHA. Verification compares the base tree and each linear feature's complete tree, author and message in order. A GitHub rebase can change commit IDs.

The owner can repeat the check from a full Git checkout with the GitHub CLI authenticated for the repository. A private repository also requires Git HTTPS read access. Supply the precise recorded inputs:

```sh
python scripts/verify-promotion.py --repo "$repository" --pr "$promotion_pr" \
  --source "$reviewed_dev_sha" --result "$promoted_main_sha"
```

If both tips already match the reviewed result, no further action is needed. If dev still identifies the reviewed source after a rebase, the owner reviews the reported SHAs before any reconciliation. A lease on dev alone cannot detect a concurrent change to main, so verification has no branch-write mode. On an advanced dev or main, divergent hotfix or unexpected feature history, preserve both refs and reconcile through a separately reviewed PR under owner control. Any future synchronization that rewrites a ref requires a mechanism that verifies both relevant tips atomically and separate owner authorization. Production rollback requires matched code, configuration, database and media recovery.

Back up each database independently with the [database backup scripts](database-backups.md). Keep backup files off the VPS or copy them to your chosen backup storage. Never use `docker compose down -v` on either deployment project unless you intend to delete that project's database volume.

### Frontend content caching and languages

The public site uses Next.js server rendering and fetches API data on each
server request with caching disabled. Content changes, including translations
and direct SQL edits, are available on the next server request. Currently open
browser tabs do not receive live updates.

`INTERNAL_API_URL` is supplied by Compose as `http://backend-internal:${API_PORT}`.
The `backend-internal` alias exists only on each deployment's private default
network, which the frontend also joins. This keeps server-side API requests within
the correct environment. Both deployments share the Traefik network for public
routing, so the generic `backend` hostname on that network can resolve to either
environment and must not be used for internal API requests.

The `.env` equivalent of `INTERNAL_API_URL` is only for running the frontend on the
host. Recreate services after changing environment variables or network membership;
a restart alone does not apply those changes.

Pages have explicit `/sv`, `/en` and `/cs` prefixes and localized hike paths/slugs.
Unprefixed requests use the saved locale cookie, then browser language preferences,
then Swedish. Explicit locale URLs take priority. No location permission or IP geolocation
service is used. Missing hike translations are omitted from localized listings. Switching to a language without a translation opens that language’s homepage with a notice. Outdated translations stay visible.

For admin routing, authentication, and environment settings, see the [Admin UI setup](local-development.md#editor-access).
