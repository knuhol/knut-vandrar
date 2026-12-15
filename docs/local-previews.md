# Local branch previews

Start a ready Linear ticket from the repository root on the Mac:

```sh
make codex KV-XX
```

The launcher reads the current Linear description, checks the issue state and its blockers, and
reuses the exact branch and worktree or creates them from the fetched `origin/dev`. It starts the
preview, moves a Todo issue to In Progress, and opens the interactive Codex CLI in the existing
worktree. Each preview has a private Compose project and writable stores. Code reloads from the
worktree. Use the printed website URL for development and owner acceptance.

## Agent workflow

Use the managed preview for application work and functional or visual acceptance from either the
CLI or Codex Desktop. From a repository checkout, run `make preview` to find the ticket's
worktree, service status, and URL. In Desktop, open that worktree for the ticket. Keep one active
agent writing to it. Reuse its Compose project, database, and media for development and acceptance.

Operate an authorized preview directly. Run `make preview ACTION=start ISSUE=KV-XX` to start it
and apply branch migrations. Run `make status` and `make logs SERVICE=frontend` or
`make logs SERVICE=backend` from the preview worktree. Use the printed URL in a fresh headless
browser profile to exercise the affected journey. Give the owner that URL for acceptance and keep
the preview available through PR review and merge.

Open a draft PR after local verification and share the preview for owner acceptance. Continue the
[agent-led feature PR workflow](../AGENTS.md#agent-led-feature-prs) from the same worktree.

If a required preview has yet to be provisioned, ask the owner to authorize provisioning or give
them the launcher command. The owner can run `make codex KV-XX` for a new preview or
`make preview ACTION=start ISSUE=KV-XX` for an existing managed worktree. Agents never invoke
`make codex` from a running Codex session. If the branch is checked out elsewhere, coordinate with
the owner before moving it.

Documentation-only work can skip the application preview. Checks that need isolated test data or
a production build can still use their [disposable fixtures](quality.md). The owner's
[ordinary local workflow](local-development.md) remains available for independent manual
development. Agents use the managed preview for feature verification.

## One-time setup

- Install the [local development tools](local-development.md#prerequisites), Compose 2.24.4 or newer,
  and the Codex CLI on the Mac. Start the existing Docker engine and check `codex login status`.
  Allow Docker Desktop to share the preview location if required.
- Set `LINEAR_API_KEY` in the terminal that runs the launcher. Use a personal API key limited to the
  Knut vandrar team with issue read and update access. The Desktop connector authenticates its own
  tools separately. Keep the key out of checkout files and agent messages. The launcher removes it
  from the Codex process environment. [Linear API authentication](https://linear.app/developers/graphql)
- For production-seeded previews, the existing `knut-1-vps-codex` alias must work with batch-mode SSH
  and strict host-key checking. [Restricted backup access](database-backups.md#restricted-codex-backups)
- The default workspace is `~/projects/knut-vandrar-previews/`. You can set `KV_PREVIEW_HOME` to an
  existing private directory outside Git checkouts on the same APFS volume. Use mode `0700` and
  keep the path stable so the Docker project keeps its stores.

## Everyday use

| Command | Use |
| --- | --- |
| `make codex KV-XX DOCS=1` | Open a worktree without provisioning an application preview. |
| `make codex KV-XX RESUME=1` | Resume the latest interactive session for this worktree. |
| `make preview` | List preview worktrees, URLs, and Compose service state. |
| `make preview ACTION=start ISSUE=KV-XX` | Start or finish provisioning an existing preview, then print its URLs. |
| `make preview ACTION=stop ISSUE=KV-XX` | Stop containers while retaining the branch, database, media, and sessions. |
| `make preview ACTION=refresh` | Refresh the seed for future previews. |
| `make preview ACTION=remove ISSUE=KV-XX PR=123` | After owner acceptance, remove the disposable environment for the exact merged PR. |

Codex defaults to GPT-6.2 Sol with High reasoning. Use `CODEX_MODEL` and `CODEX_EFFORT` to override
them. Codex reports unavailable models and authentication errors. On first use, answer its native
folder-trust prompt for the checkout. Use the same Codex account and local state for the terminal
and Desktop. The CLI's `resume` command is the supported way to resume the terminal session.
Use `DOCS=1` again when resuming a docs-only worktree. If the branch is checked out elsewhere,
Git reports it and preserves that checkout.
An older branch needs the preview tooling from `dev` before it can provision an application stack.

Run production-seeded previews only with owner-trusted code. If a ticket branch exists only on
`origin`, the owner reviews its code and creates the local tracking branch with
`git branch --track <branch> origin/<branch>` before running the launcher from the same repository.
New ticket branches still start from `origin/dev`, and existing local branches and previews are
reused.

Sign in with the [ordinary LOCAL administration password](local-development.md#editor-access).
Use one 1Password Login for `http://localhost` with the default website-wide autofill behavior.
Restart each existing preview using `make preview ACTION=start ISSUE=KV-XX` to apply the shared
hash. The launcher removes its old generated password file on successful startup. Sign in again
if the previously active password changed. The database, API write token, session store, and
session cookie name belong to each environment.
Frontend and API use stable loopback ports stored in the preview's `.env`. Docker assigns a
loopback PostgreSQL port at startup. The regular checkout keeps its own Compose namespace and
configuration. If another local service takes a stopped preview's port, update the corresponding
port in the preview's `.env`, then start it again.

On an interactive `make codex KV-XX` launch or resume, the launcher offers one confirmation for
eligible merged previews, with their PR numbers. Answer **yes** to remove the listed previews or
press Enter to skip cleanup and continue. The launcher keeps the requested worktree, running
previews, worktrees in use, and previews with unarchived Codex sessions. To make a finished preview
eligible, stop it and archive its finished Codex sessions. Noninteractive invocations and unavailable
GitHub or activity checks leave the affected previews in place.

Launcher and manual cleanup both require an inactive preview and verify that the same-repository PR
merged the exact local branch tip into `dev`, including squash merges. Cleanup keeps branch refs and
the shared seed. Pending edits, extra ignored files, and protected or staged media prevent removal.
Run the manual command from a different checkout after stopping the preview and archiving its
finished Codex sessions. Move anything you want to keep to private storage before removal. Disable
any owner-enabled Tailscale serving for the removed preview.

## How the seed works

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
The sanitizer accepts `beta_001`, `beta_005_about_copy` and `beta_006_editorial_access`. It removes editorial credentials, access events and receipts before cloning. A changed sanitizer invalidates reusable seed caches. Each preview uses independent editorial binding and management proxy keys.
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
`NEXT_PUBLIC_API_URL` to `https://<mac-name>.ts.net:8444`, then run `make preview ACTION=start
ISSUE=KV-XX` to apply the updated origins. The printed HTTPS URL can be opened in Safari on the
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
local trust boundary. Starting a preview runs scripts and Compose configuration from its branch
before Codex starts, so its branch code must be trusted by the owner. Docker socket access can
control other local containers and mounts. The same Mac user can read files accessible to that
user, including private seed storage. The launcher drops
the inherited SSH agent socket for Codex, but the restricted SSH identity and any separately
available local credentials still follow the account's OS permissions. The owner's independent
hardware-backed VPS identities and the production-only export gateway enforce the VPS boundary.
Follow [repository authority](../AGENTS.md#restricted-vps-access) for the permitted operations.
