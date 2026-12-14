# Frontend work

Follow the [project instructions](../AGENTS.md), [engineering standard](../docs/engineering-checks.md#readability) and [frontend conventions](README.md). Consult the [quality guide](../docs/quality.md) for the affected behavior and the [production comparison](../docs/browser-visual-baseline.md) for rendering changes. Keep public, preview and admin styles within their owners.

For admin and Field work, including shared code, read the [scoped instructions](src/app/admin/AGENTS.md) and [admin UI guide](../docs/admin-ui.md) before editing. The design repository is read-only.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
