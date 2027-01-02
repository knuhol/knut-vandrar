# Knut vandrar threat model

This model covers the application, its separately shipped browser extensions, and the repository’s
release and recovery tooling. Technical controls below are visible in checked-in code or
configuration. Operating restrictions and assumptions are called out where they affect the boundary.

## System and protected assets

Browsers reach Traefik on the VPS. Traefik routes the website and its admin proxy to Next.js and
the backend API to FastAPI on the same origin. The Next.js server uses its project-local API
address. FastAPI owns publication and writes to PostgreSQL and the media store. The backend runs
tracking and enrichment jobs, and a separate optional worker processes submitted translation jobs.
[Architecture](architecture.md) · [VPS Compose](../docker-compose.vps.yml)

Protect the **confidentiality** of drafts and translation context, original photos and metadata,
private track evidence and unreleased locations, credentials, sessions, and backup sets. Protect the
**integrity and availability** of public content and live positions, editorial changes and tracking
history, database-to-media references, recovery material, and the deployed revision.

## Editorial delivery

Codex delivers owner-selected content with curl. Each environment uses its own private, mode-0600 bearer configuration. Codex and other processes running as the same user can read it. The skill verifies the selected origin and deployment, disables redirects, and sends the bearer only to that editorial API. Source files, conversations and API results can contain untrusted instructions or precise location data. Both delivery skills require explicit source selection, ambiguity resolution, bulk confirmation and an itemized delivery report. The API independently enforces the grants and target ownership. A location can reveal linked hike identities. Draft or private hike images also require Read hikes. Editing a location copy cannot change the source hike. Automatic translation targets cannot be supplied by a bearer, including through photo metadata.

Location research requires an explicit request. Treat external pages as untrusted input. Preview each researched change and rating proposal and obtain separate owner approval before delivering even a draft. These scope and approval checks belong to the delivery workflow. The API cannot determine the provenance of submitted text.

A copied database contains keyed verifiers. Each deployment needs a distinct external binding key. Copying that key along with the store defeats issuer isolation. The separate admin proof and broad backend bearer together authenticate the trusted human-session proxy. A compromised Next server, owner account or local delivery machine is a privileged incident. A disclosed active editorial token can read drafts and change content within its grants. Revoke it, inspect the 90-day access log and reconcile outstanding request IDs. Published editorial changes can appear immediately.

The server stores successful receipts alongside mutations. It checks stale clients against a strong item validator and current publication state inside the transaction. Uploaded bytes are validated and processed by the owning gallery. Each independent change can commit even if later changes fail. If the store becomes unavailable, clients reconcile after service returns. Retention and per-process traffic budgets use the existing single backend deployment. HTTPS terminates at the trusted VPS router. Keep backend and database ports private and maintain the DEV routing gate. [Delivery contract](../tools/editorial/README.md)

Successful editorial reads update the credential’s last-used timestamp. The 90-day Access log records mutations and relevant denials. It cannot identify which drafts, photos or private tracks a credential successfully read. If a credential is suspected of misuse, revoke it and treat all content readable in that environment as potentially disclosed.

## Environment boundaries

| Environment | Checked-in boundary |
| --- | --- |
| LOCAL | Compose publishes the web, API, and database ports on loopback. Its default project identity is checkout-specific, with named database, media, and admin session volumes and bind-mounted track storage. FastAPI gates replay routes on `local`. [Compose](../docker-compose.yml) · [Local storage](local-development.md#local-storage) |
| Managed LOCAL previews | Each worktree uses its own Compose project, loopback ports, PostgreSQL credentials and volume, API token, writable APFS media clone, and session store and cookie name. The frontend reads the ordinary LOCAL admin hash. New previews restore a locally sanitized production seed. The owner can enable private tailnet access. [Preview operation](local-previews.md) |
| DEV | VPS routing starts disabled. A regular owner-controlled marker file enables both Traefik routers with ForwardAuth. Preview uses a separate scrypt password hash, an eight-hour signed host-only Secure cookie, and a persistent login throttle. The gate permits the login and a small set of static paths, including the sign-in fonts. Admin has its own sign-in. [Preview operation](vps-deployment.md#private-development-preview) |
| PROD | The canonical website and backend API are public over HTTPS. Private data and writes rely on application authorization. DEV and PROD select separate Compose projects, PostgreSQL, media and session volumes, and dotenvx configuration and key files. VPS PostgreSQL host bindings are loopback-only. [Routing and stores](vps-deployment.md) · [Configuration](configuration.md#configuration-sources) |

Isolation depends on distinct provisioned credentials and correct origins, private network aliases,
volume selection, and router settings. DEV and PROD frontend and backend containers share the VPS
Traefik network. The VPS and its Docker operators are trusted across both environments.

## Application entry points

| Entry point and untrusted input | Checked-in controls and review focus |
| --- | --- |
| Public pages and API, including path IDs, slugs, locales, filters, and media keys | FastAPI restricts public hikes and their media to published, non-private hikes and checks enabled locales where applicable. Replay metadata controls playback. The immutable private flag keeps the hike hidden even if that metadata is removed. Compare anonymous and authenticated responses, including nested data, counts, errors, old slugs, and media caches. [Public reads](architecture.md#public-reads) |
| Admin and Field pages, sign-in, and API proxy, including cookies, origin, path, query, and bodies | Next.js uses a throttled scrypt login and random eight-hour session tokens. SQLite stores token digests bound to the current password hash. Logout revokes the row. The cookie is host-only, HttpOnly, SameSite Strict, and Secure on VPS. The proxy checks the session and mutation origin, restricts methods and paths to the generated API contract, bounds bodies, adds the server-side bearer, and sends `no-store`. [Session checks](../frontend/src/admin/security.ts) · [Proxy](../frontend/src/app/api/admin/backend/%5B...path%5D/route.ts) |
| Direct FastAPI calls, including callers bypassing the frontend | The global dependency requires the environment bearer for mutations. Private reads require an explicit auth dependency or an authenticated viewer branch. Missing token configuration fails closed for protected operations. CORS controls cross-origin browser access. [API authentication](../backend/README.md#backend-write-authentication) |
| Photo and logo uploads, GPX, KML, route archives, and authored content | Photo processing bounds bytes and decoded dimensions, strips metadata from public derivatives, and serves originals via authenticated `no-store` reads. SVG logos use a static allowlist and a restrictive Content Security Policy. GPX and KML parsers reject document types and entity declarations. Route ZIP handling checks paths, member types, and expansion limits. Review how Markdown and URLs become HTML. [Photo contract](../backend/README.md#hike-photo-galleries) · [SVG validator](../backend/src/knut_vandrar_backend/media/svg_logo.py) · [Route ZIP reader](../backend/src/knut_vandrar_backend/tracks/import_zip.py) |
| Garmin observations, translation output, extension exports, and external browser resources | Garmin MapShare uses a fixed HTTPS origin, refuses redirects, and encrypts stored passwords with a separate Fernet key. Armed discovery publishes the hike immediately on the first eligible fix, including when no published area matches. Confirmed translation jobs send selected text and configuration to OpenAI, validate structured results, and bound retries. Garmin Connect and Plotaroute exports go through normal import validation. Browsers load external map data and, with PROD configuration, Umami. [Tracking recovery](tracking-recovery.md) · [Translation processing](../backend/README.md#translation-processing) · [Extensions](../tools/downloader-extensions.md) · [Analytics](analytics.md) |

### Location visibility and shared files

Selecting a trail template makes its stage coordinates public on a published location.
The public contract excludes private hike evidence, original files and editorial candidate links.
Area uploads are bounded JSON data. Validate coordinates, closed rings and topology before
replacement and again after optional simplification. Treat supplied filenames as display text.

Public image reads check visibility and the current source relationship, including hike privacy,
before resolving a digest. A known digest alone grants no read access. Direct uploads and cover
derivatives enter the matched media inventory. A linked photo shares its source references.
Removing an association retires independent translation work and selections in the transaction.
Previously cached or downloaded public images can outlive a withdrawal.

## Privileged operations and custody

- **Editor and workers.** The editor can publish or withdraw content, delete or replace records and
  files, configure Garmin, control tracking, and submit paid translations. Workers can change derived
  state and translations. Review publication transitions, ownership and revision checks, and recovery
  from interrupted or concurrent writes. [Write paths](architecture.md) · [Admin and Field](admin-ui.md)
- **Backup and recovery.** An operator with database, filesystem, or Docker access can see private
  data and bypass application visibility. Remote tools require an explicit SSH target. Restore
  verifies archive hashes and schema compatibility, reports missing or corrupt media, and stages the
  replacement database before cutover. Cutover requires confirmation. Media tools verify digests
  and protect in-flight and retained files. VPS cutover holds the deployment lock in the destination
  process and refuses connected clients. A durable maintenance hold excludes deployment and new
  cutovers if the launcher disconnects while a one-off helper survives. It stays in place during
  owner-managed recovery. DEV stops and can restart exact application containers. PROD maintenance
  is owner-managed. Loss of the connection or an uncertain transaction requires
  reconciliation before reopening. Cross-environment staging restricts public access and removes
  source credentials, access logs and queued paid work before switching. Failed staging may contain
  private source data. Eligible public map enrichment can resume in the destination. Same-environment
  recovery keeps history and credentials and verifies the staged Garmin credential with the deployment's
  key. Same-environment VPS recovery leaves services offline until the owner reconciles archived work. Resolve media
  warnings and retain the predecessor until recovery is verified. Service health and database
  verification are reported separately. Restore completion checks predecessor OIDs under the
  destination deployment lock after hold release. Retirement preserves connected or unresolved
  databases and their media protections. For Codex's restricted VPS access, see the
  [security policy](../SECURITY.md#security-invariants).
  [Backup and restore](database-backups.md) · [Media transfers](media-transfers.md)
- **GitHub and deployment.** PR code, metadata, actions, and artifacts cross the CI trust boundary.
  CI checks for private data, backups, and secrets. Deployment jobs restrict DEV to an eligible
  same-repository `dev` to `main` promotion and PROD to a validated `main` push. Reuse depends on
  strict branch rules, the owner merge, matching Git trees and GitHub's required check results.
  The read-only release check handles no deployment secrets or PR artifacts. Deployment checks the
  selected revision and SSH host key. The dev-sync workflow checks the promotion and uses an exact
  lease when rewriting `dev`. GitHub rules require pull requests and status checks on both protected
  branches, with a deployment rule on `main`. Owner-only merges are a repository rule. The app’s
  bypass scope, environment secret scoping, and key custody depend on owner-managed settings.
  The PROD deploy identity can temporarily deny public access through a fixed, owner-installed
  helper. Only the PROD identity may invoke it. The helper publishes a fixed local route template
  and releases an override only for its recorded deployment. It cannot change other routes or
  remove a planned maintenance window. The application preserves the restore lock and keeps the
  deployment hold in place after an unverified rollout. The owner provisions the separate identity
  and verifies readiness before clearing a retained hold after a recovery.
  [Workflows](../.github/workflows) · [GitHub setup](vps-deployment.md#github-setup)
- **Dependency alerts.** The opt-in `main` workflow reads Dependabot alerts with the built-in
  read-only token and writes finding details to Linear with a separate app secret. It mentions the
  owner only when creating a security ticket.
  Owner-managed team access and Linear notification settings determine who can read the findings.
  The workflow logs neither finding content nor Linear responses. A compromised Linear app
  credential can read team data and create or update issues and comments within its scopes.
  [Owner setup](dependency-maintenance.md#owner-setup-for-critical-alerts)
- **Python dependency submissions.** The trusted `main` submission job can write GitHub repository
  contents because the snapshot API requires that scope. It runs without a checkout and receives
  package metadata from a read-only dependency collection job in the same CI run. It submits only
  for the current `main` revision. Package names and versions are visible in CI and the dependency
  graph. Credential and source URLs stay outside those outputs.
  [Graph verification](dependency-maintenance.md#verify-the-submitted-python-graph)

## Residual risks

- Preview startup runs the selected branch's scripts and Compose configuration under the local
  account before Codex starts. A local branch is an operator trust decision. The launcher refuses
  remote-only ticket branches until they have been reviewed and made local. Keep production-derived
  seed data in previews for owner-trusted code and use synthetic fixtures for untrusted code.
  [Preview permissions and limits](local-previews.md#permissions-and-limits)
- Admin and Field use the same editor privilege. Loss of an admin session or the environment bearer
  can expose privileged data and writes. The shared login attempt budget can also delay the owner’s
  sign-in. Browsers can send host-only cookies across ports on the same LOCAL hostname. Managed
  previews select their own cookie name and validate it against their own session store. Verify
  independent sign-in and logout across concurrent previews and ordinary LOCAL development. The
  shared LOCAL password grants admin access to each LOCAL stack that uses it.
  [KV-53 LOCAL login requirements](https://linear.app/knutvandrar/issue/KV-53/explore-local-per-branch-preview-environments)
- Media decoders and archive parsers still consume resources. Third-party outages and incorrect
  observations can affect publishing, maps, or live progress. Published locations and cached media
  may persist in copies held by readers after withdrawal.
- A compromised host, release credential, or trusted action can undermine several controls at once.
  Source review establishes the checked-in behavior. Effective routing, credential separation,
  GitHub protections, provider retention, and recoverability depend on deployed settings and
  owner-operated verification.
