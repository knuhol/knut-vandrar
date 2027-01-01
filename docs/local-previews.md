# Local branch previews

Each managed preview has a private Compose project and writable stores. Code reloads from its
worktree. Preview commands operate independently of Codex conversations and native worktrees.

## Agent workflow

Run `make dev/preview/list` to find the ticket's worktree, service status, and URL. In Desktop,
open the ticket's managed worktree for preview work. Keep one active agent writing to it.
Reuse its Compose project, database, and media for development and acceptance.

Run `make dev/preview/start issue=KV-XX` to start an authorized preview and apply branch
migrations. Run `make dev/status` and `make dev/logs service=frontend` or
`make dev/logs service=backend` from the preview worktree. Exercise the affected journey at the
printed URL in a fresh headless browser profile. Share that URL for owner acceptance and keep the
preview available through PR review and merge.

If a required preview has yet to be provisioned, ask the owner to authorize provisioning or
identify the existing preview. If the branch is checked out elsewhere, coordinate with the owner
before moving it. Use [disposable fixtures](quality.md) for isolated tests and production builds.

Open a draft PR after local verification and follow the
[agent-led feature PR workflow](../AGENTS.md#agent-led-feature-prs).

## One-time setup

- Install the [local development tools](local-development.md#prerequisites) and Compose 2.24.4
  or newer. Allow Docker Desktop to share the preview location if required.
- Production-seeded previews use the existing `knut-1-vps-codex` alias with batch-mode SSH and
  strict host-key checking. [Restricted backup access](database-backups.md#restricted-codex-backups)
- The default workspace is `~/projects/knut-vandrar-previews/`. You can set `KV_PREVIEW_HOME` to
  an existing private directory outside Git checkouts on the same APFS volume. Use mode `0700`
  and keep the path stable so the Docker project keeps its stores.

## Everyday use

| Command | Use |
| --- | --- |
| `make dev/preview/list` | List preview worktrees, URLs, and Compose service state. |
| `make dev/preview/start issue=KV-XX` | Start or finish provisioning an existing preview, then print its URLs. |
| `make dev/preview/stop issue=KV-XX` | Stop containers while retaining the branch, database, media, and sessions. |
| `make dev/preview/refresh` | Refresh the seed for future previews. |
| `make dev/preview/remove issue=KV-XX pr=123` | After owner confirmation, remove the preview for this exact merged PR. |
| `make dev/preview/cleanup` | Review eligible merged previews and confirm stopping services and removing the listed batch. |

Run production-seeded previews only with owner-trusted code. If a ticket branch exists only on
`origin`, the owner reviews it and creates a local tracking branch first.

Sign in with the [ordinary LOCAL administration password](local-development.md#editor-access).
Restart an existing preview with `make dev/preview/start issue=KV-XX` to apply the shared hash.
The database, API write token, session store, and session cookie belong to each environment.
Frontend and API use stable loopback ports stored in the preview's `.env`. Docker assigns a
loopback PostgreSQL port at startup. Update a stopped preview's `.env` if a port is already in use.

Run cleanup from a different checkout after archiving the preview's finished Codex sessions.
Both removal commands verify that the same-repository PR merged the exact local branch tip into
`dev`, including squash merges. Pending edits, extra ignored files, active sessions, launcher
leases, open working directories, and protected or staged media prevent removal. Stop services
before individual removal. For batch cleanup, review the list and enter **yes** to stop each
eligible preview's services across all Compose profiles, verify inactivity, and remove its
disposable resources and worktree. A failed stop halts the batch and preserves the preview's
remaining resources. Cleanup keeps branch refs and the shared seed.
Noninteractive batch cleanup leaves the previews in place.

Move anything you want to keep to private storage before removal. Disable any owner-enabled
Tailscale serving for the removed preview.

## How the seed works

PostgreSQL 19 uses its own `.seed-pg19` pointer and external `postgres_data_v19` volume.
Run provisioning from a branch using the same PostgreSQL major as the preview. Keep older
seed caches separate so older clients never receive a newer dump format.

The first provisioning and any new provisioning after seven days refresh the reusable seed. The
existing production backup clients download a matched database and media pair into private Mac
storage. Refresh verifies the archive hashes and matching manifests. It restores the database in
a disposable, networkless PostgreSQL container with temporary storage and discarded PostgreSQL
logs. The [sanitizer](../scripts/preview-sanitize.sql) removes Garmin credentials and polling state,
provider configuration, archived translation profiles, translation jobs and history, and other
operational state. Admin sessions start empty because the application keeps them in a separate
SQLite store. The verified seed retains editorial content, including drafts, photos, and track
evidence. Treat it and its previews as private.

A new preview restores the sanitized dump to its own PostgreSQL volume and runs its branch
migrations. The media folder is a writable APFS clone of the verified seed. Edits allocate new
blocks for that preview. If an initialized preview loses its Docker database volume, Compose
requires you to restore it before starting. Refresh publishes the complete replacement pair only
after both parts pass verification. A failed refresh preserves the previous seed and stops new
provisioning. Existing previews continue with their own data. Refresh can temporarily require space for the prior seed, raw
ZIPs, and newly verified media. It also creates owner-managed backup protections on the VPS.
The sanitizer accepts `beta_001`, `beta_005_about_copy`, `beta_006_editorial_access`, `beta_007_hike_privacy`, `beta_008_hiking_locality`, `beta_009_locations`, `beta_010_polygon`, `beta_011_location_access` and `beta_012_gallery_order`. Older seeds with replay records are rejected to preserve the identities required by the privacy migration. It removes editorial credentials, access events and receipts before cloning. A changed sanitizer invalidates reusable seed caches. Each preview uses independent editorial binding and management proxy keys.
Review it against any later production schema before refreshing again. Failed APFS clones report an error. Use a same-volume APFS location
to continue.

Docker Desktop can report a missing bind path after a checkout is removed and recreated at the
same path. If the directory exists on the Mac and retrying gives the same error, check Docker
Desktop's file sharing for the preview workspace. Keep the existing stores while resolving it.

## Optional iPhone access

The owner can use Tailscale Serve on the existing Mac. Keep access within the tailnet and restrict
the ports to the intended devices using the owner's Tailscale policy. Use two unused HTTPS ports per
preview. Pick ports after checking `tailscale serve status`. Serve only the frontend and API
loopback bindings. For example, with frontend port `51001` and API port `51002`:

```sh
tailscale serve --https=8443 http://127.0.0.1:51001
tailscale serve --https=8444 http://127.0.0.1:51002
```

Run the commands in separate terminals so they stop when those foreground processes exit. In the
preview's `.env`, set `SITE_URL` to `https://<mac-name>.ts.net:8443` and
`NEXT_PUBLIC_API_URL` to `https://<mac-name>.ts.net:8444`, then run `make dev/preview/start issue=KV-XX` to apply the updated origins. The printed HTTPS URL can be opened in Safari on the
owner's iPhone. The HTTPS origin supports browser geolocation when the owner grants Safari access.
Other previews use separate ports and session cookies. To return to localhost, stop the two Serve
processes and restore the original loopback URLs in the preview `.env`.
[Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve)

## Permissions and limits

The CLI uses `workspace-write` with `on-request` approvals. The worktree and Compose settings
keep normal application access local and isolated. The preview frontend receives the shared LOCAL
admin hash. Other application credentials belong to the preview.
Preview Compose omits OpenAI and Garmin credentials, leaves the paid translation worker off, and
runs the frontend with analytics disabled. Scheduled Garmin and map enrichment jobs are disabled.
Maps still use their normal resources when you open them. Browser
verification uses a fresh headless profile. The owner opens the acceptance URL.

The Mac user, shared Docker engine, existing authenticated sessions and OS protections define the
local trust boundary. Starting a preview runs scripts and Compose configuration from its branch.
Use owner-trusted branch code. Docker socket access can control other local containers and mounts.
The same Mac user can read files accessible to that user, including private seed storage. The
owner's independent hardware-backed VPS identities and the production-only export gateway enforce
the VPS boundary.
Follow [repository authority](../AGENTS.md#restricted-vps-access) for the permitted operations.
