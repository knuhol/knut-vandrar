# Admin and Field instructions

Follow the [repository instructions](../../../../AGENTS.md) and [frontend instructions](../../../AGENTS.md). Read the [admin UI guide](../../../../docs/admin-ui.md) before changing an admin interface or shared admin code. Use the guide’s existing interaction and persistence contracts for both interfaces.

Trace the affected resource from its metadata through the component and the read or save path. Verify keyboard interaction, validation, pending state, failure, and retry. Update the owning guide and regression coverage for approved contract changes. [Verification and review](../../../../docs/quality.md)

When reviewing admin or Field changes, trace access through the Next.js session and mutation origin
checks to FastAPI authorization. Check private reads, stale edits, and destructive actions at the
server boundary even when the interface already checks them.

For API access changes, verify the [credential and access-log workflow](../../../../docs/admin-ui.md#api-access), including one-time reveal, client-local dates and the Read prerequisite.

## Admin UI design authority

This section applies only to Admin UI, including its use of shared components. Field (even
under this directory), public, preview and other interfaces keep their existing conventions.
Do not migrate shared consumers or extend this policy without owner approval.

Use approved A/B components unchanged in established arrangements, including supported variants.
Restoring approved appearance or behavior also needs no new design. Follow the
[Admin component contract](../../../../docs/admin-ui.md#admin-component-contract).

New or modified A/B, new or intentionally redesigned C, a C promotion or a new kind of MUI
composition require explicit owner approval and an approved Pencil design. In those cases,
read the Linear issue and inspect the referenced design in Pencil before implementing.
The frontend reviewer must independently inspect the same source and compare it with the
rendered implementation.

- Require the approved `.pen` path and exact frame and component IDs, including linked masters.
  Screenshots and comparison boards alone are insufficient.
- Match the component identity, visible classification, supported children, variants, states,
  responsive behavior and interactions. Distinguish unchanged reuse, exact approved extensions
  and explicitly approved new components or promotions.
- Stop and ask the owner if required evidence is missing, inaccessible, ambiguous or contradictory,
  or if the contract is insufficient. Request a canonical extension through Pencil. Never
  improvise a composition, reclassify a design or work around its styling boundaries.
  Implementation details within the approved contract remain with Codex.

Missing required approval or any design or contract violation blocks frontend approval.
