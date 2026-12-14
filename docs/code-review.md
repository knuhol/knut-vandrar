# Code review

Start each review with the target branch, base and head commit IDs, the intended behavior, and the most consequential failure a user or operator could experience. Review the diff against the target, including tests and workflow changes. Run or inspect the checks that would detect that failure.

| Change | Independent review | Owner involvement |
|---|---|---|
| Local and reversible, such as a test fixture or documentation link | Inspect the actual change and its callers. Check the focused tests or example. | An independent reviewer can clear an internal PR when all applicable checks pass. |
| Cross-component, with established behavior, such as a reader refactor or a styling migration | Trace producers and consumers. Reproduce at least one affected path and compare before/after behavior, including a failure or boundary case. | Escalate a changed shared contract, new architectural decision or material visual difference. Otherwise the independent review can clear an internal PR. |
| High consequence, such as persistence, data conversion, authorization, workflow permissions, deployment or changed product rules | Inspect the affected boundary, negative controls and recovery path. Independently verify consequential corrections against the revised head. | Obtain a focused owner decision on the reviewed revision before internal merge. Include exact locations, consequences, alternatives and evidence. |

Use the highest applicable tier. Flag an unapproved dependency, change to approved design or engineering standards, material uncertainty, and unresolved reviewer disagreement. The author and anyone who implemented the change cannot supply its independent review. An independent agent may review a change locally. Record the reviewer, exact commit and outcome in the PR and the issue’s evidence register when one exists.

### Evidence for merging

- Identify the issue, PR base and head, applicable requirements, risk tier and any owner-attention item.
- Link the checks on the actual revision. Record what passed, what was skipped and why. Include safe before/after evidence for behavior, performance or presentation where those outcomes matter.
- Resolve each blocking finding and link its correction. Refresh the diff and applicable checks after a rebase, conflict resolution or new commit. A material change requires renewed independent review and any affected owner approval.
- Squash an authorized internal PR into its designated feature branch only after the checks, independent review and any required owner decision pass. Verify the resulting commit and update the register. A passing test run alone cannot authorize a merge.

### Independent readability review

Use the [same standard as the author](engineering-checks.md#readability). Start
with a short scan. Can you identify the input, ordinary path, key decisions
and failure or recovery without reconstructing a dense expression? Trace one
real caller through its supporting modules. Check the owner of mutable state,
side effects and cleanup. Read the resulting source alongside the diff. Explain
one point that makes the change easy or difficult to follow. Require revision
when a helper hides complexity or its name obscures behavior.

Use [the structural report](quality.md#structural-review) to document every
required disposition and review policy changes explicitly. Check suppression
scope and retirement conditions, negative controls and the effective rules
before accepting an updated policy digest. Never use a metric alone to
require splitting a cohesive operation. Verify the decision file against
the PR record and run the preflight before an internal squash.

### Branch and environment authority

Ordinary feature branches start from current `origin/dev`. For an approved coordinated transformation, internal branches start from its dedicated integration branch and target that branch in their PRs. The owner personally handles every application merge into `dev` and `main`. The agreed merge methods are squash for feature integration and rebase-and-merge for release promotion.

Changes to release branches can trigger deployment automation. An internal PR and its test jobs must use disposable resources and run without a deployment environment or deployment secrets. Agents cannot deploy, connect to the VPS, access production credentials, bypass gates or rewrite shared history.

The owner verifies the effective branch rules, environment restrictions and credential scopes before relying on them. GitHub treats actions taken with the same account and credentials as the same actor. Keep owner-only credentials outside agent access and record any limits on enforcement in the review evidence.
