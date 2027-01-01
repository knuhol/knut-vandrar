# VPS maintenance

The [routine reminder workflow](dependency-maintenance.md#routine-reminder-scheduling) checks the
**VPS maintenance** ticket on the first day of each month in Europe/Stockholm. It creates an unassigned
Todo with **Tech/Infra** and **Maintenance** only and links this runbook when the VPS's previous
reminder has progressed or there is no predecessor. Follow the
[recovery and manual fallback](dependency-maintenance.md#recover-a-missed-reminder) if needed.

The owner runs every VPS command and makes all decisions. To work through this runbook in a fresh
ChatGPT conversation, share this file and the applicable sections of the [VPS deployment guide](vps-deployment.md)
and [matched backup guide](database-backups.md). Start with GPT-6.2 / High if available. Ask for one
checkpoint at a time, beginning with read-only checks. Share versions, counts, service states and
redacted errors. Keep credentials, raw configuration, private paths, backups and private hike data
out of chat and Linear. The existing restricted Codex credential and permissions remain as defined
in [repository authority](../AGENTS.md#restricted-vps-access).

## 1. Confirm the window and current state

- Record the date, selected environment, running application revision and maintenance window.
  Check for a live or imminent expedition, active tracking, editorial writes, translation jobs and
  pending releases. Defer discretionary disruptive work immediately before or during a live
  expedition. Assess urgent security exceptions individually.
- Discover the installed Ubuntu release, running kernel, Docker Engine and Compose versions, and
  the running Traefik and project image versions. Check their package sources and pending changes
  against current official Ubuntu, Docker and Traefik guidance. Use project-specific Compose
  projects and routing from the [deployment guide](vps-deployment.md). Use read-only summaries such
  as `lsb_release -ds`, `uname -r`, `docker version`, `docker compose version`, `df -h` and `df -i`.
- Check free space and inodes, host memory, restart loops, unhealthy services and current backup
  evidence. Record baseline public HTTPS, redirects, API health, recent tracking state when
  relevant and private DEV routing if enabled. Confirm the owner can reach the provider console
  before work that could affect network or SSH access.
- Briefly check other owner-listed host services for health, pending security updates and backup
  status. Include self-hosted Umami if it is on this host. Track any unrelated maintenance
  separately.

## 2. Review updates and confirm recovery

1. Review the current package candidates, provenance and expected restarts. On Ubuntu, refresh
   package metadata when ready and review `apt list --upgradable` and an `apt-get -s upgrade`
   simulation before approving changes. Stop on unexpected removals or repository changes, a
   major version transition, insufficient space, or an unexplained service failure. Plan major
   Ubuntu, Docker, Traefik, PostgreSQL or other disruptive upgrades separately using current
   vendor guidance.
2. Before changes that could disrupt project stores or services, verify a recoverable matched
   database and media set, the corresponding revision and the owner's access to the matching
   configuration and keys. Verify manifests and checksums and retain the working predecessor.
   Confirm the actual recovery steps and allowable downtime. Use the existing
   [backup and recovery procedure](database-backups.md) and its database-generation rules.
3. Record the intended changes, affected services, acceptable downtime, recovery point and explicit
   stop conditions. Proceed only after the owner confirms them.

## 3. Apply and verify one change at a time

1. Apply the reviewed routine package changes. Review restart requests as they occur. Plan any
   project service restart using the existing Compose setup and confirm the target environment,
   volume names and expected impact first. Work in a testable order with DEV first when applicable.
   Preserve data volumes, backup protections and the configured DEV routing gate.
2. Check Ubuntu's reboot-required signal and vendor guidance. Reboot only in the approved window
   after verifying recovery and console access. After reconnecting, confirm the expected kernel,
   host and Docker health, and project services against the baseline.
3. Confirm public HTTPS and canonical redirects, application and API health, representative media,
   and the private DEV gate if enabled. Verify relevant worker and tracking freshness and check for
   repeated errors. If verification fails or the resulting state is uncertain, stop, keep recovery
   material intact and determine which revision and stores are active before retrying. The owner
   decides whether to roll back using the matched recovery procedure.

At each checkpoint record the step, environment, nonsecret result and decision to proceed, defer
or stop. At the end, record versions changed, verified checks, backup verification date, any
service interruption, deferrals and follow-up. Store private evidence under the owner's existing
backup and operations arrangements.
