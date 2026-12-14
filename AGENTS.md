# Working in this repository

Start with the [developer guide](docs/README.md), [engineering standard](docs/engineering-checks.md)
and any instructions scoped to the files you touch. They apply to implementation
and review, including tests and supporting tools. Identify the owning rule,
callers and most consequential failure. Inspect existing work with Git and `rg`.
Preserve unrelated changes and remove obsolete artifacts only when safe.

- For frontend work follow [frontend instructions](frontend/AGENTS.md). Before any admin UI or shared admin change read the [scoped instructions](frontend/src/app/admin/AGENTS.md) and [admin UI guide](docs/admin-ui.md).
- Follow the [verification guide](docs/quality.md) and [review policy](docs/code-review.md). Trace the complete operation, including supporting modules. Report revisions, evidence and untested paths. Avoid redundant checks after a pass unless relevant inputs change.
- Fix violations in source. Never weaken a rule, add a suppression, change a baseline or exclude code to obtain a pass. Seek owner approval before changing established standards, product rules or designs, adding unapproved dependencies or crossing an authority boundary. Update the owning guide with the change.
- Provide one-time operational instructions only in chat. Keep repository documentation reusable.

## Authority and isolation

- As part of authorized implementation work, agents may create branches, commit changes, push feature branches and open or update PRs targeting `dev` without additional approval. Only the owner merges into `dev` and `main`. Direct pushes to either branch are prohibited except for the automated post-promotion synchronization of `dev`.
- Obtain authorization before publishing elsewhere, messaging others or posting to Linear. Agents must never connect to a VPS or deploy.
- Run local Docker verification only when explicitly requested. Ask first if needed. Never automatically start, restart or inspect running containers at task completion.
- Preserve database data. Back up and migrate before a PostgreSQL major upgrade. Never remove volumes without explicit authorization.
- Use the ignored root `.env` for local configuration. Preserve existing values. Keep `.env.example` synthetic. Follow [configuration and key custody](docs/configuration.md) for the tracked deployment files. Only owner-authorized dotenvx ciphertext and approved public metadata belong there after provisioning. Never print secrets or commit plaintext secrets, local inputs or private keys.
- Check [database generation and revision](docs/database-backups.md#database-generations) before using media tools. Keep archives, code and destinations matched. Preserve original bytes. Use the [media guide](docs/media-transfers.md) for authorized backfills. Never stamp an existing database across generations.

The design repository is a strictly read-only reference, even if writable.
Inspect documents, mockups, variables and assets and compare renders. Never
save or regenerate designs, edit guides or instructions, create, delete,
rename or move files, commit or push there. Report discrepancies. Only an
explicitly authorized, dedicated design task permits changes. Application
implementation and general synchronization requests grant no design authority.

## Linear development workflow

For a new ordinary Linear issue:

1. Retrieve the issue and its requirements from Linear.
2. Verify that the issue is in Todo.
3. Check that the working tree is clean. If not, stop and ask for instructions.
4. Fetch the latest changes from origin.
5. Create and check out a new branch from `origin/dev`, using the exact branch name provided by Linear.
6. Move the issue to In Progress.
7. Implement the requirements.
8. Run relevant tests and validation.

Continue authorized work on its existing feature branch after checking the branch and preserving unrelated changes.

For authorized coordinated internal PR delivery on an active issue, branch from the designated integration branch, commit and push feature work, open internal PRs and apply the [code review and merge policy](docs/code-review.md). Record checks, independent review and owner decisions in the designated evidence register. Confirm the target and reviewed commit before merging.

Subsequent issue status transitions are handled by the Linear–GitHub integration.
The PR link workflow derives the ticket from the feature branch and keeps a single `x-ref Linear:` reference at the end of the description. It skips same-repository promotions from `dev` to `main`.
