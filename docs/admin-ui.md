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

| Dimension | Semantic tokens or treatment | Example |
| --- | --- | --- |
| Source | Route template or planning uses MUI `info` blue, recorded GPX/ZIP uses `warning` orange, inReach KML or live tracking uses `error` red. Pair colour with a source label. | Place planned distance on the left and actual distance immediately on the right, both in km. Keep that reading order when stacked. |
| Editability | Label manual entry and identify auto-prefilled editable values. Show derived values as read-only label/value pairs. | An imported start time can remain editable. A calculated distance can show its source beside the value. |
| Readiness | Ready uses `success`, incomplete uses `warning`, required missing uses `error`, optional uses secondary text. Mark unavailable and inapplicable states with neutral text and a reason. | On a planned hike, show “Available after tracking starts” for recorded data. Missing tracking is expected at this stage. |
| Persistence | Show the saving mode and saved, unsaved, saving or failed state independently of readiness. | A draft may be saved successfully while still missing its title for publication. |

Use the shared [admin palette mappings](../frontend/src/admin/palette.ts) for source and readiness. Use the admin theme's background, paper, divider and primary/secondary text tokens for shell surfaces. Use the shared spacing and focus tokens for layout and keyboard focus. A source colour conveys provenance even when the value is valid. Give errors their own text and associate it with the relevant control.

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
