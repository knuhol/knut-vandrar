# Admin UI guidelines

The admin serves one editor who plans hikes, manages them on the trail and documents them after returning. Make structure, available actions and application state visible. Keep comparable information in predictable positions so the editor can recognise it at a glance. Reduce the number of decisions needed to do the work while preserving the full set of capabilities. Apply these rules to new features and refactors. Changes to a confirmed preference need an explicit owner decision.

## Confirmed interaction choices

| Choice | Design | Reason |
| --- | --- | --- |
| 1A | Keep a persistent right-hand section index in desktop editors. | Seeing the complete structure frees the editor from keeping a mental list. Following links is a secondary use. |
| 2A | Put a tiny readiness dot beside each section in the index. | A scan reveals the overall pattern before reading individual statuses. Provide an accessible text equivalent. |
| 3B | Keep lifecycle-inapplicable sections visible and disabled, with a short reason. | The editor can learn where a capability lives and see when it will become relevant. |
| 4A | Place validation beside the affected field. | The editor can resolve the error in context without mapping a summary back to the form. |
| 5B | Use compact visual rows with meaningful previews. | Recognising a trail thumbnail or familiar metadata is often faster than remembering a search term. |
| 6B | Align labels and values horizontally in compact fields. | Predictable columns allow more values to be seen and compared together. |
| 7A | State readiness explicitly in each accordion header. | The index gives orientation. The header tells the editor what the section needs. |
| 8B | Keep search and filter controls minimal. | Scanning is the usual starting point. Crowded controls slow it down and forgotten filters make missing results hard to explain. |

## Workspaces and navigation

- Open directly on Hikes. Keep a persistent left navigation on desktop and a touch-friendly navigation control on phones. Use stable links to workspaces, entities and sections so they can be reloaded, bookmarked and opened in parallel browser windows. Use ordinary browser history and links. Keep editors accessible as pages.
- Wide desktop is the primary setting for planning, historic documentation and finalising completed hikes. Keep the same actions within reach on a MacBook. Let the main column shrink, wrap action groups and scroll long navigation independently. Special portrait layouts are unnecessary.
- Ongoing hike management needs a dedicated touch workspace built around tasks performed on the trail. Keep the rest of the admin reachable on phones.
- Show operational information where it supports an action, such as polling, armed auto-discovery or a missing MapShare password. Omit a dashboard, analytics, public-site statistics and decorative totals.
- Support local search, sorting and filtering, and a keyboard-accessible global entity search. Keep rows and metadata in a consistent order. Start with filters inactive. When active, show their values, result count and a clear reset action. Make shortcuts discoverable, preserve browser and OS shortcuts, and keep destructive actions off shortcuts.
- Use deterministic defaults on each visit. Do not store filter, sort, scroll, layout or accordion preferences. A URL may deliberately identify the entity and section to open.

A resource list lives at `/admin/hikes`, its creation form at `/admin/hikes/new`, and an existing hike at `/admin/hikes/<id>`. For example, append `#route` to open its route section. A track collection uses `/admin/track-collections/<id>` and an import review uses `/admin/track-collections/reviews/<id>`.

## Visual language and field semantics

Use the scoped dark MUI theme, Roboto and English interface messages. Preserve editing in each supported content language. Use compact neutral surfaces, consistent alignment, content-sized buttons and precise labels with units. Keep derived values visible as compact text. Reserve inputs for editable values and collapsibles for groups that benefit from them. Avoid oversized cards and repeated instructions.

The admin root imports [its own stylesheet](../frontend/src/app/admin/admin.css). The [admin theme](../frontend/src/app/admin/ui/AdminTheme.tsx) starts with MUI dark surfaces, dividers, text, Roboto typography, spacing and shape. Keep public Tailwind, document scroll offsets, font classes, branded links and interaction styles in the public root. The theme and stylesheet cover the admin body so menus, drawers and dialogs mounted through portals retain the same conventions.

| Dimension | Ownership and treatment |
| --- | --- |
| Entity identity | The entity family owns Hikes (Footprints, #64B5F6), Trails (Route, #4DB6AC), Hiking areas (Mountain, #81C784), Regions (Globe, #B0BEC5), Track collections (Waypoints, #FFB74D) and Pages (Document, #CE93D8). Use the permanent icon, subtle tint and leading border in approved entity compositions. |
| Hike lifecycle | Planned blue #64B5F6, Ongoing amber #FFB74D, Completed green #81C784 and Aborted red #EF5350 belong to the lifecycle family. Use labelled text and distinct status icons. |
| Publication | Draft uses a neutral outlined badge. Approved listing compositions omit Published. |
| Provenance | Planning uses blue, recorded GPX/ZIP orange and MapShare/inReach red. Keep source labels distinct from validation and keyboard focus. Preserve planned-then-actual reading order, with units. |
| Readiness | Ready, incomplete, missing and optional have independent tokens. Provide an accessible dot in the section index and an explicit label in the header. Explain unavailable and inapplicable states. |
| Validation | Show the message and field border at the affected control. Keep the error visible during keyboard focus. |
| Persistence | Use persistence tokens for unsaved surfaces, saved, saving and failed feedback. A saved draft can still be incomplete. |
| Editability | Keep manual and prefilled editable inputs distinguishable from derived, read-only label/value pairs. |
| Interaction | MUI dark primary and action states own focus, hover, selection, pressed and disabled feedback. Use one admin focus ring on the visible control and preserve the native link target, keyboard order, focus restoration, touch modality, reduced motion and system focus colours. |

The [admin colour definitions](../frontend/src/admin/palette.ts) give each meaning a separate token even when two values coincide. Changing an entity colour must leave lifecycle, source, field validation and interaction colours intact. Verify the boundary on direct visits, client navigation across roots and return to the public site.

### Approved listing reference

Use the [Locations workspace](../frontend/src/app/admin/ui/Locations/Locations.tsx) as the owner-approved reference for type scale, neutral row surfaces, inline icons, compact internal spacing and larger gaps between groups. These boundaries help the editor recognise an entity and read its relationships without memorising a distant legend. Use subtitle-sized names and body-sized metadata. Keep search, filters and sorting in list options, with applied values and reset beside the results. Search the full dataset. Append further pages of large directories on demand, while Locations always shows every location.

Keep the composition specific to what the editor needs to recognise. Hikes have cover previews, lifecycle beside the title, a separate Draft badge and dates in the hike’s own time zone. Show ongoing and planned hikes before the descending historical years. Regions show stored location memberships expanded, with countries attached to their locations. Pages group existing locale records by logical page and show their localised paths. Track collections distinguish ownership, selection and recorded stage associations. Preserve actual association roles even when the same hike fills several. Photos and achievements belong to the owning hike. Preserve record bookmarks, manual translations and review actions there.

### Locations and relationship links

Show all locations by default in alphabetical Trails and Hiking Areas groups. Use the approved teal Route icon (#4DB6AC) and green Mountain icon (#81C784) inline with their headings. Keep rows compact on neutral MUI surfaces, with more space between groups. Keep each location’s name, stored countries and linked regions together. Omit thumbnails and persistent filter controls.

Place the Hikes (blue Footprints, #64B5F6) and Track collections (amber Waypoints, #FFB74D) counts next to one another. Each nonzero count independently discloses its named links inline. Opening one relationship leaves the others as the editor set them. Zero is plain text. Count direct database relationships, including draft hikes, and avoid inferring region membership or track ownership from names or hike activity. Give each destination a compact, genuine browser link occupying the full row. Use normal readable text, a very subtle background contrast and a small muted right-facing chevron aligned at the trailing edge. Keep names in the normal text colour, omit underlines and button borders, and use a subtle highlight on hover-capable devices. Preserve the admin visible keyboard focus outline, Enter activation, browser history and Cmd/Ctrl-click. Use entity colour on the inline icons and a subtle tint on the expanded relationship surface. Keep lifecycle, publication, readiness, provenance, editability, validation and selection styling independent of that colour.

## Editing and persistence

- Keep a predictable accordion order and a single line per section in the desktop index. Keep collapsed edits mounted. Show explicit readiness in the header and calculate requirements against the lifecycle. Distinguish optional, not yet available and not applicable.
- Autosave valid drafts, including incomplete ones. Give published entities and settings an explicit save action, preferably per logical section, with a precise scope such as “Save tracking settings”. Keep publication, imports and paid translation requests explicit.
- Preserve unsaved input when a request fails. Show the failure near the action, keep retry available and warn before leaving unsaved changes. Mark changed sections against their saved baseline. Clear the marker after a successful save or a full revert.
- Validate when draft autosave cannot proceed, on explicit save and against all publication requirements at publication time. Open the relevant section and focus the invalid field. Confirm consequential or irreversible actions with specific effects, such as the tracking cutoff when completing a hike.

## Review checklist

- [ ] Verify Hikes entry, authentication, direct links, reload, browser history and opening the same entity in a second window.
- [ ] Check wide desktop, MacBook and phone widths. Exercise keyboard navigation, visible focus, menu dismissal, readable labels and touch targets.
- [ ] Compare planned and actual values side by side. Check source, editability, readiness and save state independently, including lifecycle-inapplicable sections.
- [ ] Check listing defaults, active filter count and reset. Reopen the workspace and confirm predictable defaults.
- [ ] Exercise incomplete drafts, explicit saves, inline errors, failed writes, retry, unsaved navigation and publication in the workflows affected by the change.
- [ ] Preserve permissions, existing data, imports, publication rules, multilingual editing and separately confirmed translation requests. Production content can be managed directly. Local development and test fixtures must stay independent of production content.
