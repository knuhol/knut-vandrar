# Verification and review

Install the [development tools](local-development.md#development-tools).
Run `make dev/lint` for formatting, lint, types, and the OpenAPI contract. Run
`make dev/test/quick` for isolated frontend, backend, and tooling tests. These checks use synthetic
settings.

For agent work, exercise the changed application journey in a headless browser against the ticket's
[managed preview](local-previews.md#agent-workflow) and share its URL for owner acceptance. Use the
disposable checks below when a test needs specific fixtures, recovery stores, or a production build.

| Change | Check the affected behavior |
| --- | --- |
| API or visibility | Use `reader_client` and `editor_client` against the same fixture. Compare nested records, counts, ordering and status. Check the generated OpenAPI contract. |
| Persistence or migration | Exercise the native checks on a disposable migrated PostgreSQL instance with `make .test-postgres`. Test interrupted work and recovery where applicable. |
| Frontend rendering | Verify responsive breakpoints, long localized text and keyboard focus in the managed preview. The owner reviews and accepts visual changes there. |
| Docker or recovery | Exercise the matching operation on disposable stores. CI checks the local stack, hot reload, configuration isolation and database/media recovery. |
| Extension archive | Build twice and compare the ZIPs. Exercise export and import with a synthetic route. [Extension guide](../tools/downloader-extensions.md) |

Run `make dev/test/all` for lint, frontend and tooling tests, the backend suite on disposable
PostgreSQL, browser journeys, private-data checks, production builds, and extension packaging.
The CI Docker job also verifies mounted reload, configuration isolation, and matched storage
recovery on its disposable runner. Run local Docker checks only with permission.

For a targeted check, use `make .test-postgres PYTEST_ARGS='-k import_edit_publish'`.
Use `make .check-security BASE=<target-sha>` to scan committed changes and `make .coverage` to
record backend and frontend coverage at a clean revision.

## Critical journeys

The Frontend job runs `make .test-browser` against the checked-out commit using Chromium,
disposable production containers and synthetic data. To run it locally after installing the development tools,
install Chromium with `node node_modules/playwright-core/cli.js install chromium` and use a local
Docker engine. Browser assertions cover interaction, layout, keyboard focus and access control.

- Import GPX and MapShare evidence, derive independent distance, elevation and stage results, and preserve manual corrections after updates or rejected replacements.
- Recover a Garmin poll after a failed read, retain unique fixes across retries, and finish a hike with the final bounded read.
- Edit and publish a hike in English, Swedish and Czech. Verify anonymous lists, filters, aliases, visibility and withdrawal as well as the editor's saved state.
- Upload and reorder gallery photos, check derivatives and private originals, and reopen the saved gallery as a reader.
- Reuse the local stack's persistent stores and restore a matching database and media snapshot. Exercise an interrupted cutover on disposable PostgreSQL.

Use Jest for editor and map interactions that need precise failure or input control. Use the production browser for navigation, localization, actual proxy writes and responsive behavior. Exercise extension review and downloads with synthetic provider responses, alongside the backend archive import checks and repeatable packaging.

Review the diff and trace a normal path and the affected failure through their callers. In the PR,
record what changed, the meaningful checks and any gaps. Have another reviewer inspect changes
that can affect access, persistence or deployment. The [routed local reviewers](agent-reviews.md) fulfill
this requirement for agent-led PRs. The owner resolves product or design changes and merges application PRs.
[Repository authority](../AGENTS.md#authority)

## Verify and hand off a feature PR

Follow the [agent-led feature PR workflow](../AGENTS.md#agent-led-feature-prs). CI runs on draft
PRs when they open, reopen, change head or are edited (including a base change). A new run
supersedes earlier runs for the same feature PR. Marking it ready does not trigger another run.

1. Use `gh pr checks <PR> --required --watch` to monitor required checks and
   `gh run view <run-id> --log-failed` to investigate failures. After any push, confirm the new
   head with `gh pr view <PR> --json headRefOid`. Match its results against every check required
   by the base branch. Treat any missing or expected check as pending.
2. After owner acceptance, independent review, and green required CI on the current head, run
   `gh pr ready <PR>` and confirm `gh pr view <PR> --json isDraft --jq .isDraft` returns `false`.
   Summarize the last reviewed revision, any targeted checks on later fixes, and current-head CI.
   End the session's work on the PR until the owner asks you to address feedback.

On owner-requested follow-up, verify the fixes on the pushed branch before resolving addressed
GitHub conversations. Keep unresolved threads open and report any owner decisions still needed.

## Verify a promotion PR

For a same-repository `dev` → `main` promotion, the
[review exception](../AGENTS.md#promotion-prs) covers previously accepted changes. Review any
previously unreviewed changes. Complete the required CI and
[release verification](vps-deployment.md#branch-behavior). GitHub's required approvals still
apply, and only the owner may merge.

Check **Verify release** and **Deploy to VPS** on the current promotion. Frontend, Backend and
Docker build and health can be skipped together when CI verifies the owner-merged source.
Otherwise all three must succeed before deployment. See [branch behavior](vps-deployment.md#branch-behavior).

## Manual GitHub Codex reviews

The owner can request an optional GitHub review by commenting `@codex review` or
`@codex security review` on a PR. To switch off automatic requests, open
[Codex code review settings](https://chatgpt.com/settings/code-review) and select
**knuhol/knut-vandrar**. Turn off **Automatic review** under **Review code** and
**Auto security review** under **Review security vulnerabilities**, if available. If the repository
follows **Personal preferences** for automatic code reviews, set the repository override to off.
Keep the repository connected for manual reviews. [Codex GitHub review guide](https://learn.chatgpt.com/docs/third-party/github)

## Editorial API verification

Exercise the mounted editorial API and management proxy on disposable fixtures. Check independent Hikes and Locations grants, current publication state, protected metadata, ownership, cross-deployment copies, expiry and revocation. Exercise Manual and Automatic targets on text and photos. Verify linked photo edits leave the hike unchanged. Check cancellation, selected publication and atomic withdrawal from Admin. Use PostgreSQL for concurrent publication and write checks. Verify exact-receipt reconciliation after an interrupted response and check duplicate media, access-log filtering and the Read checkbox transitions. Use the applicable installed delivery skill and curl with disposable preview content for owner acceptance. For location research, check that an ordinary edit triggers no research, a research request stops at the preview, and only separately approved fields are delivered and verified. [Client integration](../tools/editorial/README.md)
