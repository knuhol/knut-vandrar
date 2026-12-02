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

- Open directly on Hikes. Keep a persistent left navigation on desktop and a touch-friendly navigation control on phones. Use stable links to workspaces, entities and sections so they can be reloaded, bookmarked and opened in parallel browser windows. Use ordinary browser history and links. Keep editors accessible as pages. Use the listing name typography for sidebar destinations on desktop and in the mobile drawer, with the admin title one level above them. The desktop sidebar is 248 px wide and the mobile drawer is 224 px wide.
- Wide desktop is the primary setting for planning, historic documentation and finalising completed hikes. Keep the same actions within reach on a MacBook. Let the main column shrink, wrap action groups and scroll long navigation independently. Special portrait layouts are unnecessary.
- Ongoing hike management needs a dedicated touch workspace built around tasks performed on the trail. Keep the rest of the admin reachable on phones.
- Show operational information where it supports an action, such as polling, armed auto-discovery or a missing MapShare password. Omit a dashboard, analytics, public-site statistics and decorative totals.
- Support local search, sorting and filtering, and a keyboard-accessible global entity search. Keep rows and metadata in a consistent order. Start with filters inactive. When active, show their values, result count and a clear reset action. Make shortcuts discoverable, preserve browser and OS shortcuts, and keep destructive actions off shortcuts.
- Use deterministic defaults on each visit. Do not store filter, sort, scroll, layout or accordion preferences. A URL may deliberately identify the entity and section to open.

Keep the deployment visible on every admin page, including sign-in. Use the explicit LOCAL (green), DEV (yellow) or PROD (red) label with contrasting text. On desktop, span the full viewport width on the sign-in screen. After sign-in, fill the fixed sidebar header with the environment colour and centre the padded label above the independently scrolling navigation. On phones, size the circular indicator to the widest supported label plus horizontal padding. Keep that diameter for every environment, above drawers, dialogs and menus. Start at the safe top-right corner and let the editor drag it inside the visible viewport. Retain its relative position across admin navigation and viewport changes for the current tab session. Start fresh after sign-out or in a new session. Keep the area around the indicator available to underlying controls.

A resource list lives at `/admin/hikes`, its creation form at `/admin/hikes/new`, and an existing hike at `/admin/hikes/<id>`. For example, append `#route` to open its route section. A route template uses `/admin/track-collections/<id>` and an import review uses `/admin/track-collections/reviews/<id>`.

## Visual language and field semantics

Use the scoped dark MUI theme, Roboto and English interface messages. Preserve editing in each supported content language. Use compact neutral surfaces, consistent alignment, content-sized buttons and precise labels with units. Keep derived values visible as compact text. Reserve inputs for editable values and collapsibles for groups that benefit from them. Avoid oversized cards and repeated instructions.

The admin root imports [its own stylesheet](../frontend/src/app/admin/admin.css). The [admin theme](../frontend/src/app/admin/ui/AdminTheme.tsx) starts with MUI dark surfaces, dividers, text, Roboto typography, spacing and shape. Keep public Tailwind, document scroll offsets, font classes, branded links and interaction styles in the public root. The theme and stylesheet cover the admin body so menus, drawers and dialogs mounted through portals retain the same conventions.

| Dimension | Ownership and treatment |
| --- | --- |
| Entity identity | The entity family owns Hikes (Footprints, #64B5F6), Trails (Route, #4DB6AC), Hiking areas (Mountain, #81C784), Regions (Globe, #B0BEC5), Route templates (Waypoints, #FFB74D) and Pages (Document, #CE93D8). Use the permanent icon, subtle tint and leading border in approved entity compositions. |
| Hike lifecycle | Planned blue #64B5F6, Ongoing amber #FFB74D, Completed green #81C784 and Aborted red #EF5350 belong to the lifecycle family. Use labelled text and distinct status icons. |
| Publication | Draft uses a neutral outlined badge. Approved listing compositions omit Published. |
| Provenance | Planned route geometry and template uploads use amber (#FFB74D), actual recorded routes and GPX/ZIP recordings use blue (#64B5F6), and Garmin MapShare/inReach uses red (#C94F3D). Use the same provenance tokens for route geometry, legends and source indicators. Keep source labels distinct from validation and keyboard focus. Preserve planned-then-actual reading order, with units. |
| Readiness | Ready, incomplete, missing and optional have independent tokens. Provide an accessible dot in the section index and an explicit label in the header. Explain unavailable and inapplicable states. |
| Validation | Show the message and field border at the affected control. Keep the error visible during keyboard focus. |
| Persistence | Use neutral feedback for an untouched new record and persistence tokens for unsaved, saving, saved and failed states. A saved draft can still be incomplete. |
| Editability | Keep manual and prefilled editable inputs distinguishable from derived, read-only label/value pairs. |
| Interaction | MUI dark primary and action states own focus, hover, selection, pressed and disabled feedback. Use one admin focus ring on the visible control and preserve the native link target, keyboard order, focus restoration, touch modality, reduced motion and system focus colours. |

The [admin colour definitions](../frontend/src/admin/palette.ts) give each meaning a separate token even when two values coincide. Changing an entity colour must leave lifecycle, source, field validation and interaction colours intact. Verify the boundary on direct visits, client navigation across roots and return to the public site.

### Entity listings

Use the Locations workspace as the reference for density and interactions. Compose listings with the shared header, directory rows, native links and relationship panels. Keep search, filters and sorting in list options. Show applied values, the result count and reset beside the results. Search the full dataset and append pages on demand in large directories. [Shared rows and links](../frontend/src/app/admin/ui/EntityList/DirectoryParts.tsx) · [Relationship panels](../frontend/src/app/admin/ui/EntityList/Relations.tsx) · [List options](../frontend/src/app/admin/ui/EntityList/ListOptions.tsx)

- Place the primary entity and essential metadata first. Use a neutral row with a 64 px minimum height at the default theme spacing. Centre content vertically and allow rows to grow. Separate primary rows by one spacing unit below the desktop breakpoint and half a unit on desktop. Keep internal padding compact.
- Use the admin listing typography variants for entity names (18 px, medium), relationship names (16 px) and secondary metadata (15 px). All use a 1.4 line height. Keep entity names and panel captions on one line with an ellipsis and preserve the full accessible name.
- Stretch the primary native link across the preview, metadata and empty row space. Give it one keyboard stop. In listings and global search, hovering the primary link tints the whole row with the shared subtle primary blue. Hovering a nested control highlights only that control. Nested anchors, disclosure summaries and actions keep their own targets. Preserve Enter, keyboard focus, link context menus, Cmd/Ctrl-click and browser history.
- Place relationship panels to the right when the row has room, below the primary content at intermediate widths and in a full-width stack on phones. Use the linked entity’s tint, leading border and icon. Use a short caption such as “Linked trail” or “Linked route templates”. Keep homogeneous primary rows and nested links free of repeated entity icons. Retain status icons and trailing navigation chevrons.
- Use independently expandable counts for Locations and Regions. Start collapsed, show zero counts as neutral text where included, and render each expanded destination as a compact native link. Place its name and any secondary metadata on the same line. Keep collapsed panels aligned and individual mobile link targets at least 44 px high.

| Workspace | Primary content and relationships |
| --- | --- |
| Hikes | Reserve a 72 × 56 px rounded thumbnail slot. Show a neutral placeholder with a muted image icon for a missing or failed cover. Put Draft immediately before the name. Align lifecycle and local date or date range in two metadata columns. Size lifecycle for the widest supported label plus icon and gap, including when filtered. Stack the two fields when space is tight. Keep distance in the editor. Group ongoing and upcoming hikes before historical years in descending order. Give the trail or hiking area and the route templates their own panels. Among several templates, “Selected” identifies the current choice. “Stage progress” identifies saved progress on another template. |
| Locations | Show all locations in alphabetical Trails and Hiking Areas groups. Identify the groups with their respective icons. Keep the name, stored countries and direct region links together. Show independent counts for directly linked hikes, including drafts, and owned route templates. |
| Regions | Give each region one primary link to its editor. Group its locations into independently expandable hiking area and trail panels. Include each location’s countries alongside its name. Hikes are accessible through the location. |
| Route templates | Show the owning location or owning hike. For an ownerless template used by hikes, show each linked hike once. Leave unassigned templates without a relationship link. Use “Route template” and the amber Waypoints icon throughout navigation, editors, selectors, import reviews and feedback. Colour a GPX or ZIP source according to its planned or recorded purpose. |
| Pages | Group stored language variants by logical page. Place a circular flag before the page title in the primary link. Use equal-size flags with accessible language names and hover tooltips. Show the localised URL as secondary monospace text. Align the flag and URL to the same inset when stacked and truncate long paths with an ellipsis. |
| Photos and achievements | Manage records within the owning hike. Preserve direct record bookmarks, manual translations and review actions. |

## Editing and persistence

- Keep a predictable accordion order and a single line per section in the desktop index. Keep collapsed edits mounted. Show explicit readiness in the header and calculate requirements against the lifecycle. Distinguish optional, not yet available and not applicable.
- Autosave valid drafts, including incomplete ones. Give published entities and settings an explicit save action, preferably per logical section, with a precise scope such as “Save tracking settings”. Keep publication, imports and paid translation requests explicit.
- Preserve unsaved input when a request fails. Show the failure near the action, keep retry available and warn before leaving unsaved changes. Mark changed sections against their saved baseline. The Unsaved indicator tracks local edits. Background reads leave it alone. Track pending writes separately when guarding navigation. Edits made while a save is in flight remain pending against the acknowledged baseline. Clear the marker after a successful save or a full revert.
- Validate when draft autosave cannot proceed, on explicit save and against all publication requirements at publication time. After explicit Save or Publish, open the relevant section and focus the invalid field. Confirm consequential or irreversible actions with specific effects, such as the tracking cutoff when completing a hike.

## Review checklist

- [ ] Verify Hikes entry, authentication, direct links, reload, browser history and opening the same entity in a second window.
- [ ] Check wide desktop, MacBook and phone widths. Exercise keyboard navigation, visible focus, menu dismissal, readable labels and touch targets.
- [ ] Compare planned and actual values side by side. Check source, editability, readiness and save state independently, including lifecycle-inapplicable sections.
- [ ] Check listing defaults, active filter count and reset. Reopen the workspace and confirm predictable defaults.
- [ ] Exercise incomplete drafts, explicit saves, inline errors, failed writes, retry, unsaved navigation and publication in the workflows affected by the change.
- [ ] Preserve permissions, existing data, imports, publication rules, multilingual editing and separately confirmed translation requests. Production content can be managed directly. Local development and test fixtures must stay independent of production content.

Hike translations occupy numbered section 11 with a full-width editor for the selected target language. Section 12 shows English, Swedish and Czech together. Its manual Save submits modified geographic labels and acknowledges each successful write independently. Photo and achievement editors show all three languages inline within the selected record, with saving owned by that record.

## Global search and keyboard shortcuts

Place **Search** last in the desktop and mobile navigation lists, using the same spacing as the other destinations. Command/Ctrl + K navigates to `/admin/search` and focuses its field. Keep the field in an opaque sticky header at the top of the visible viewport, with safe-area padding. The mobile navigation scrolls away. Leave horizontal clearance for the floating environment indicator. Account for the visual viewport when the on-screen keyboard opens. Down from the field focuses the first primary row. Arrow keys advance one primary row across group boundaries and Up from the first returns to the field. Outline the full active row and keep it visible below the header. Enter follows the focused link. Tab reaches nested relationship links and other controls. The keyboard icon opens the shortcut reference on demand. Command/Ctrl + Enter invokes the existing Save action in the focused entity or MapShare settings form.

During a search, announce loading, the result count, an empty result or a retryable failure in the same status line. Leave that line empty when the query is cleared.

The global search query is the intentional exception to deterministic admin UI state. Store the last query in admin-scoped browser local storage. Restore it and fetch fresh results on return or reload. Clear search removes the stored query. Keep local listing filters, sorts and queries independent.

Match existing searchable names and relationship names regardless of case or diacritics. Preserve their original spelling in the result row and relationship panel. Multilingual matching across translated content belongs to KV-48. Order groups by their strongest result. Prefer exact names, partial names, then direct relationships. Search for photos and achievements by their own names and link them within their owning hike. Use the established directory groups, row links, entity icons and typography. Use the shared KV-39 relationship panel when a named relationship explains an indirect result or identifies the owner of a hike child. Stretch it through the row’s available height within the standard padding, with its entity caption, icon, tint, border and native link.

Outlined inputs use the MUI notched fieldset for keyboard focus so the floating label has a gap in the border. Preserve the error colour during focus, with a thicker border identifying the focused state. Other controls retain their shared admin focus outline.

## Entity editor sections

Keep the index compact enough to see the pattern across the whole record. On desktop it stays beside the form and scrolls independently. On phones the same list opens from **Sections** above the form. Give the index and each accordion the same concise section name. An action such as deletion carries the label **Action**. A section awaiting data carries **Not assessed**. Show the reason for an unavailable section in its collapsed header.

Use the ordered structure in `frontend/src/admin/editorStructure.ts` with the field groups in `resources.ts`. Schema fields retain the fallback group. Specialist editors own their requests and report readiness from the same result used to render their contents. Preserve section fragments when changing labels. The stopping point applies to aborted hikes. Stage completion depends on the saved route template. Keep the saved relationship link available while a selector holds a pending edit.

Use the main navigation and browser history to leave an entity editor. Use the shared entity header. Put Unsaved and Draft badges on the first row in that order, the entity icon and name together on the next row, and the saved lifecycle status on its own row when applicable. Omit empty rows and align the icon to the first line of a wrapped name. Use the same small yellow persistence chip for header and accordion indicators. Beneath the entity header, show **Linked entities** when the saved listing has relationships. Reuse its relationship panels, named links, and independent disclosures. Read the persisted listing projection after an entity save.

Leave vertical space below the linked entity panels before the first editor group. Use the same ordered section structure for the form and the index. Show **Entity details** first and **Related content** second, omitting empty groups. Number the sections continuously across groups. In the index, align the number at the left, the name in the middle and the small readiness dot at the right. Leave space below each group heading and use the shared row hover tint.

Following a section link closes the other accordions and opens the destination when available. Keep all form controls mounted. Once expansion and collapse settle, position the heading below sticky controls within the natural scroll range. Highlight the entire destination surface with a stronger translucent primary blue that fades over 1.5 seconds. With reduced motion, hold the tint briefly and clear it. A repeated selection highlights the same surface in place. Unavailable sections stay closed and expose their reason. The phone disclosure stays sticky and closes on selection. Use body typography for all alert severities.

Use the shared `EditorGroup` heading and spacing for named editor groups, including the route template’s existing form. `EditorRecord` owns the initial read, refresh and retry. Key it by the complete record identity, including the owner on nested routes. Use stable read dependencies such as resource name and record ID. A new identity starts with an empty read. For the same identity, keep the last successful record and its form mounted through a pending or failed read. Show a retry beside the editor on failure. Ignore superseded responses. A refresh updates the saved baseline and retains edits made since that baseline. A supplemental import refreshes the current hike in place.

Keep field layout in `EditorFieldRow`, section state and fragment navigation in `EditorSections`, and data writes in the owning form or specialist editor. Use conditional section writes and field-level reconciliation in those write paths. Hike and other entity redesigns in KV-43 and KV-44 can change section contents while reusing the ordered structure, stable IDs and navigation.

### Section saves and concurrent edits

Existing draft hikes, draft page locales and route-template review checkpoints autosave after 800 ms of inactivity. Creating a page draft requires its page identity and language. An incomplete draft may be saved and reopened. Use explicit section saves for published content, settings and resources whose visibility is derived, including locations. Use explicit actions for imports, stage acceptance, publication, paid translation and consequential lifecycle changes.

Keep a canonical server baseline, working input and the submitted snapshot separately. The owner of a write compares editable field paths under the database lock. Objects merge by field. Ordered arrays are atomic unless their entries have an independent record identity. A late acknowledgement can normalize submitted values while newer typing remains pending. Preserve both sides of an overlapping change and identify the conflicting field. Keep a failed write retryable in its scope. Guard navigation for dirty inputs and outstanding writes, including child records and invalid working input.

Use `PersistenceControls` for each editable scope. Use spacing above hike save controls. Other editors retain their divider. Group the action at the left with mode and status stacked immediately beside it. Use a scope-specific desktop label and “Save” on mobile. Keep its label and dimensions stable through submission and failure. Show Retry only after an autosave persistence failure. Put technical details below the controls. Keep Save available for explicit validation even when values are unchanged. Skip the write after validating unchanged input. Reserve progress space and show routine acknowledgements as Saved. Give uploads, import application and processing an action label and progress feedback while pending. Count acknowledged files when batch size is known.

Photo metadata, achievements, overnight stays, stage overrides, translations and cover changes inherit the owning hike’s save policy, including when a photo or achievement is opened directly. Opening a section does not create a record. Begin creation through Add, text entry in a selected translation, or file selection. Keep the acknowledged image visible while a replacement or removal is pending. In manual save mode, stage removal reversibly and confirm deletion on Save image. In autosave mode, confirm removal before scheduling the write. Translation content saves preserve the review status of existing translations and initialize new translations as unreviewed. Review, paid requests and acceptance of a provisional overnight stay have explicit actions.

A parent accordion aggregates unsaved child records in its header. Tint the collapsed parent and each modified child. With the parent expanded, show the tint at the scope that owns the input. Preserve other children’s badges, baselines and input when one save succeeds. Include staged files, malformed input and outstanding mutations in the navigation guard.

Derive field messages and readiness from the same missing-field paths. Every Missing badge must have visible feedback at the affected fields when expanded. Required selectors keep existing selections and offer only valid choices. Keep publication requirements independent of storage validity. Backend field errors retain their paths and use plain language, units and meaningful bounds. Background validation preserves focus, scroll and the open accordion. Explicit Save and Publish may open a section and focus the first actionable error after expansion.

Use the shared admin confirmation dialog for deletion, discarding changes, publication, paid requests and consequential lifecycle changes. Describe the consequence and use an action-specific button. Support Escape, keyboard focus and restoration to the initiating control. Keep the browser’s native unload guard for reloads and closing the tab.

Choose the primary action within each editable scope and give it a solid blue button. Use outlined blue secondary actions and muted red outlined destructive actions. Group photo reorder controls as compact labelled icon buttons with tooltips and touch targets. Separate deletion from routine controls and keep downloads secondary. Explain disabled actions beside the affected controls, including on mobile. Pending actions can use their visible operation status.

Confirmation dialogs use a solid blue action at the left and a neutral outlined Cancel at the right. Focus Cancel initially. Mark destructive consequences with a muted red warning icon. Name the affected entity and explain what will happen in the body.

A new nested record starts as Not yet saved. A local edit makes it unsaved. Creation must receive server acknowledgement before the record can show Saved. Wait for meaningful input and the minimum creation or conditional fields before scheduling autosave. Show the missing step neutrally while waiting. After a dependency blocks editing, retain the working copy, explain the dependency at the top and restore editing when it clears. Keep language-specific loads associated with that language and preserve status information during refresh.

Use amber for missing publication requirements and identify the affected fields. Reserve red feedback for invalid input and failed validation, including an explicit publication attempt. A persisted incomplete draft still shows Saved in green. Use a distinctly darker surface for Not applicable sections and the normal surface for Optional sections.
