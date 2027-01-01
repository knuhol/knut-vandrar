# Repository dependency maintenance

## Routine reminder scheduling

After owner activation, the **Routine maintenance reminders** GitHub Actions workflow runs on
`main` on the first of each month at 08:17 Europe/Stockholm, including daylight saving time
changes. It reconciles **Repository dependency maintenance** and [**VPS maintenance**](vps-maintenance.md)
monthly and **Public-facing maintenance** in January, April, July and October. January 2027 was
created manually and is included in the reminder history.

Each reminder follows its own history. If the cycle already has a ticket, or its latest
predecessor remains untouched in Todo, the workflow skips that reminder. It leaves existing issues
as they are. Routine reminders start unassigned in Todo with **Tech/Infra** and **Maintenance**
only, with no mentions or direct notifications. Start work manually.

### Recover a missed reminder

- For a missed or failed run, use **Run workflow** on `main` and enter the original cycle start
  month as `YYYY-MM`. Use January, April, July or October to replay the corresponding quarterly
  reminder. Recovery skips cycles that already have a reminder or have been superseded by a
  newer one. A scheduled run that starts after the first Stockholm day skips, and using
  **Re-run jobs** on a scheduled run also skips.
- If the workflow is unavailable or paused, wait for any active run to finish. Check Linear for
  the target cycle and apply the same predecessor rule. For manual creation use
  `Repository dependency maintenance — Month YYYY`, `VPS maintenance — Month YYYY`, or
  `Public-facing maintenance — QN YYYY`, with English month names. Link the applicable runbook
  or checklist and omit mentions. Keep these titles so the workflow can recognize manual tickets.
- After an ambiguous create failure, check Linear before doing anything manually. Replaying
  through the workflow uses the same issue ID, even if the original response was lost.

### Activate routine reminders

The workflow uses the existing `main`-restricted `dependency-security` environment and its Linear
app, team, Todo, Tech/Infra and Maintenance settings. It requests `read,issues:create` only.
Both workflows use the same GitHub Actions queue because Linear replaces app tokens when
the requested scopes change. The queue protects active and pending runs during normal operation.
In an owner-approved test team or workspace, check that the app can create with a supplied issue ID,
replay safely, and produce an unassigned Todo with exactly two labels. Check that applicable Linear
team rules, subscriptions and integrations leave these reminders silent and launch no work.
After accepting the change and merging it to `main`, set the repository variable
`MAINTENANCE_REMINDERS_ENABLED` to `true`. Unset it to pause reminder creation.

## Quarterly public-facing maintenance

The [routine reminder schedule](#routine-reminder-scheduling) links this checklist in the
quarterly **Public-facing maintenance** ticket.

- Review and refresh the fallback Open Graph images.
- Review and refresh the public-facing showcase.

The ticket serves as a reminder. Agents may work on the showcase only when explicitly assigned
by the owner, as required by [repository authority](../AGENTS.md#authority).

## Assess and update

Open the ticket manually in native Codex Desktop. Use one managed preview and follow the
[preview workflow](local-previews.md#agent-workflow). Record the baseline revision and derive the
cycle's inventory from the files that control installs and builds.

| Area | Where to check |
| --- | --- |
| npm packages and frontend tools | Root and frontend `package.json` and `package-lock.json`. Update both lockfiles for frontend dependency changes. Playwright also selects the test Chromium build. |
| Python packages and tools | `backend/requirements.txt`, `backend/constraints.txt` and `backend/pyproject.toml`, including runtime, build and development dependencies. |
| Runtimes and container images | `.nvmrc`, `.python-version`, both Dockerfiles and Compose files, including PostgreSQL and base-image OS packages. Record the platform and resolved image digest when comparing image builds. |
| Workflows and standalone tools | `.github/workflows/` and the dotenvx and Gitleaks version and checksum pairs in `scripts/bootstrap_tool.py`. The hosted runner image also changes upstream. |
| Browser downloader extensions | Garmin Connect and Plotaroute manifests, shared code and bundled assets. Follow the [extension build and import checks](../tools/downloader-extensions.md) when affected. |

Review all open Dependabot alerts. Check the actual default-branch dependency graph against the
npm lockfiles, installed Python runtime and development sets, and semver-tagged Actions. Review
vendor security advisories manually for gaps, including constraints or tools missing from the
Python graph, Node and Python runtimes, PostgreSQL, container images and OS packages, downloaded
executables, test Chromium and runner tooling. Record coverage gaps and the sources checked.
Dependabot is the sole automated vulnerability source for this project.

## Verify the submitted Python graph

The native Python graph job reported the direct requirements but omitted resolved transitives.
The existing CI records pip's actual production Docker install and backend development install
separately. For source builds it retains pip's isolated environments long enough to read their
installed package metadata. The capture uses pip's current build-environment layout. If an install
uses source and its combined build set is empty, the check fails. This guard cannot identify a
missing individual build environment when the install captured others. Check the build evidence
when upgrading pip. The build set includes tools fetched when a dependency builds from source.
The editable project and vendored copies are outside the submitted PyPI package sets. Pip's
editable-install report does not distinguish the project's direct dependencies from transitives,
so unknown relationships are left unspecified. Capture covers the Linux CI runner and production
image platform built by the current CI run.

After the owner releases the change to `main`, confirm **Submit resolved Python dependencies**
succeeded for that commit. Export the GitHub dependency graph SBOM and compare its versioned
PyPI entries against the production, development and isolated build evidence from that run.
Compare exact package-version pairs, including different versions of the same package in distinct
environments. Confirm the graph still contains both npm lockfiles and the external GitHub Actions
references. If a pair is missing, record its scope and check the submission before treating it as
monitored. The submission job holds the only new `contents: write` grant and runs only on a push
to this repository's `main`. A separate read-only job collects both reports on that push,
independently of deployment. Feature PRs exercise report generation without submitting it.

Read release notes and assess transitive changes, runtime and platform compatibility, and data or
migration risks. Group compatible routine changes into coherent commits. Rebuild pins, lockfiles
and checksums from trusted sources. Treat significant or breaking upgrades as separate work. For
major upgrades worth pursuing, search Linear for matching work, then link it or propose a ticket
with current and target versions, scope, benefits, risks, urgency and prerequisites. Revisit past
deferrals. The owner chooses which proposals to open or proceed with.

## Verify and hand off

1. Establish clean installs from the exact pins and lockfiles. Run `make dev/test/quick` while
   iterating and `make dev/test/all` for the final pass. Use the existing [verification guide](quality.md)
   for CI, native PostgreSQL, browser and container health checks. Use disposable fixtures for checks
   that need separate data. Keep test expectations and engineering checks intact.
2. Compare affected journeys against the baseline using an isolated headless browser profile.
   Capture before and after visuals for affected rendering. Measure material performance changes
   against the same fixture and conditions. When extensions change, verify reproducible packages
   and a synthetic export/import. Recheck advisories against the updated versions and note any
   remaining findings or coverage limits.
3. Share the preview URL and a report with changed versions, risks, checks and limitations,
   baseline comparisons, security findings, deferred upgrades and exact owner-review items.
   Obtain explicit functional acceptance for the monthly batch before opening its feature PR into
   `dev`. Follow the [review and CI handoff](quality.md#verify-and-hand-off-a-feature-pr), including
   independent review and renewed acceptance for material changes. The owner merges and deploys.
   Keep the preview through review and merge, then follow the existing approved cleanup process.

Handle critical security remediation on its own schedule with the same acceptance, review and CI
checks. The owner assesses urgency and any exceptions for actively exploited findings below
Critical. Avoid discretionary production releases or disruptive VPS maintenance just before or
throughout a live expedition.

## Model recommendations

| Work | Initial recommendation |
| --- | --- |
| Monthly repository implementation and ordinary Codex work | GPT-6.2 Sol / High |
| Independent PR review | Astra / High |
| Critical security remediation | Astra / High or Extra High, according to complexity |
| Separately approved major upgrades | Astra / Extra High |

Select manually. In each monthly report, check supported models and reasoning levels against
current official guidance and the installed client where appropriate. Record the actual selection
when available. Use observed quality, latency and allowance or cost to recommend keeping or
changing the defaults. Report unavailable selections and get owner approval before changing the
recommendations. Alert reconciliation and preview housekeeping are deterministic.

## Owner setup for critical alerts

Complete these steps only after approving the setup. The workflow is inactive by default.

1. In GitHub repository security settings, verify the dependency graph and enable Dependabot
   alerts. Leave version-update and automated security PRs disabled. Check the graph against the
   installs described above. Keep lower severities in the monthly review. If immediate Dependabot
   messages would duplicate or broaden the alert channel, disable them in personal notification
   settings while leaving the repository alerts enabled.
2. Use the private Linear OAuth app `Knut vandrar Security` with client credentials enabled and
   webhooks disabled. Restrict its team access to Knut vandrar and use
   `read,issues:create,comments:create`. Check that team rules preserve Todo and leave alerts
   unassigned. Use an owner profile URL copied from Linear for the mention. Keep the app identity
   when rotating credentials so it can recognize existing tickets.
3. Use the `dependency-security` GitHub environment, restricted to `main`, with no required
   reviewers or wait timer. Its secrets are `LINEAR_CLIENT_ID` and `LINEAR_CLIENT_SECRET`. Its
   variables are `LINEAR_TEAM_ID`, `LINEAR_TODO_ID`, `LINEAR_TECH_INFRA_LABEL_ID`,
   `LINEAR_MAINTENANCE_LABEL_ID`, `LINEAR_SECURITY_LABEL_ID` and `LINEAR_OWNER_PROFILE_URL`. Use
   the UUIDs of active, assignable labels available to the team. **Maintenance** and **Security**
   must be team labels. Keep the required labels out of single-select groups so applying one
   cannot replace another label. Keep the repository variable `DEPENDENCY_SECURITY_ENABLED` unset
   during setup. The workflow uses the built-in token with Dependabot alerts read access.
4. Before activation, use the app credential in an owner-approved test team or workspace with
   synthetic content. In one execution, supply two new critical findings and verify that the
   issue description mentions the owner once and the consolidation comment has no mention.
   Confirm receipt of one native Linear email. Confirm both records are attributed to the app,
   and that the issue starts in Todo without assignment and carries **Tech/Infra**,
   **Maintenance** and **Security**. Add an owner label and remove **Security** from the test Todo.
   Verify that the next distinct finding restores **Security**, preserves the owner label, and
   adds a comment to the existing Todo without a mention or an additional email.
   Check that notifications open the right issue and the desired channel is enabled. Read both
   records back through the Linear API, confirm the alert ID lines survive, and replay the same
   synthetic IDs to check that no additional issue, comment or notification is created. Keep test
   credentials private and separate from the live workflow configuration. Linear controls
   delivery according to personal settings.
5. After verification and approval, set repository variable `DEPENDENCY_SECURITY_ENABLED` to
   `true`. The workflow runs daily at 07:23 UTC on `main`. It reconciles current open critical
   alerts, including those already open at activation. The owner may rerun it from GitHub Actions
   after resolving a failure. Unset the variable to pause writes. A repository with no activity
   for 60 days can have its scheduled workflows disabled by GitHub.

The first new critical alert goes into an Urgent Todo with **Tech/Infra**, **Maintenance** and
**Security**. The workflow validates all three labels before any Linear write. When appending to
an eligible Todo, it adds any missing required labels and preserves owner-applied labels. The
workflow mentions the owner once in the new issue description. Additional findings are recorded
as separate comments without mentions, including within the same execution. Previously reported
and noncritical findings send no direct notifications. GitHub serializes the runs. Preserve the
automation title, issue description and finding comments, including in archived tickets, so old
alert IDs stay recognizable. The owner moves the issue and decides what to fix. Avoid moving it during a run
because Linear cannot make the final status check and comment atomic. Review exact affected pins
and exposure using the private Dependabot link. The workflow records the manifest requirement,
advisory range and known fixed version where available. Finding details stay out of public Actions
logs and artifacts.

After releasing a notification change, coordinate verification with the owner. Replay existing
findings to confirm that the workflow adds nothing. Use genuine new findings to verify one email
at creation and silence on consolidation, and record the results in KV-65 before closing it.
