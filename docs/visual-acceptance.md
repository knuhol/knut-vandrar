# Visual acceptance

## Review a feature PR

1. Wait for **Production visual comparison** and the other CI jobs. Fix any build, capture,
   browser, layout, keyboard focus, accessibility or integrity failure. Approval cannot waive one.
2. Open **Visual acceptance** in Actions. The inspection summary identifies the PR, base, head,
   tested merge and affected screens. Download that run's artifact. Compare matching files in
   `base/`, `candidate/` and `differences/`. Pink highlights changed pixels. For `fonts`, compare
   `baseFonts` and `candidateFonts` in `report.json` and inspect the font files and licenses in the PR.
   A changed font requires review even when every image is below the
   [existing threshold](browser-visual-baseline.md).
3. For intentional changes, the owner selects **Review deployments** for **visual-review** and
   approves. This records a decision and does not deploy to a VPS. The owner can do this for
   their own manual changes. Reject unexpected differences and fix the feature branch.
4. Wait for the **Visual acceptance** check from the configured App before squash-merging.
   A new head, base or tested merge needs fresh evidence. Clean comparisons and candidate-only
   browser runs pass the decision automatically. Labels, PR text and ordinary comments grant no
   approval.

CI uses the protected `dev` harness to [run production containers](browser-visual-baseline.md)
from each tested revision. The [verifier](../.github/workflows/visual-acceptance.yml)
runs from `main` after CI succeeds. It verifies the source workflow, live PR and test merge parents,
artifact digest and comparison mode. Inspection and release jobs independently decode each PNG pair
and remeasure the top, content and combined target regions. A mismatch with the capture manifests,
reported counts or highlighted image blocks the run. The publisher checks the current revisions and
CI attempt again and verifies the owner review for this run. Screenshots expire after 14 days.

The Actions token posts a compact Ed25519-signed receipt in the PR comment. Its hidden JSON records
the revisions, trees, CI and review runs, artifact digest, before and after hashes and the owner's
ID for reviewed changes. The separate App token publishes the required check on the tested merge.
The signature lets the release job verify the receipt without a signing secret or the original ZIP.
Keep the comments, including on clean PRs. No screenshot baseline is committed.

## Promote and deploy

[Release CI](vps-deployment.md#branch-behavior) still runs the browser and compares production
inputs. **Verify visual release** checks the live same-repository promotion and tree. On a
`main` push it locates the merged promotion for that exact result and checks the pre-release
revision and released tree. Both deployments depend on this check.

When the aggregate comparison flags changes, the verifier walks the original `dev` squashes
and checks the signed PR receipts against their head, base and tree transitions. For each
flagged screen or font set, the recorded hashes must connect the release's before and after
images or fonts and include an owner decision for that item. Candidate-only PRs add no rendering
step. Rebase can change commit IDs. The dev reset can also rebase later squashes, so the verifier
matches their original author, message and tree and checks both tree boundaries.

Feature comparisons keep testing widths around pending breakpoint changes relative to `main`.
Earlier features may predate a new width. Their receipts cannot advance that screen's hash.
The next captured image must match the preceding one or the release baseline exactly, and an
owner decision must cover the changed screen. A missing state at a tested width blocks release.

Valid changes need no second approval. Missing evidence, new aggregate differences and unexpected
output block deployment. The owner should investigate the first mismatching feature or state.
Use a corrective feature PR for a real regression. If a sequence of small changes first crosses
the threshold at release, restore the last released appearance in a feature PR and submit the
intended result together for review.

## Initial setup by the owner

1. Retain the KV-53 local development setup. No separate macOS account, GitHub identity or fork
   is required. This workflow guard verifies the GitHub identity that reviewed the run. It cannot
   distinguish the owner from a process acting with the owner's administrative GitHub credentials.
   The owner alone approves, administers protections and manages keys. Review untrusted PR code
   before running it. Keep signing keys and recovery material out of checkouts and agent access.
2. Create a private GitHub App installed only on this repository. Disable webhooks and grant only
   **Checks — Read and write** plus GitHub's mandatory metadata read access. Give it no ruleset
   bypass. Keep the promotion and synchronization credentials separate.
3. Create two environments restricted to branch `main` only. In **visual-review** set the owner as
   the sole required reviewer, leave **Prevent self-review** off, disable administrator bypass and
   add no secrets. In **visual-publisher** set no reviewers, add the App client ID as variable
   `VISUAL_APP_CLIENT_ID` and its private key as secret `VISUAL_APP_PRIVATE_KEY`.
4. Generate an independent signing key using OpenSSL 3 or newer on the owner's trusted machine.
   Use a new private directory outside the checkout, disable shell tracing and keep an encrypted
   backup. The example uses an authenticated owner CLI. Only the public key is a repository variable.

   ```sh
   umask 077
   openssl genpkey -algorithm ED25519 -out receipt.pem
   openssl pkey -in receipt.pem -pubout -out receipt.pub
   openssl base64 -A -in receipt.pub | gh variable set VISUAL_PUBLIC_KEYS --repo knuhol/knut-vandrar
   openssl base64 -A -in receipt.pem | gh secret set VISUAL_SIGNING_KEY --env visual-publisher --repo knuhol/knut-vandrar
   ```

## Bootstrap and test without merging the test branch

1. Pause unrelated merges. Finish any pending promotion and wait for `dev` synchronization.
   Update the workflow PR against that tip. Release the workflow alone under the existing rules,
   with no outstanding visual changes. Confirm **Verify visual release** passes in the promotion
   and on the `main` push. Wait for synchronization again. The acceptance workflow starts only
   after reaching the default branch. Recheck older open PRs against the new `dev`.
2. From the synchronized `dev`, open one disposable feature PR targeting `dev` with a documentation
   edit only. Expect the browser job, no owner prompt, a signed receipt and **Visual acceptance**
   from the dedicated App. Leave auto-merge off throughout.
3. Require **Visual acceptance** from that specific App on `dev` and **Verify visual release** from
   GitHub Actions on `main`. Retain strict updates, **Production visual comparison** on both branches,
   development deployment and **Deploy to VPS** on `main`, and the sync-only bypass on `dev`.
4. On the disposable branch add a visible change, such as an inset 12px colored border using
   `box-shadow` on `body` in `frontend/src/app/globals.css`. Check the merge is blocked. Inspect the
   three image sets and reject the review. Verify no successful App check for that merge. Change
   the color, push again, inspect and approve your own change. Verify the signed receipt and
   App check refer to the current revisions.
5. Revert the CSS on the branch and copy one existing WOFF2 file under another unused name in
   `frontend/public/fonts/`. Verify the previous approval no longer applies and that `fonts` alone
   prompts for review. Reject it. Remove the copy and temporarily force horizontal overflow on
   the public page. The browser check must fail without offering visual approval. Close the test
   PR without merging. Resume normal merges only after the expected results.

## Maintenance and recovery

- For a failed run or expired evidence, rerun **all jobs in CI** on the current PR. A partial retry
  may have no artifact for its attempt. Rerunning the publisher cannot authorize a different run.
  If the base moved, update the branch first.
- Changes to `.github/workflows/ci.yml` stop at inspection until the owner reviews the exact
  workflow. From a trusted checkout verify the tested file and set the repository variable
  `REVIEWED_CI_BLOB` to the output of `git rev-parse <tested-merge>:.github/workflows/ci.yml`.
  Rerun CI. Remove the variable when the file reaches `main` or the proposed change is abandoned.
- To rotate the App key, generate a second key on the same App, replace the environment secret,
  verify a new check and revoke the old key. Replacing the App also requires updating the client
  ID and the required check source. Keep merges paused until the replacement works.
- For planned signing rotation, add the new base64 public key to `VISUAL_PUBLIC_KEYS` on a separate
  line before switching the private secret. Keep previous public keys for outstanding releases.
  Test a fresh receipt. Retire the old private key. Never reuse the App key to sign receipts.
- If a key or owner session is compromised, stop merges and deployments, revoke affected access
  immediately and remove compromised verification keys. Inspect the rules, environment settings,
  workflow history and outstanding approvals. Re-establish trust and review affected work again.
  Recover lost comments from an intact backup by restoring the exact signed block as the owner
  on the original PR. A new signature cannot recreate a lost decision. If unverified work is
  already on `dev`, revert it via PR, release the restored rendering and resubmit for review.
  Keep required checks enabled throughout recovery.
