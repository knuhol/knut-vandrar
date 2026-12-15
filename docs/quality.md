# Verification and review

Install the runtimes from `.nvmrc` and `.python-version`, then run `make host-tools`. Run `make help` for individual commands or `make check` for formatting, lint, types, host tests, OpenAPI and private-data checks. The host checks use synthetic settings.

For agent work, exercise the changed application journey in a headless browser against the ticket's
[managed preview](local-previews.md#agent-workflow) and share its URL for owner acceptance. Use the
disposable checks below when a test needs specific fixtures, recovery stores, or a production build.

| Change | Check the affected behavior |
| --- | --- |
| API or visibility | Use `reader_client` and `editor_client` against the same fixture. Compare nested records, counts, ordering and status. Check the generated OpenAPI contract. |
| Persistence or migration | Exercise the native checks on a disposable migrated PostgreSQL instance with `make test-postgres`. Test interrupted work and recovery where applicable. |
| Frontend rendering | Verify responsive breakpoints, long localized text and keyboard focus in the managed preview. The owner reviews and accepts visual changes there. |
| Docker or recovery | Exercise the matching operation on disposable stores. CI checks the local stack, hot reload, configuration isolation and database/media recovery. |
| Extension archive | Build twice and compare the ZIPs. Exercise export and import with a synthetic route. [Extension guide](../tools/downloader-extensions.md) |

Use `make check BASE=<target-sha>` to include committed changes in the secret and backup checks. Run `make test-frontend`, `make test-backend` or `make test-tools` for one suite. Use `make test-postgres PYTEST_ARGS='-k import_edit_publish'` for a specific PostgreSQL case. `make check-all` uses the full backend run on disposable PostgreSQL and adds functional browser tests, image builds and extension packaging. Run local Docker checks only with permission. Use `make coverage` for local diagnosis and `make analyze-changes BASE=<target-sha>` when complexity or size needs closer review.

## Critical journeys

The Frontend job runs `make test-browser` against the checked-out commit using Chromium,
disposable production containers and synthetic data. To run it locally after `make host-tools`,
install Chromium with `node node_modules/playwright-core/cli.js install chromium` and use a local
Docker engine. Browser assertions cover interaction, layout, keyboard focus and access control.

- Import GPX and MapShare evidence, derive independent distance, elevation and stage results, and preserve manual corrections after updates or rejected replacements.
- Recover a Garmin poll after a failed read, retain unique fixes across retries, and finish a hike with the final bounded read.
- Edit and publish a hike in English, Swedish and Czech. Verify anonymous lists, filters, aliases, visibility and withdrawal as well as the editor's saved state.
- Upload and reorder gallery photos, check derivatives and private originals, and reopen the saved gallery as a reader.
- Reuse the local stack's persistent stores and restore a matching database and media snapshot. Exercise an interrupted cutover on disposable PostgreSQL.

Use Jest for editor and map interactions that need precise failure or input control. Use the production browser for navigation, localization, actual proxy writes and responsive behavior. Exercise extension review and downloads with synthetic provider responses, alongside the backend archive import checks and repeatable packaging.

Review the diff and trace a normal path and the affected failure through their callers. In the PR, record what changed, the meaningful checks and any gaps. Have another reviewer inspect changes that can affect access, persistence or deployment. The owner resolves product or design changes and merges application PRs. [Repository authority](../AGENTS.md#authority)

## Monitor a feature PR

Follow the [feature PR workflow](../AGENTS.md#feature-pr-follow-through) and its review limits.

1. Open a draft PR against `dev` after the relevant local verification, unless the owner explicitly
   requests acceptance before PR creation. Run `gh pr checks <PR> --watch` after opening the PR and
   after each push. Use `gh run view <run-id> --log-failed` to investigate failing Actions jobs.
2. When required CI passes on the current head, run `gh pr ready <PR>` if the PR is still a draft.
   Confirm `gh pr view <PR> --json isDraft --jq .isDraft` returns `false`. Review can proceed while
   owner acceptance is pending. Check for any new jobs or reviews after the transition.
3. Read the current head, review decision, review requests, reviews and comments with
   `gh pr view <PR> --json headRefOid,reviewDecision,reviewRequests,reviews,comments`.
   Check the Codex review summary, pending requests, and inline threads in the GitHub PR. To list
   inline comments from the CLI, use
   `gh api --paginate 'repos/{owner}/{repo}/pulls/<PR>/comments'`.
   Let configured automatic reviews start and complete. Never send a duplicate request for
   the same commit, or send one while that reviewer has a pending or running request. If the
   initial review is still missing after allowing the automatic trigger time to start, request
   the missing review once with `@codex review` or `@codex security review`, as appropriate.
   Use
   `gh event listen --resource <PR-URL> --event com.github.pull_request.review.submitted.v1 --timeout 1m`
   where available. Refresh the PR after a notification or timeout to catch new comments and
   edits to the review summary. Use `gh pr view` to check directly if event listening is unavailable.
4. Evaluate completed code and security reviews together. Validate actionable findings, batch
   fixes, run targeted regression tests and relevant checks, then push the verified changes
   together. Watch CI for the new head. After verifying each fix on the pushed branch, use
   GitHub's **Resolve conversation** action or the review-thread tool to close the addressed
   thread and confirm its resolution. Leave threads open while findings need work or an owner
   decision.
5. A new commit does not automatically require a new full review. Narrow corrections verified
   with targeted checks do not need discretionary re-review. Request a fresh review of the
   appropriate type only for substantial new implementation, changes to behavior or security
   boundaries beyond the previous review's scope, or required merge gates. Use any scheduled
   or completed automatic follow-up rather than requesting another. Normally limit discretionary
   reviews to the initial round and one substantive follow-up round; consult the owner before
   initiating another discretionary round. Never skip mandatory reviews or ignore valid findings.
6. Stop monitoring when required CI passes on the current head, applicable reviews are complete,
   and actionable findings and addressed threads have been dealt with. If a narrow correction
   did not need another full review, report the last reviewed commit and the targeted verification
   performed on the current head. Report unresolved blockers and pending owner acceptance or
   final human code review. Only the owner may merge.

Keep the active watch running when possible. If it must pause, record the PR URL, head, and what
is pending in the same thread. `codex queue --resume` can send an immediate follow-up to an idle
local session. For a scheduled follow-up, use the
[desktop app's existing-chat schedule](https://learn.chatgpt.com/docs/automations?surface=app#schedule-a-task-inside-a-chat)
with the local computer and app running. Before relying on it, confirm that a scheduled run
actually resumes that thread in the assigned worktree and can query GitHub with its unattended
permissions. Scope any follow-up to the PR. Stop when the CI and review workflow is complete, the PR
is closed, or an owner decision blocks further work. If no verified follow-up is available,
resume the same Codex session and continue from the recorded state.

## Verify a promotion PR

Feature PRs into `dev` follow the review and fix cycle above. For a same-repository `dev` → `main`
promotion, the [review exception](../AGENTS.md#promotion-prs) covers previously accepted changes.
Review any previously unreviewed changes in the promotion. Complete the required CI
and [release verification](vps-deployment.md#branch-behavior). GitHub's required
approvals still apply, and only the owner may merge.

The repository rules guide what Codex reviews. Automatic review triggers are managed separately in
[Codex code review settings](https://chatgpt.com/codex/cloud/settings/code-review). The
[published settings](https://learn.chatgpt.com/docs/third-party/github#enable-automatic-reviews)
describe repository and review-trigger controls. A `dev` → `main` branch-pair exclusion is
undocumented.
