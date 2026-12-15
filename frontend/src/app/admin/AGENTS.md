# Admin and Field instructions

Follow the [repository instructions](../../../../AGENTS.md) and [frontend instructions](../../../AGENTS.md). Read the [admin UI guide](../../../../docs/admin-ui.md) before changing an admin interface or shared admin code. Changes to agreed visual, interaction, or editing behavior require explicit owner approval.

Trace the affected resource from its metadata through the component and the read or save path. Verify keyboard interaction, validation, pending state, failure, and retry. Update the owning guide and regression coverage for approved contract changes. [Verification and review](../../../../docs/quality.md)

When reviewing admin or Field changes, trace access through the Next.js session and mutation origin
checks to FastAPI authorization. Check private reads, stale edits, and destructive actions at the
server boundary even when the interface already checks them.

Verify admin and Field journeys in an isolated headless browser against the ticket's existing
[managed preview](../../../../docs/local-previews.md#agent-workflow). Use disposable passwords for
automated authentication checks. All [LOCAL checkouts](../../../../docs/local-development.md#editor-access)
use the ordinary LOCAL admin password. Each branch preview keeps its own session store and cookie name.

For API access changes, verify the [credential and access-log workflow](../../../../docs/admin-ui.md#api-access), including one-time reveal, client-local dates and the Read prerequisite.
