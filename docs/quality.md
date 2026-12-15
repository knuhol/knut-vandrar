# Verification and review

Install the runtimes from `.nvmrc` and `.python-version`, then run `make host-tools`. Run `make help` for individual commands or `make check` for formatting, lint, types, host tests, OpenAPI and private-data checks. The host checks use synthetic settings.

For agent work, exercise the changed application journey in a headless browser against the ticket's
[managed preview](local-previews.md#agent-workflow) and share its URL for owner acceptance. Use the
disposable checks below when a test needs specific fixtures, recovery stores, or a production build.

| Change | Check the affected behavior |
| --- | --- |
| API or visibility | Use `reader_client` and `editor_client` against the same fixture. Compare nested records, counts, ordering and status. Check the generated OpenAPI contract. |
| Persistence or migration | Exercise the native checks on a disposable migrated PostgreSQL instance with `make test-postgres`. Test interrupted work and recovery where applicable. |
| Frontend rendering | Use the [production comparison](browser-visual-baseline.md) with committed revisions. Verify responsive breakpoints, long localized text and keyboard focus on affected screens. |
| Docker or recovery | Exercise the matching operation on disposable stores. CI checks the local stack, hot reload, configuration isolation and database/media recovery. |
| Extension archive | Build twice and compare the ZIPs. Exercise export and import with a synthetic route. [Extension guide](../tools/downloader-extensions.md) |

Use `make check BASE=<target-sha>` to include committed changes in the secret and backup checks. Run `make test-frontend`, `make test-backend` or `make test-tools` for one suite. Use `make test-postgres PYTEST_ARGS='-k import_edit_publish'` for a specific PostgreSQL case. `make check-all` uses the full backend run on disposable PostgreSQL and adds the browser comparison, image builds and extension packaging. Run local Docker checks only with permission. Use `make coverage` for local diagnosis and `make analyze-changes BASE=<target-sha>` when complexity or size needs closer review.

## Critical journeys

- Import GPX and MapShare evidence, derive independent distance, elevation and stage results, and preserve manual corrections after updates or rejected replacements.
- Recover a Garmin poll after a failed read, retain unique fixes across retries, and finish a hike with the final bounded read.
- Edit and publish a hike in English, Swedish and Czech. Verify anonymous lists, filters, aliases, visibility and withdrawal as well as the editor's saved state.
- Upload and reorder gallery photos, check derivatives and private originals, and reopen the saved gallery as a reader.
- Reuse the local stack's persistent stores and restore a matching database and media snapshot. Exercise an interrupted cutover on disposable PostgreSQL.

Use Jest for editor and map interactions that need precise failure or input control. Use the production browser for navigation, localization, actual proxy writes and responsive behavior. Exercise extension review and downloads with synthetic provider responses, alongside the backend archive import checks and repeatable packaging.

Review the diff and trace a normal path and the affected failure through their callers. In the PR, record what changed, the meaningful checks and any gaps. Have another reviewer inspect changes that can affect access, persistence or deployment. The owner resolves product or design changes and merges application PRs. [Repository authority](../AGENTS.md#authority)

## Monitor a feature PR

1. Run `gh pr checks <PR> --watch` after opening the PR and after each push. Use
   `gh run view <run-id> --log-failed` to investigate failing Actions jobs.
2. When required CI passes on the current head, run `gh pr ready <PR>` if the PR is still a draft.
   Confirm `gh pr view <PR> --json isDraft --jq .isDraft` returns `false`. Review can proceed while
   owner acceptance is pending. Check for any new jobs or reviews after the transition.
3. Read the review decision, review requests, reviews and comments with
   `gh pr view <PR> --json reviewDecision,reviewRequests,reviews,comments`. Check inline threads in
   the GitHub PR. To list inline comments from the CLI, use
   `gh api --paginate 'repos/{owner}/{repo}/pulls/<PR>/comments'`. Keep checking until the Codex
   summary or posted review confirms completion on the current head, including security review
   when enabled. If the expected review is missing after a push, request it on the PR with
   `@codex review` or `@codex security review`. Use
   `gh event listen --resource <PR-URL> --event com.github.pull_request.review.submitted.v1 --timeout 1m`
   where available. Refresh the PR after a notification or timeout to catch new comments and
   edits to the review summary. Use `gh pr view` to check directly if event listening is unavailable.
4. Verify fixes in the worktree, push to the feature branch, and repeat for the current PR head.
   After verifying the fix on the pushed branch, use GitHub's **Resolve conversation** action or
   the review-thread tool to close the addressed thread. Confirm the thread shows as resolved.
   Leave threads open while their findings still need work or an owner decision.
5. Stop monitoring when required CI and Codex reviews are complete, addressed threads are closed,
   and actionable findings are resolved. Report any owner acceptance still pending before merge.

Keep the active watch running when possible. If it must pause, record the PR URL, head, and what
is pending in the same thread. `codex queue --resume` can send an immediate follow-up to an idle
local session. For a scheduled follow-up, use the
[desktop app's existing-chat schedule](https://learn.chatgpt.com/docs/automations?surface=app#schedule-a-task-inside-a-chat)
with the local computer and app running. Before relying on it, confirm that a scheduled run
actually resumes that thread in the assigned worktree and can query GitHub with its unattended
permissions. Scope any follow-up to the PR. Stop when the CI and review loop is complete, the PR
is closed, or an owner decision blocks further work. If no verified follow-up is available,
resume the same Codex session and continue from the recorded state.

## Verify a promotion PR

Feature PRs into `dev` follow the review and fix cycle above. For a same-repository `dev` → `main`
promotion, the [review exception](../AGENTS.md#promotion-prs) covers previously accepted changes.
Review any previously unreviewed changes in the promotion. Complete the required CI, visual
acceptance, and [release verification](vps-deployment.md#branch-behavior). GitHub's required
approvals still apply, and only the owner may merge.

The repository rules guide what Codex reviews. Automatic review triggers are managed separately in
[Codex code review settings](https://chatgpt.com/codex/cloud/settings/code-review). The
[published settings](https://learn.chatgpt.com/docs/third-party/github#enable-automatic-reviews)
describe repository and review-trigger controls. A `dev` → `main` branch-pair exclusion is
undocumented.
