# Security policy

## Security invariants

- **Reserve visual decisions for the owner.** The owner reviews changed pixels and font files.
  Keep the receipt signing key and checks-only App key in the main-only publisher environment
  and owner-controlled backups. Under the KV-53 local trust model, GitHub enforces a workflow
  guard. It cannot distinguish the owner from software acting with the same administrative
  credentials. Agents have no approval or administrative authority.
  [Setup and rotation](docs/visual-acceptance.md)

- **Authorize on the server.** FastAPI owns authorization and publication. Preserve explicit
  authorization for private reads and bearer authentication for every API mutation. Check public
  results through nested records, counts, aliases, media URLs, and caches. Admin and Field depend on
  a valid Next.js session and an exact allowed origin for browser mutations. Keep the API credential
  on the server, scope proxy forwarding to known operations, and keep private responses out of
  shared caches. [Application boundaries](docs/threat-model.md#application-entry-points)
- **Keep environments separate.** LOCAL, DEV, and PROD use separate credentials, session stores,
  databases, and media. Managed previews share the LOCAL admin password and use distinct session
  stores, cookie names, API write tokens, PostgreSQL credentials, and media. Preserve the DEV
  routing gate on both web and API routers and its separate admin sign-in. Keep PostgreSQL on
  loopback. Treat `NEXT_PUBLIC_*`, logs, and build artifacts as
  disclosure surfaces. Only the owner approves committed ciphertext and readable deployment metadata.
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
