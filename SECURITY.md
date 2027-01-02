# Security policy

## Security invariants

- **Authorize on the server.** FastAPI owns authorization and publication. Preserve explicit
  authorization for private reads and bearer authentication for every API mutation. Check public
  results through nested records, counts, aliases, media URLs, and caches. Admin and Field depend on
  a valid Next.js session and an exact allowed origin for browser mutations. Keep the API credential
  on the server, scope proxy forwarding to known operations, and keep private responses out of
  shared caches. [Application boundaries](docs/threat-model.md#application-entry-points)
- **Protect hike privacy.** Public hike and media reads require a published, non-private hike
  and an enabled locale where applicable. Only replay creation sets the immutable private flag.
  Removing replay metadata must never expose the hike. Treat arming Garmin discovery as
  authorization to publish on the first eligible fix, even without a matching published area.
  [Tracking operations](docs/tracking-recovery.md)
- **Protect location drafts and shared media.** Require Admin authentication for draft preview,
  availability, hidden candidates and originals. Verify the current linked hike, publication,
  privacy and photo visibility on public image reads. Selecting a trail template authorizes public
  map coordinates on that published location. [Location boundaries](docs/threat-model.md#location-visibility-and-shared-files)
- **Keep environments separate.** LOCAL, DEV, and PROD use separate credentials, session stores,
  databases, and media. Managed previews share the LOCAL admin password and use distinct session
  stores, cookie names, API write tokens, PostgreSQL credentials, and media. Preserve the DEV
  routing gate on both web and API routers and its separate admin sign-in. Keep PostgreSQL on
  loopback. Treat `NEXT_PUBLIC_*`, logs, and build artifacts as
  disclosure surfaces. Agents may prepare tracked deployment configuration using existing public
  keys. The owner controls merges, deployments, credential and key rotation, private key access,
  and VPS configuration.
  [Configuration](docs/configuration.md) · [VPS deployment](docs/vps-deployment.md)
- **Protect original data and validate input.** Keep original photos, unpublished tracking evidence,
  snapshots, and recovery keys private. Preserve type, size, path, parsing, and rendering safeguards
  for uploads and provider data. Use synthetic fixtures or owner-approved extracts sanitized of
  secrets and private content. For destructive operations, verify the target, database generation,
  and matched database, media, revision, and keys. Follow the documented dry run, confirmation, and
  rollback steps where applicable.
  [Backup and restore](docs/database-backups.md) · [Media transfers](docs/media-transfers.md)
- **Trust preview code before loading private data.** Managed previews run owner-trusted branch
  code. The launcher leaves remote-only ticket branches for local review before checkout. Use
  synthetic fixtures and a separate environment for untrusted code.
  [Preview permissions and limits](docs/local-previews.md#permissions-and-limits)
- **Keep privileged operations in the approved workflow.** Review authority covers the repository
  and authorized test data. Codex has standing authorization through `knut-1-vps-codex` for the
  read-only diagnostics and allowlisted production-only matched database and media exports defined
  in KV-53. Unrestricted VPS access, deployments, restores, configuration changes, and all other
  VPS operations remain owner-only. Operate the authorized ticket preview for application
  verification. Docker checks outside an authorized preview require permission. Review changes to
  CI events, inputs, token scopes, credentials, artifacts, and release scripts as changes to
  deployment authority. Only the owner merges into `dev` and `main`.
  [KV-53 owner-approved requirements](https://linear.app/knutvandrar/issue/KV-53/explore-local-per-branch-preview-environments) ·
  [Repository authority](AGENTS.md#authority) · [Release workflow](docs/vps-deployment.md#branch-behavior)
- **Restrict authority over the production deployment hold.** The owner verifies the production
  SSH identity and grants only the fixed Traefik deployment helper to that identity. Keep the helper,
  route template and state owner-controlled. A shared DEV and PROD Unix identity cannot receive the
  grant. The helper manages one deployment-owned override. Planned maintenance and recovery remain
  owner-controlled. [Production deployment page](docs/vps-deployment.md#production-deployment-page)
- **Keep dependency findings private.** Use the dedicated Linear app and a `main`-restricted GitHub
  environment for critical Dependabot notices. Review app scopes and team access before enabling
  the workflow. Keep credentials and finding details out of public workflow output.
  [Owner setup](docs/dependency-maintenance.md#owner-setup-for-critical-alerts)
- **Limit dependency graph writes.** Only the trusted `main` submission job gets the content-write
  grant for Python snapshots. It consumes resolved package versions from read-only CI jobs and
  uploads dependency metadata to GitHub. [Graph verification](docs/dependency-maintenance.md#verify-the-submitted-python-graph)

## Editorial API credentials

The versioned editorial API authenticates dedicated deployment-bound credentials. The owner issues or revokes them in the admin UI. A draft or published write grant requires Read for the same entity. Hikes and Locations grants are independent. Each mutation rechecks the credential and the target's current publication state under locks held through commit. Editorial credentials cannot create, delete or publish hikes or locations, change translation policies or write Automatic translation targets. Inherited gallery edits affect only the location copy. Draft and private hike images require Read hikes. The human management proxy adds a separate server-only proof after its session and origin checks. Keep each bearer in its environment’s private curl configuration. Codex can read that file. Deployment keys remain server-side. [Editorial API and client](tools/editorial/README.md)

## Database restore custody

Keep database archives and failed cross-environment staging copies under source-level custody.
The restore restricts public access before loading staging and sanitizes source credentials,
access records and pending provider transactions before activating a cross-environment copy.
Same-environment recovery keeps those records and requires owner reconciliation of revocations,
receipts, queued work and tracking before reopening. A durable VPS restore hold blocks automatic
deployment and further cutover while owner recovery is pending. Keep writers offline when the
active database identity or service health is uncertain. [Restore and cutover](docs/database-backups.md#restore-and-cutover)

VPS restore completion retires eligible predecessors under the destination deployment lock after
verification and hold release. Keep unresolved copies for owner reconciliation.
[VPS predecessor retention](docs/database-backups.md#automatic-vps-predecessor-retention)

## Reviewing changes

Check which identity, environment, and entry point can reach the changed behavior. Follow the data
through validation, authorization, persistence, rendering, and failure or retry as applicable. Report
concrete impact and relevant preconditions with a file and line. Label unverified assumptions. Prefer
the smallest fix that preserves the boundary and that the maintainer can verify and operate. Run
write and recovery checks on disposable stores. [Verification guide](docs/quality.md)

PRs that materially change access, data visibility or custody, environment isolation, external data
flows, or release authority must update the relevant parts of this policy, the
[threat model](docs/threat-model.md), and the affected operating guides in the same PR.

## Reporting a vulnerability

Report suspected vulnerabilities privately to the repository owner. Use GitHub’s private report form
if available, or send a private message to the published Knut vandrar account to arrange a secure
handoff. Include the affected revision and environment, conditions needed to reach the issue, impact,
and the smallest sanitized evidence that demonstrates it. Keep credentials, private records, exact
private locations, and sensitive reproduction details out of public issues, PRs, and tool output.
Coordinate disclosure with the owner.
[GitHub advisories](https://github.com/knuhol/knut-vandrar/security/advisories) · [Knut vandrar contact](https://www.instagram.com/knutvandrar/)
