# Frontend instructions

Follow the [repository instructions](../AGENTS.md), the [engineering standards](../docs/engineering-checks.md), and the [frontend guide](README.md). Keep public, preview, and admin styles within their owning surfaces. Use the [browser verification guide](../docs/browser-visual-baseline.md) when changing rendering or interaction.

For admin, Field, or shared admin changes, read the [scoped admin instructions](src/app/admin/AGENTS.md) and [admin UI guide](../docs/admin-ui.md) before editing.

When reviewing routes, rendering, or fetches, trace what reaches the browser and what can enter a
public cache. Check the client/server boundary for credentials, validate redirect destinations, and
review HTML, Markdown, URL, and media rendering for untrusted content.

Develop frontend changes in the ticket's existing [managed preview](../docs/local-previews.md#agent-workflow)
from either the CLI or Codex Desktop. Exercise the affected interactions and layouts in an isolated
headless browser against that preview, then share its URL for owner acceptance. Use the
[production browser comparison](../docs/browser-visual-baseline.md) for checks that need disposable
fixtures. Follow the [root VPS restrictions](../AGENTS.md#restricted-vps-access) for preview backups.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
