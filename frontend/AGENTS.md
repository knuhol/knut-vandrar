# Frontend instructions

Read the [frontend guide](README.md) and follow the [root workflow](../AGENTS.md) for previews
and acceptance. Use [functional browser tests](../docs/quality.md#critical-journeys) for disposable
fixtures. Keep public, preview and admin styles within their owning surfaces.

Choose the affected interface by usage, including shared components, proxies, assets and tests.

- [Admin and Field](src/app/admin/AGENTS.md) includes `src/admin` and Admin API routes.
- [Public UI](src/app/%5Blocale%5D/AGENTS.md) includes shared public components and styles.
- For independently shipped extensions follow the [extension guide](../tools/downloader-extensions.md).

Trace what reaches the browser and public caches. Check client/server credentials, redirects,
untrusted HTML, Markdown, URLs and media. Verify component reuse, responsive layouts, keyboard
access, focus, loading and failure states against approved behavior and designs. For visual
changes inspect the rendered result at affected widths, including narrow layouts, before owner
acceptance. Use existing browser checks and the applicable preview.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
