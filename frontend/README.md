# Frontend

The web application uses Next.js App Router, React, TypeScript, and SCSS Modules. Next.js serves the localized public site, the authenticated admin interface, and Field. Run the application with Docker Compose using [local development](../docs/local-development.md).

| Area                                | Entry point                                        |
| ----------------------------------- | -------------------------------------------------- |
| Public routing and rendering        | `src/app` and `src/i18n`                           |
| Shared public components and styles | `src/components` and `src/styles`                  |
| Admin and Field                     | `src/app/admin` and `src/admin`                    |
| Public metadata                     | `src/seo`                                          |
| API contract                        | `src/generated/openapi.ts`, generated from FastAPI |

The browser uses `NEXT_PUBLIC_API_URL`. The Next.js server uses a separate internal address for API calls, including authenticated requests. Keep credentials server-side. [Configuration](../docs/configuration.md)

## Public interface

Prefer server rendering and keep client-side state local to the interaction that needs it. Render the hike masthead before slower gallery, map, and neighbouring-hike content. The homepage and Hikes collection use the API’s localized compact collection and the category it returns. Unclassified hikes remain visible with neutral presentation. [Architecture](../docs/architecture.md#public-reads)

- Keep shared components in `src/components` and route-specific components near their page. Colocate related files, use PascalCase component filenames, and store all interface copy in the locale message files. Keep the homepage brand line semantically aligned in Swedish, English, and Czech.
- Use [public design tokens](src/styles/tokens.css) for spacing, type, colours, and breakpoints. Use the existing Sass viewport mixins in SCSS Modules. The public layout owns resets, typography, focus, and shared interactions. Admin and its portals use the separate [admin theme](../docs/admin-ui.md#styling-ownership).
- Let shared components own their appearance through semantic props and supported variants. Use layout wrappers for placement and spacing. `Container` supplies horizontal gutters and a centered content width. `Heading` separates document level (`as`) from typography (`variant`). Use `ButtonLink stretched` for a single card link with a full-card hit area.
- Preserve the visible keyboard focus outline, including when a container clips its edges. Use the shared input-modality handling for touch and keyboard. Preserve real focus management in menus and dialogs. On an accordion close by touch or pointer, release focus after the motion completes. Keyboard closure retains focus on the trigger.
- Use subtle entrance motion for new public pages via `content-enter` or the `PageHeader` option. Respect reduced motion and render useful content before hydration. Keep spinners, progress bars, and artificial delays out of public page-level loading states. The interactive map has its own loading state. [Map rendering](../docs/dynamic-maps.md)

## Image delivery and motion

Use stored responsive variants and content-versioned URLs. Keep the preload and rendered image URLs consistent, bound background prefetching, and prioritize the user’s selected image. Use `RevealImage` for a deliberate fade while keeping images visible in reduced-motion and no-script contexts. Keep image fades separate from gallery navigation motion.

When changing image delivery or entrance effects, check first navigation, delayed images, loaded layout, and reduced motion. Check scroll position separately from image bounds when investigating scroll anchoring. Review visual changes with the owner in the [managed preview](../docs/local-previews.md#agent-workflow).

To preview a new homepage collage, install the host tools and use the local approved gallery. A separate output path preserves the checked-in image.

```sh
backend/.venv/bin/python backend/scripts/generate_hero_collage.py \
  --api-url http://localhost:8000 --output /tmp/knut-vandrar-preview.webp
```

### Locations overview

Support the public Locations interface from 375 CSS pixels. Keep the standard author button and the proportional signature side by side in Czech, English and Swedish.

Selections and chips change immediately, including while a popover remains open. Collapse only hides the categories. After 150 ms without another edit, request matches from the backend. Cancel superseded work and apply a single result to the map, cards and reasons. On failure restore the last successful selection. Clearing all criteria needs no request. Keep locale-alphabetical order within matches and exclusions. Use disclosure timing for the filter section and card movement, and skip motion when requested.

Rating filters offer half stars from 0.5 through 5. Difficulty is an upper bound and the other four ratings are lower bounds. Any clears the criterion, including when a keyboard user moves to the start of the scale. Recorded zeroes are still ratings and remain distinct from missing values.

Align the All locations and Draft locations anchors directly below the sticky header. Only the portrait and button link to the localized About page, with separate focus and hover states. From 641 px, keep the portrait, copy and centered button side by side. The signature and associated-hikes sign-off share a rule. If the last line leaves the mark’s width plus 16 px clear, start the mark 8 px above the paragraph bottom. Otherwise leave 16 px below the paragraph. On phones keep the button and signature beside each other.

Drafts and published locations share cover fallbacks. Mountains use the mountain engraving with the lake palette, lowlands use the lowland engraving with eucalyptus, and unassigned terrain uses the lowland engraving with the neutral palette. Missing or failed photos never change the draft badge or access rules.

Show natural water first, followed by tap water and bottled water, including in filters and exclusion reasons. Public and Admin water sources share [Tabler artwork](src/icons/hiking.ts). Tap water uses `IconFaucet`, bottled water uses `IconBottle`, and natural water uses `IconRipple`. The stored value `shop` appears as “Balená voda (za poplatek)”, “Bottled water (paid)” or “Flaskvatten (mot avgift)”. General resupply ratings remain separate.

### Hiking location logos

TrailFacts serves the original artwork. On a public cache miss, [logoSize](src/hiking/logoSize.ts) checks the API ETag against the location’s image revision. Next.js caches the canvas ratio and preferred width factor by location, revision and algorithm version. Bump the version when changing measurement rules. Draft reads use the viewer’s access and bypass this cache.

Emblems scale with the cube root of the canvas ratio. For SVGs at least twice as wide as tall, Sharp samples opacity on a fixed grid. Horizontal bands in the right three quarters estimate lettering height while allowing a leading illustration. Two similar lines per artwork row use the full row height, including its symbol. These are geometric estimates. Decorative shapes can resemble letters, and unusual layouts, generous padding or live text may fall back to emblem sizing. CSS caps the result to the available space and reserves a contained 2:1 box if measurement fails. No artwork is cropped.

## Tooling

After changing frontend dependencies, update the root workspace lockfile and the standalone frontend lockfile. The standalone command needs the repository’s npm configuration.

```sh
npm install
npm --prefix frontend --userconfig "$PWD/.npmrc" install --package-lock-only --workspaces=false
```

## Tests

Tests live in `tests/specs`, outside the application routes. `jest.config.mjs` uses `next/jest` for TypeScript, JSX, CSS Modules, and asset handling, and maps the existing `@/` alias. Component tests use jsdom, React Testing Library, and jest-dom assertions configured in `tests/setup.ts`. Specs that need Node APIs declare `@jest-environment node`.

Run these from the repository root using the Node runtime from `.nvmrc`:

```sh
npm --workspace frontend test              # all Jest specs
npm --workspace frontend run test:watch    # rerun affected specs while editing
npm --workspace frontend run test:ci       # noninteractive, at most two workers
npm --workspace frontend run test:admin    # only the admin specs
```

Date/time tests run in `Europe/Stockholm` to cover winter, summer, and daylight-saving transitions consistently on every machine. The fractional-hour-offset regression uses a separate Node process with `Asia/Kathmandu`, since changing Jest's virtual `process.env` does not change the runtime time zone.

Scrolling regressions live in `tests/specs/navigation/motion.spec.ts` and use controlled animation frames to cover completion, cancellation, replacement, anchor navigation state, and reduced motion without real-time delays. Markdown chapter regressions live in `tests/specs/components/collapsibleSections.spec.ts`. These replace the former `scripts/test-page-motion.mjs` checks.

Use component tests for editor interactions and synchronous components. Use the [functional browser tests](../docs/quality.md#critical-journeys) for server-rendered pages, sign-in and writes through the admin proxy.

## Editorial credential management

The System navigation entry **API access** uses the existing authenticated admin proxy. Keep the one-time secret in the reveal dialog's component state only. Use client-local date entry and display for credentials and access-log filters. [Admin guide](../docs/admin-ui.md#api-access)
