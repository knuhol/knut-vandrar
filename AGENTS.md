# Project instructions

Read the [developer guide](docs/README.md), the [engineering standards](docs/engineering-checks.md) and any instructions scoped to the files you will touch. More specific repository instructions apply within their scope. Keep permissions, the read-only design boundary and the review gates in force throughout.

- State the rule you are changing, its owner, the affected consumers and what could go wrong. Update the owning human guide with the change. Follow the [verification guide](docs/quality.md) and report the revision, checks, relevant evidence and untested paths.
- Apply the [readability criteria](docs/engineering-checks.md#readability) to complete operations and their supporting modules. In review, explain what makes the flow easy or difficult to follow. Run lint against the reviewed base. Do not suppress a finding or change the check, its baseline or its wiring to obtain a pass.
- Keep generated content reproducible. Seek owner approval before adding unapproved dependencies, changing an established product rule, design or engineering standard, or crossing an authority boundary. Review consequential changes under the [merge policy](docs/code-review.md).

- Provide one-time operational instructions only in chat. Do not put them in repository documentation.

- Non-scalable solutions are not acceptable. Assume the project will grow significantly when introducing any solution. Keep shared behavior extensible, centralize routing and configuration, and avoid page-specific special cases in generic components while keeping the architecture simple.
- Keep the Docker-first Next.js/React/TypeScript frontend and FastAPI/SQLAlchemy/Alembic backend architecture simple.
- Pin every direct npm and Python dependency to an exact stable version. Never introduce caret, tilde, wildcard, or dependency version ranges. Update both npm lockfiles with manifest changes. Pin Python transitive dependencies in `backend/constraints.txt` and use it for all installs. Python runtime compatibility constraints are not dependency pins.
- `.nvmrc` is the only source of the Node runtime version. `.python-version` is the only source of the Python runtime version. Docker and CI must read those files; do not duplicate runtime versions elsewhere.
- Preserve ESLint rules and their severity/options whenever possible. Change only what is necessary for dependency compatibility, and explain any such change. Fix application violations instead of disabling checks.
- Use the ignored root `.env` for local configuration. Preserve existing values. Keep `.env.example` synthetic. Follow [configuration and key custody](docs/configuration.md) for the tracked deployment files. Only owner-authorized dotenvx ciphertext and approved public metadata belong there after provisioning. Never print secrets or commit plaintext secrets, local inputs or private keys.
- Centralize backend and frontend configuration. Only intentionally public browser values may use `NEXT_PUBLIC_`. Distinguish browser URLs, host ports, and Docker-internal service addresses.
- Keep FastAPI as the API schema source of truth. Regenerate the checked-in feTS schema when API contracts change and verify reproducibility.
- Preserve persistent database data. Back up and migrate before PostgreSQL major upgrades; never remove volumes without explicit authorization.
- Keep `docker compose up --build` working, with frontend/backend reload and health checks.
- Verify changes with checks relevant to the task. Do not start, restart, or check running Docker containers automatically at task completion. Run Docker container verification only when the user explicitly requests it; if task scope suggests it is needed, ask first. Avoid redundant test runs after checks pass unless something changes.
- Use Tabler as the sole general-purpose icon library. Reuse shared semantic icon definitions and prefer native variants. Follow the design conventions for size, colour and stroke weight. Obtain explicit owner approval before adding a competing dependency for functionality already covered.
- Do not commit, push, publish, or send messages to others without explicit authorization.
- Inspect existing work and preserve unrelated changes. Use `rg` for searches and report changes, verification, and remaining limitations clearly.

For every admin UI change, including shared admin code, new features and refactors, read and follow [the admin UI guidelines](docs/admin-ui.md) and [the scoped admin instructions](frontend/src/app/admin/AGENTS.md) before editing.

## Design repository access

The linked design repository is a strictly read-only reference for application implementation agents.

Agents may:

- Read design documents and component libraries.
- Inspect Pencil mockups.
- Read design variables, assets and documentation.
- Compare application rendering against approved designs.

Agents must never:

- Modify or save Pencil documents.
- Modify design components or variables.
- Regenerate reference screens.
- Synchronize designs with application changes.
- Modify design repository documentation or AGENTS.md.
- Create, delete, rename or move design files.
- Commit or push changes to the design repository.

Write access is permitted only when the owner explicitly authorizes modifications to the design repository as part of a dedicated design creation, revision or synchronization task.

Authorization to implement an application feature does not imply authorization to modify its design references.

If implementation reveals a discrepancy or a required design change, report it to the owner. Never silently update the design to match the implementation.

This restriction applies even when the design repository is writable and Pencil editing tools are available.

Do not interpret general instructions to complete, verify or synchronize an implementation as authorization to modify design files.

## Admin visual isolation

The admin design system is authoritative. Reuse shared components, theme tokens and approved variants. Keep dimensions, typography and visual variants in the shared component or theme. Obtain explicit owner approval before adding a variant. The only approved admin text-button sizes are standard (44 px) and small (30 px). Use the shared MUI alert style across admin and Field. Use one neutral dark alert background and communicate severity through the icon and text colours.

Use the shared page loading boundary for every admin workspace, including Field admin. Keep navigation and the shell visible and use the shared neutral spinner after a 150 ms delay while the initial presentation data is loading. Reveal the page together. Keep background and on-demand reads independent of the initial page, preserve mounted content and drafts during refresh, and give initial failures the shared error with Retry.

Keep visible content and the established interaction lock during a save. Use the horizontal save-progress bar and the shared section footer spacing. Keep unavailable panels at their normal surface and accent colours. Disable only unavailable controls and show the reason in shared helper text.

All admin editors use the shared validation, dirty-state and save-state infrastructure. Highlight invalid controls and show a specific error beside each field with Check highlighted fields next to the corresponding save action. Reflect pending changes at the affected panel, page and save controls. Derive changes from the last acknowledged baseline and preserve the draft after failed validation or saving. New editors inherit these behaviors. Alternative presentation or persistence behavior requires explicit owner approval and a centrally implemented reusable solution.

Use sentence case and the shared admin required-field convention in all forms. At rest, required fields use medium (500) primary text and a rounded 2 px left border in the panel’s semantic colour. Optional fields use regular (400) secondary text at the same size and the standard outline. Highlight all sides on hover. Keep dimensions fixed, measure padding from the inner border and preserve validation and accessible required semantics.

The admin owns its stylesheet entry, MUI dark theme, Roboto typography, dimensions, shape and interaction states. Keep public stylesheets and public visual tokens out of admin, including portal content. The public design-token, typography, card, text-link and bright-orange focus conventions below apply to the public frontend. Behaviour-only accessibility helpers may be shared. Follow the scoped admin instructions for semantic colours and keyboard focus. Use the approved Locations listing as the reference for admin row density, readable type and relationship interactions.

## Frontend instructions

- Maximize server rendering and keep page loading fast. On the public site, do not add page loading indicators, progress bars, spinners, or artificial delays. Requests for a page loading animation mean subtle entrance animations for content near the top of the screen, using CSS where possible without waiting for hydration and respecting reduced-motion preferences.
- Add a subtle CSS entrance animation to the top content of every new public page. Reuse the shared `content-enter` utility or `PageHeader` entrance option and the `--duration-entrance` token so timing stays consistent across pages. Respect reduced-motion preferences and never wait for hydration or add artificial delays.
- Keep public stylesheet entries limited to tokens, resets, typography, shared interactions and framework integration.
- Use the frontend design-token CSS file as the source of truth for spacing, font sizes, colors, and other design values. Never hardcode these values when a token exists. If a needed token does not exist, add a reusable variable to the token file instead of introducing a one-off value.
- Put component-specific styling in a colocated SCSS Module named after its React component, such as `Heading.tsx` and `Heading.module.scss`. Keep global selectors and styles out of component modules unless they are required for that component.
- When a component has multiple files, such as its React file and CSS Module, place them together in a folder named after the component.
- Name React component files with an uppercase initial letter.
- Add a blank line before every `export function` declaration.
- Use blank lines to visually separate related logical sections of code and make it easier to scan.
- Keep generic components in `frontend/src/components` limited to components shared across the site. Put site-specific components in the app directory near the `page.tsx` that uses them.
- Never hardcode English UI text in components. Add UI strings to the locale message files and provide initial translations for every supported locale.
- Keep the `heroEyebrow` brand line semantically aligned across Swedish, English, and Czech; it describes long-distance hiking.
- Avoid repeated UI and logic; extract reusable components when that makes the code clearer.
- Build toward a component library: prefer configurable shared components, such as buttons, over repeated hardcoded implementations.
- Shared UI library components (such as buttons, headings, and headers) must own their styling to keep the site consistent. Do not expose or pass custom `className` or `style` props, including through inherited DOM props or prop spreads. `Heading` accepts a semantic `variant` for typography and `as` for its document level. Use explicit, reusable variants defined by the component for other supported visual differences, and native wrapper elements for surrounding layout and spacing.
- `Button` and `ButtonLink` must share common styling, with `primary` and `secondary` variants differing only in colors and a separate `size` prop controlling dimensions and text size. Keep pills in separate `Pill` and `PillLink` components, never as a button variant.
- Use the shared public interaction mixins in `frontend/src/styles/_public-interactions.scss`. `interactions.css` owns shared focus, motion, links and accessibility helpers. Use HikeCard's lift-and-shadow hover pattern for interactive cards without changing their backgrounds or borders. Text links must share the global green color and green underline on hover and keyboard focus while retaining their individual resting styles; button, pill, and brand links keep their own component styles.
- Keep keyboard focus visible with the shared bright-orange `:focus-visible` outline. Use `focus-inset` where overflow would clip the outline. Chapter headers use their orange marker and arrow for keyboard focus, with a system-colored outline in forced-colors mode.
- Use the shared `FocusIndicator` to suppress focus decoration after touch input, including when a modal opens or a menu restores focus. Preserve actual focus management for dialogs and menus, and restore the visible indicator when keyboard input resumes. Limit hover-only decoration to devices that support hover so it clears after touch interactions.
- When a tap or click closes a chapter, release focus from its header after the closing animation finishes. Release it immediately if reduced motion skips the animation. Keep focus on the header when closing with the keyboard.
- When refactoring or cleaning up, check for files and other artifacts that are no longer used and remove them when safe.

## Image delivery and motion

- On a cold direct visit, measure image bounds and `scrollY` separately. Repeat reloads from the top and from an existing scroll position in the environment where the bug occurs. A stable image box or empty layout-shift trace can coexist with browser scroll anchoring. Keep About’s scroll-anchoring override scoped to its article.
- Use `RevealImage` for intentional fades. Establish the initial opacity in CSS before any image pixels can paint and reveal once the image is ready. Keep reduced-motion and no-script visits immediately visible. Avoid document-wide load listeners that start a fade after an image has already appeared. Keep gallery slide motion independent of the image reveal.
- Send the hike masthead before awaiting gallery, map, and adjacent-hike requests. Keep the displayed and prefetched responsive URLs identical. Prefer the stored mobile, desktop WebP, or wide AVIF variant for the viewport. Use content-versioned URLs for immutable browser caching. Keep background prefetch concurrency bounded and prioritize an explicitly selected hike.
- Verify image changes with a cold direct browser visit, a deliberately delayed image, and reduced motion. Check the sequence of opacity and scroll positions instead of relying on a screenshot of the final state. Measure representative encoded files before changing quality or dimensions.
- Check [database generation and revision](docs/database-backups.md#database-generations) before using media tools. Keep archives, code and destinations matched. Preserve original bytes. Use the [media guide](docs/media-transfers.md) for authorized backfills. Never stamp an existing database across generations.

## Linear development workflow

When instructed to implement a Linear issue:

1. Retrieve the issue and its requirements from Linear.
2. Verify that the issue is in Todo.
3. Check that the working tree is clean. If not, stop and ask for instructions.
4. Fetch the latest changes from origin.
5. Create and check out a new branch from `origin/dev`, using the exact branch name provided by Linear.
6. Move the issue to In Progress.
7. Implement the requirements.
8. Run relevant tests and validation.

If the issue branch already exists, ask before reusing it.

When the owner authorizes internal PR delivery, branch from the designated integration branch, commit and push feature work, open internal PRs and apply the [code review and merge policy](docs/code-review.md). Record checks, independent review and owner decisions in the designated evidence register. Confirm the target and reviewed commit before merging. Agents must never merge into application `dev` or `main`, deploy, or connect to a VPS.

Outside that authorization, obtain explicit permission before committing, pushing, opening PRs, merging feature branches or posting to Linear.

Subsequent issue status transitions are handled by the Linear–GitHub integration.
