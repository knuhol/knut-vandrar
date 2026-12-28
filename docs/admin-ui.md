# Admin and Field interface

Admin provides authenticated content management. Field is the touch-oriented workspace for active
hikes. Use this guide for shared UI and persistence contracts. Changes to agreed visual or
interaction behavior require owner approval. [Frontend conventions](../frontend/README.md)

## Styling ownership

The [admin theme](../frontend/src/app/admin/ui/AdminTheme/AdminTheme.tsx) and
[admin stylesheet](../frontend/src/app/admin/admin.css) own dark surfaces, MUI variants, typography,
focus, and portal styling, including in Field. Field retains its colocated SCSS Modules.
For Admin UI follow the component contract below. Use typed custom properties for permitted
runtime layout values. The shared field, panel, and comparison layouts own their container
query thresholds.

Use English interface copy from `frontend/src/admin/messages/en.json`, Roboto from the theme, and
semantic Tabler icons. Use the existing scale for page, section, panel, and listing headings, as
well as fields, metadata, and actions. Use the themed 44 px standalone actions and 30 px inline
actions. Maintain text scaling and usable touch targets. Keep entity, lifecycle, provenance,
readiness, persistence, validation, and interaction colours independent. Planned route evidence is
amber, recorded GPX is blue, and Garmin evidence is red.
[Admin palette](../frontend/src/admin/palette.ts)

## Admin component contract

For Admin UI follow the [design authority and handover rules](../frontend/src/app/admin/AGENTS.md#admin-ui-design-authority).
Prefer composition to prop-heavy abstractions. Preserve distinct interactions and entity information.

- **A, atomic.** Use the theme and supported variants, sizes and states only. No custom CSS.
- **B, reusable composition.** Compose only the approved A/B children through their supported
  interfaces. Keep internal CSS Modules limited to the wrapper’s own layout.
- **C, feature-specific layout.** Use CSS only for its own layout. Keep the arrangement local
  unless the owner approves promotion to A or B.

A/B expose no consumer styling through `className`, `style`, `sx` or equivalents. Never override
A/B child styles directly or indirectly, including through descendant selectors or specificity.

Location water source options use the [shared hiking icons](../frontend/src/icons/hiking.ts) for Natural water, Tap water and Bottled water (paid). The last option retains the API value `shop`.

## Navigation

Open on Hikes. The desktop sidebar and mobile drawer show navigation groups for Content,
Translations, and System. Brand and Search sit in the header. Field, Public website, and Logout sit
in the footer. The public website link opens the same deployment in a new tab. Use stable, native
links for workspaces, resources, nested records, and section fragments so reload, history, and
opening another window work.

Show LOCAL, DEV, or PROD on sign-in and in the standard admin shell. The mobile environment
indicator can be repositioned within the viewport and keeps its position for the tab session. Field
starts with the active hike and actions and omits the standard branding and deployment header. Keep
the standard admin sections reachable on phones.

## Listings and relationships

Use the shared directory rows for top-level lists and global search. Put Create in the header where
supported. Start with deterministic sort and filter defaults. Keep list options compact, search the
full dataset, and show applied values, result counts, and reset controls. Append pages on demand in
large directories.

Give the primary native link one keyboard stop and stretch it across the row. Preserve independent
targets for nested links and controls. Move relationship panels below the primary row when width is
limited. Show actual counts. Collections with more than five entries add search with a results area
limited to five visible rows. Follow the
[shared listing components](../frontend/src/app/admin/ui/EntityList/).

| Workspace               | Presentation                                                                                                                                                                                                          |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hikes                   | Cover or placeholder, draft badge when applicable, lifecycle, and date or range. Group ongoing and upcoming hikes before historical years. Separate location and route relationships and identify the selected route. |
| Locations               | Alphabetical Trails and Hiking Areas groups, stored countries, and independent counts of directly linked hikes and owned templates.                                                                                   |
| Route templates         | Owning location or hike and applicable linked hikes. Keep the Route template label and entity icon consistent.                                                                                                        |
| Tags                    | Standalone tags and groups in one registry. Member names match their group. Show usage by entity type.                                                                                                                |
| Pages                   | Group variants by logical page, with language flags and localized URLs.                                                                                                                                               |
| Photos and achievements | Manage within the owning hike and preserve direct record links.                                                                                                                                                       |

## Entity editor sections

Generate the index and accordions from the same ordered section definitions. Keep one panel open at
a time and keep collapsed forms mounted. Use the persistent desktop index and anchored section
disclosure at narrower widths. Stable fragment links select the section and take precedence over
defaults. Show a readiness dot with an accessible text equivalent in the index and an explicit state
in each header. Explain unavailable sections in their headers.

Use the shared entity header and preserve saved relationship links while a selection is pending.
Keep section layout, field rows, and accordion navigation in their shared components. Keep reads and
writes with their owning form or specialist editor. The
[hike workspace definitions](../frontend/src/admin/hikeWorkspace.ts) and
[resource definitions](../frontend/src/admin/resources.ts) are the entry points.

The admin shell remains available during essential reads. Use the shared loading, error, and retry
states. Key record reads by full identity, including the parent on nested routes. For a refresh of
the same record, keep the last successful form and preserve edits until the new baseline is
acknowledged. Ignore superseded responses.

### Fields and forms

In General, edit Hiking locality alongside Title in Hike identity. Locality is optional and
independent of the associated trail or area and the broader geographic label. An entered Czech
locality with a missing English or Swedish translation shows an advisory warning in General.
Cards, the hero and the ongoing announcement display the localized locality, falling back to the
associated trail or area, then omitting the line. The SEO title appends only the stored localized
locality, including when it repeats the title.

Use shared field rows, standalone labels, and the standard 40 px height for single-line controls.
Align labels and values when width permits and stack them when needed. Use the available content
width to select shared field tracks. Keep field messages aligned with the control, use native
required semantics, and apply application validation in admin forms. Required fields use the leading
accent, with full-outline feedback for focus or validation. Preserve visible error feedback while
the field has focus.

Use distinct treatments for editable, derived, protected, disabled, missing, and invalid values.
Required field state comes from the actual schema or missing-translation policy. Use the shared
automation slot and source popover for enabled and protected fields. Show the selected candidate,
alternatives, and the effect of applying one. Reserve consistent space for these indicators.

Keep staged filenames, media upload controls, and preview results outside normal field width
constraints. Show saved media until a replacement is acknowledged. Use the shared collection rows
for simple values and master-detail editors for records with multiple fields. Create a child record
after a user action and meaningful input.

## Section saves and concurrent edits

Autosave existing draft hikes, locations, and page locales after 800 ms of inactivity once storage
requirements are met. Published content and settings use explicit section saves. Imports,
publication, paid translation, stage acceptance, and consequential lifecycle changes require
explicit actions. Nested records use the owning resource’s save policy.

Keep the canonical baseline, working input, and submitted snapshot separate. Compare editable paths
under the database lock. Objects merge by field. Ordered arrays are atomic unless entries have
independent identities. A late acknowledgement can normalize submitted values while newer edits
remain pending. Identify overlapping changes and retain both values for resolution. Guard navigation
for dirty inputs, staged files, invalid drafts, and outstanding writes.
[Transaction flow](architecture.md#editor-writes)

Use `PersistenceControls` and the shared action row. Keep the form and action labels stable through
submission, feedback, and dependent reads. Keep failures retryable in their original scope. A child
save clears its own persistence state and preserves other pending changes. After an explicit
submission, open the relevant section and focus the first invalid field. Background validation and
autosave preserve scroll, focus, and the open panel.

### Readiness and validation

Derive readiness and field messages from the same missing-field paths. Keep storage validity,
publication readiness, and persistence independent. A saved draft can be incomplete.

| State                                        | Use                                                                                                                                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Optional**                                 | An empty optional section.                                                                                                                                                                       |
| **Ready**                                    | Required inputs are complete, or an optional section has data and no unmet requirement.                                                                                                          |
| **Missing**                                  | A required section or started entry has an unmet requirement.                                                                                                                                    |
| **Missing translations**                     | Shown when editorial requirements are otherwise met and an applicable English or Swedish translation is missing. **Missing** takes precedence when a source field or other requirement is unmet. |
| **Not applicable** and **Not yet available** | The lifecycle excludes the section, or it is waiting for a prerequisite.                                                                                                                         |
| **Not assessed**                             | The data needed to assess readiness is still loading.                                                                                                                                            |

Use amber for missing publication requirements and show specific validation errors in red at the
affected field. Treat a recorded absence, a valid negative answer, or zero as data where the field
allows it. Ignore unused placeholders.

### Entity actions

Place entity actions in the shared header and keep button sizes and positions stable through state
changes. Put restrictions below the action group and operation errors above it. Use the shared
progress bar for asynchronous entity operations and keep scoped feedback near its save action.

Use the shared confirmation dialog for deletion, discarding changes, publication, paid requests, and
consequential lifecycle changes. Name the affected record and describe the consequence. Focus Cancel
initially and return focus to the initiating control on close. Deleting a hike requires typing its
displayed name.

### Automation in the hike editor

- Apply the [candidate order](architecture.md#derived-hike-data) and show available alternatives.
  Stage General, Route, and Geography automation changes with their fields. Previews roll back.
  After a source or lifecycle change, keep progress visible until dependent stages and stays
  refresh. Typing a distance saves it as manual even when it equals the planned distance.
- Treat actual GPX/KML files, reversible removals, and tracking fields as one dirty scope. Preserve
  selections and reuse the receipt identity on retry.
  [Recording imports](track-imports.md#actual-evidence)
- Resolve pending edits before applying a bulk stage or overnight change. Apply each confirmed
  operation through one conditional request and preserve selection. Completed hikes still allow
  stage date and time corrections.
- Require a saved time zone for local timestamp entry. Use saved stays for accommodation searches
  and invalidate results after moving a pin or recalculating. Snapping to a land feature protects
  both the location and accommodation groups.
- Distinguish an ordinary refresh from a confirmed calendar reset. Settle pending edits before
  resetting. The reset can discard stage and stay corrections before rebuilding from the available
  observations.

## Location editing

Use General to edit the optional Czech Markdown description and manage its English and Swedish
translations. Use Location and geography to link a trail template or upload an area polygon.
Optimize polygon is off by default. A failed replacement leaves the saved polygon active and
keeps the optimization choice for Retry. Cancel discards the pending file and resets the choice.
Draft changes autosave. Published locations use explicit section saves.

**Convert to draft** lists all linked published hikes. Confirm to convert them and the location
together, preserving their links and the prepared location gallery. An ongoing hike must finish
before it can become a draft.
When publishing a location, select any eligible linked draft hikes to publish with it. All start
unchecked. If there are no eligible drafts, only the location is offered. Cancel leaves everything
unchanged. If the selection becomes stale, reopen the dialog and review the current list.

Photos opens in **By source**, with separate groups for linked hike photos and direct uploads.
Switch to **Gallery order** to see a numbered grid of visible photos with source labels. In
Photo details, **Move earlier** and **Move later** swap the selected photo with its visible
neighbour, including across sources. Hidden photos keep their positions. Show them again in
**By source**. **Cancel** below the panels restores just the saved order. **Save photos**
persists the sequence on published locations. Drafts autosave.

Linked candidates start hidden.
Showing a candidate or editing its text creates an independent localized copy of the text.
The image files remain shared. Select a maximum of three featured photos across both groups.
You can prepare a gallery, cover and featured photos from a linked draft hike. They stay hidden
on the public site until the hike is published. Private hikes are excluded. Locations can publish
without photos. The public site uses terrain artwork if the selected cover is missing or unavailable.
Hiding a selected photo clears its selections. Removing or replacing the original, withdrawing
the hike individually or moving it to another location retires inherited usage. The hike editor
keeps its usual deletion confirmation.

## Global search and keyboard shortcuts

Command/Ctrl + K opens `/admin/search` and focuses its field. Keep the search header sticky and
account for the mobile visual viewport. The Down key moves from the field to the first result.
Arrows move across primary rows and groups, and Up from the first row returns to the field. Enter
follows the active primary link and Tab reaches nested controls. Announce loading, count, empty
results, and retryable failure in the same status region.

Global search persists its last query and fetches fresh results after navigation or reload. Clear
removes the saved query. Local list filters, sorts, and queries are independent and reset to their
defaults. Search compares names and relationships without case or diacritics, preserves original
spelling in results, and prioritizes exact names, partial names, then direct relationships. Display
a matched translation with its language flag when applicable.

Command/Ctrl + Enter invokes the active entity or Garmin save. In human translation queues it saves
and advances. In the stage review form, adding Shift moves to the previous stage. Menus and dialogs
own keyboard input while open. Keep action hints discoverable and leave destructive actions off
shortcuts.

In an individual hike editor, press Left Arrow for the previous hike or Right Arrow for the next
hike. Navigation follows the Hikes list grouping, sort, search and lifecycle filter carried by the
link from the list. Links without list options use the default Hikes ordering. The shortcuts stop
at either end of the matching list and leave the current hike in place if it is outside those
results. The destination opens the same editor section when available and opens General otherwise.
Pending edits use the usual discard confirmation. Cancel keeps the edits and the current hike.
Editable fields, open popups and controls that use arrow keys take precedence.

In an individual location editor, Left Arrow opens the preceding location and Right Arrow opens
the following one. Navigation follows the Locations directory’s Trails and Hiking Areas groups
across all pages, with the sort, search and location kind carried by the directory link. Direct
links use the default directory order. The shortcuts stop at either end or when the current
location is outside the results. The destination opens the same section when available and
otherwise opens General. The usual discard confirmation protects pending changes. Cancel keeps
the current location and its edits. Editable fields, open popups and controls that use arrow keys
take precedence.

## Tags and tag groups

Use the shared tag selector for assignments and membership. Match tag and group names after three
characters, show applicability conflicts near the results, and retain unavailable matches with their
reason. Successful selection closes the selector and clears its query. A failed selection retains
both. Keep staged assignments in the parent section’s save scope.

Use the shared order rows for registry and member ordering. Mark changes relative to the saved
order, announce drag results to screen readers, and provide undo or revert where available. Keep
global ordering context around filtered results.

## Translation editors

Use Czech, English, Swedish order in source-and-target editors and English, Swedish order in
target-only controls. Target textareas wrap and grow with their content in inline editors and in
human review. Longer editor fields use a language switch with Czech comparison. Page locales are
authored independently. Offer the shared Markdown preview where the field supports Markdown.

Human review queues navigate by entity and field, while retaining individual language states. Save
and advance only after acknowledgement, preserve the draft on failure, and keep saved and
anticipated statuses aligned. Review and protection changes leave unsaved text independent. Paid
model submissions are explicit, separate actions.
[Translation processing](../backend/README.md#translation-processing)

## Garmin inReach

Use the shared sections for tracking status, MapShare connection, and tracking settings. Open
tracking status by default. Show discovery state, current hike, polling cadence, device interval,
last attempt, and useful failure diagnostics. Point age uses the device interval and is independent
of poll health. Preserve the last successful view with a stale indication during refresh failures.

Save connection and tracking settings separately. Keep the password masked by default. The explicit
test checks the preceding 24 hours of the saved feed. A successful empty read counts as a working
connection. Verify the proposed feed before applying a password change during polling. Confirm
arming, disarming, and manual starts. Before arming or starting, verify the saved feed under the
poller’s transaction lock. [Tracking recovery](tracking-recovery.md)

## Field

Field gives the active hike identity and action controls priority on phones. Place Hike overview,
Overnight stays, and Live tracking below the hike status. Put elapsed time and distance first. Use
unrounded distances for progress and whole kilometres for display. If a stage is active, show its
position as completed stages plus one against the selected total, including on reverse itineraries.

Show the current unconfirmed night first, then unreviewed confirmed nights from newest to oldest.
Number by the hike’s local calendar dates and preserve gaps. Offer a manual overnight report only
when there is no active stay or pending review. Confirm bypass of the inactivity threshold and
rejection of a detected night. Hide departure age while a stay is active.

Require the hike name and explicit confirmation to complete or cancel a field hike. Put
developer-only replay controls after the live panels. Dev tools are available in LOCAL and share the
Field and map playback conventions. [Tracking and replay](dynamic-maps.md#local-replay)

## API access

Open **System → API access** to create, inspect or revoke an editorial credential. Choose Read hikes, Read locations or both for discovery. Either write permission selects and locks Read for that entity. Clearing both writes in a group leaves its Read selected and editable. Existing hike credentials retain their original scope. Published writes can change visible content immediately. Use separate credentials when integrations need independent revocation. Run `make data/content/config` and paste the one-time token at the hidden prompt.

Expand a credential to see each granted permission with its reference icon, followed by dates and actions. Credentials and events use the same read-only field layout as Garmin inReach. **View activity** opens the Access log filtered to the credential, including after revocation. Use **List options** to filter by credential, outcome and inclusive client-local dates. **Reset list** restores the full log. Items per page, Previous and Next use the same controls as the ordered lists. Expand an event for the affected hike, trail or hiking area, environment, request ID and reason. Operational timestamps, expiry, retry windows and retention use UTC. Hike scheduling keeps its existing timezone behavior. Events expire after 90 days. [Delivery workflow](../tools/editorial/README.md)
