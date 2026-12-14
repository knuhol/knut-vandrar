# Working on Knut vandrar

Start with the [developer guide](docs/README.md), [engineering standard](docs/engineering-checks.md) and instructions scoped to the files you touch. Frontend changes follow [frontend instructions](frontend/AGENTS.md). Admin and shared admin changes also follow the [admin instructions](frontend/src/app/admin/AGENTS.md) and [UI guide](docs/admin-ui.md).

Choose the simplest solution that meets the need. Preserve working mechanisms, prefer standard tools and count maintenance across code, tests, configuration, docs and operations. Before expanding infrastructure or replacing a working mechanism, explain the demonstrated problem, simpler options and maintenance trade-off. Keep strong application readability checks. Fix violations in source and exercise realistic failures. Keep reusable instructions in the repository and one-time operations in chat.

## Authority

- Agents may commit, push feature branches and open or update PRs to `dev`. The owner merges into `dev` and `main`. The deployment workflow owns post-promotion synchronization. Agents never connect to the VPS or deploy. Obtain authorization to publish elsewhere, message others or post to Linear.
- Ask before local Docker verification. Preserve volumes and take a matched backup before changing PostgreSQL generations. Follow the [backup and recovery guide](docs/database-backups.md#database-generations) before using media operations. Never stamp existing data across generations.
- Preserve the ignored root `.env`. Keep `.env.example` synthetic. Follow [configuration and key custody](docs/configuration.md) for deployment files. Keep plaintext secrets and private keys out of Git and tool output.
- The design repository is read-only except during an explicitly authorized design task. Inspect and compare its files and report discrepancies.
- Ask the owner before changing established product rules, designs or engineering standards, introducing a dependency or crossing an authority boundary. The [verification guide](docs/quality.md) explains how to check and review changes.

## Linear

For a new issue, read its requirements and confirm it is in Todo and the working tree is clean. Fetch `origin`, branch from `origin/dev` using Linear's exact branch name and move the issue to In Progress. Continue active work on its existing branch and preserve unrelated edits. Run relevant checks and open a PR to `dev`. The integration handles subsequent status transitions.

When CI starts for a ticketed feature PR to `dev`, the Linear link workflow keeps a single `x-ref Linear:` reference at the end of its description. Promotion PRs skip the workflow.
