# Admin UI conventions

Read and follow [the admin UI guidelines](../../../../docs/admin-ui.md) before changing any admin interface. Keep the guidelines current and seek an explicit owner decision before changing a confirmed design principle.

- Admin controls are English only. Keep their copy in `src/admin/messages/en.json`.
- MUI is scoped to this admin root and may use MUI component styling APIs. Public shared components retain their existing styling restrictions.
- Use the shared required-field style for all admin controls. At rest, required labels use medium (500) primary text and controls use a rounded 2 px left border in the parent panel’s semantic colour. Optional labels use regular (400) secondary text at the same size. Highlight all four borders on hover and retain the other interaction states. Keep control dimensions fixed and measure padding from the inner border. Use sentence case, preserving proper nouns and abbreviations. Omit asterisks. Derive required status from actual requirements, including the translation policy, and preserve validation and accessible required semantics.
- Import only the admin stylesheet entry and admin component styles. Start from MUI dark surfaces, Roboto, MUI spacing, shape and action states. Keep visual overrides in the admin theme or its scoped stylesheet. Use admin semantic tokens by meaning; entity, lifecycle, publication, provenance, readiness, validation, persistence and interaction have independent owners. Native and MUI controls, composite fields and body-mounted portals use the admin keyboard focus treatment. Preserve reduced motion, forced colours and input modality. Verify styles on direct visits, client router navigation in both directions and browser history. Keep API resource metadata and schema helpers centralized in `src/admin`.
- Saving source content or review status must never request paid translations. Only a separately confirmed request may enqueue work.

- Use the scoped MUI theme’s 44 px standard and 30 px small text buttons and shared semantic alerts. Keep buttons content-sized. Group related actions in horizontal rows that can wrap on narrow screens; do not stretch buttons across the page.

- Define entity field sections centrally in `src/admin/resources.ts` and use `EditorSection` within a single entity-level `EditorSections` provider for collapsible groups. Use deterministic initial state. An explicit section link takes precedence over the editor default. Render the form and its numbered index from the same ordered sections. Index navigation, direct accordion toggles and validation use a single open panel. Apply the shared primary-blue destination highlight after layout settles. Keep collapsed content mounted to retain edits, reveal invalid required fields on Save, and include newly added schema fields through the fallback group.

- Mark only sections with changes relative to their saved baseline using the admin persistence tint and Unsaved changes badge. Clear the marker on successful save or when changes are reverted. Keep error text readable on the tinted surface and omit separator lines between panels.

- Use the owner-approved Locations workspace as the reference for listing typography, density, native relationship links and on-demand list options. Compose each entity around its actual relationships as described in the admin UI guidelines.

- Use the shared admin page loading boundary and editor headings. Register the essential reads for the initial presentation, including data for the initially open section. Keep background and on-demand data outside the boundary. Key the page by identity and keep the last successful content and local drafts mounted through refresh and retry.

- Use canonical server baselines for conditional section saves. Keep malformed input and in-flight writes guarded. Autosave and background validation preserve focus, scroll and the open accordion. Only explicit Save or Publish may reveal and focus an error.

- Use `PersistenceControls` for each saved scope. Nested records inherit the owner’s policy and have independent working values, baselines and pending states. Follow the parent and child tint conventions in the permanent guidelines. Manual target edits protect and approve the changed field. Keep translation controls in the owning section.
- Link Missing indicators to visible field feedback. Keep explicit Save available for validation of unchanged input. Use the shared MUI confirmation dialog for consequential actions and the native unload guard for closing or reloading a tab.
