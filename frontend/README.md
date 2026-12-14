# Frontend

Next.js 16 app using React 19, TypeScript and SCSS Modules. Use [local setup](../README.md#running-it-locally) from the repository root. Start the stack with `make up` for hot reload. Use `make rebuild` after image changes. `FRONTEND_HOST` and `FRONTEND_INTERNAL_PORT` control the container bind address and listen port. `FRONTEND_PORT` controls its host-published port.

Use the Node runtime specified by the repository-root `.nvmrc` and the root Make targets for setup and verification. The configuration launcher supplies each process with its scoped environment. `src/config/public.ts` validates the browser-facing API URL and `src/config/server.ts` selects the server’s API address. Values prefixed with `NEXT_PUBLIC_` are public.

## Public interface

Read the [shared coding standard](../docs/engineering-checks.md#readability) for component flow, naming, typing, whitespace and SCSS. Use [the admin UI guide](../docs/admin-ui.md) for admin and Field, including portal content. Their MUI theme, text, dimensions and colours have a separate owner.

- Maximize server rendering and keep page loading fast. On the public site, do not add page loading indicators, progress bars, spinners, or artificial delays. Requests for a page loading animation mean subtle entrance animations for content near the top of the screen, using CSS where possible without waiting for hydration and respecting reduced-motion preferences.
- Add a subtle CSS entrance animation to the top content of every new public page. Reuse the shared `content-enter` utility or `PageHeader` entrance option and the `--duration-entrance` token so timing stays consistent across pages. Respect reduced-motion preferences and never wait for hydration or add artificial delays.
- Keep public stylesheet entries limited to tokens, resets, typography, shared interactions and framework integration.
- Use the frontend design-token CSS file as the source of truth for spacing, font sizes, colors, and other design values. Never hardcode these values when a token exists. If a needed token does not exist, add a reusable variable to the token file instead of introducing a one-off value.
- Put component-specific styling in a colocated SCSS Module named after its React component, such as `Heading.tsx` and `Heading.module.scss`. Keep global selectors and styles out of component modules unless they are required for that component.
- When a component has multiple files, such as its React file and CSS Module, place them together in a folder named after the component.
- Name React component files with an uppercase initial letter.
- Keep generic components in `frontend/src/components` limited to components shared across the site. Put site-specific components in the app directory near the `page.tsx` that uses them.
- Never hardcode English UI text in components. Add UI strings to the locale message files and provide initial translations for every supported locale.
- Keep the `heroEyebrow` brand line semantically aligned across Swedish, English, and Czech; it describes long-distance hiking.
- Shared UI library components (such as buttons, headings, and headers) must own their styling to keep the site consistent. Do not expose or pass custom `className` or `style` props, including through inherited DOM props or prop spreads. `Heading` accepts a semantic `variant` for typography and `as` for its document level. Use explicit, reusable variants defined by the component for other supported visual differences, and native wrapper elements for surrounding layout and spacing.

`Container` only supplies a centered content width and responsive horizontal gutters. Compose it inside native page sections, with child elements owning their layout and vertical spacing. The shared `main` stays full width; Hero and message pages manage their own layouts without `Container` or viewport-width escape rules.

`Heading` takes the semantic level in `as` and an optional typography `variant` such as `section`, `page` or `hero`. A heading with `as="h2" variant="page"` keeps its place in the document outline while using page-title typography. Native wrappers own surrounding layout and spacing.

`src/styles/tokens.css` is the ordinary CSS source for public design values. Next supplies its named breakpoints to Sass and to responsive pictures and prefetching. Use `@include viewport.from(tablet)` or `@include viewport.below(desktop)` inside an SCSS Module. The backend map and collage palette reader uses the same CSS file.

Public pages, preview and the global 404 import [globals](src/app/globals.css) and the [public layout](src/styles/publicLayout.scss). The `base` layer resets native elements and supplies common focus and reading defaults. Keep the hidden attribute rule in this layer so the hike page can reveal completed server sections when scripting is disabled. Admin owns its separate stylesheet and MUI theme, including portal content.

`Button` and `ButtonLink` share their base styling. Their `variant` controls only colors (`primary` for orange, `secondary` for forest), while `size` controls dimensions and text size (`small`, `medium`, or `large`, defaulting to `medium`). For example, use `<Button variant="secondary" size="small">`. Pill-shaped controls use the separate `Pill` and `PillLink` components, including pagination.

Use `ButtonLink stretched` inside a positioned card to extend the link's click and hover area across the card while keeping a single navigation control. Hike cards use this with `size="small"`; keyboard focus also activates the button's highlighted color.

Shared SCSS interaction mixins live in `src/styles/_public-interactions.scss`. Public layout entries apply the text-link treatment. Card components include the shared hover mixins in their own modules. The shared card treatment preserves HikeCard's lift-and-shadow hover effect for all interactive cards without changing background or border colors. Existing global focus outlines remain on their actual links and buttons. Text links share green text and a green underline on hover and keyboard focus while retaining their resting styles. `data-link-kind` identifies button, pill, brand, and whole-card links so the global text-link treatment does not decorate those entire controls; a card's `data-link-label` receives it instead. The common underline offset comes from `src/styles/tokens.css`.

- Keep keyboard focus visible with the shared bright-orange `:focus-visible` outline. Use `focus-inset` where overflow would clip the outline. Chapter headers use their orange marker and arrow for keyboard focus, with a system-colored outline in forced-colors mode.
- Use the shared `FocusIndicator` to suppress focus decoration after touch input, including when a modal opens or a menu restores focus. Preserve actual focus management for dialogs and menus, and restore the visible indicator when keyboard input resumes. Limit hover-only decoration to devices that support hover so it clears after touch interactions.
- When a tap or click closes a chapter, release focus from its header after the closing animation finishes. Release it immediately if reduced motion skips the animation. Keep focus on the header when closing with the keyboard.

## Image delivery and motion

- On a cold direct visit, measure image bounds and `scrollY` separately. Repeat reloads from the top and from an existing scroll position in the environment where the bug occurs. A stable image box or empty layout-shift trace can coexist with browser scroll anchoring. Keep About’s scroll-anchoring override scoped to its article.
- Use `RevealImage` for intentional fades. Establish the initial opacity in CSS before any image pixels can paint and reveal once the image is ready. Keep reduced-motion and no-script visits immediately visible. Avoid document-wide load listeners that start a fade after an image has already appeared. Keep gallery slide motion independent of the image reveal.
- Send the hike masthead before awaiting gallery, map, and adjacent-hike requests. Keep the displayed and prefetched responsive URLs identical. Prefer the stored mobile, desktop WebP, or wide AVIF variant for the viewport. Use content-versioned URLs for immutable browser caching. Keep background prefetch concurrency bounded and prioritize an explicitly selected hike.
- Verify image changes with a cold direct browser visit, a deliberately delayed image, and reduced motion. Check the sequence of opacity and scroll positions instead of relying on a screenshot of the final state. Measure representative encoded files before changing quality or dimensions.

The homepage and Hikes page read the localized compact collection from `GET /api/hikes/collection`. Cards, the map chooser and the homepage selection use each hike’s returned category. Hikes with a null category remain in the archive and use the neutral presentation. Historical homepage links with `offset` or `multiDayOffset` redirect to the Hikes page.

## Tooling

`@eslint/compat` preserves the React, accessibility, and import plugins while they migrate APIs removed in ESLint 10. The root `.npmrc` enables `legacy-peer-deps` for plugins whose peer declarations still exclude ESLint 10; the Docker build copies that configuration into the frontend image. Renamed Unicorn rules retain their configured severity and options.

After changing dependencies, update both lockfiles from the repository root:

```sh
npm install
npm --prefix frontend --userconfig "$PWD/.npmrc" install --package-lock-only --workspaces=false
```

The standalone lockfile command must load the root configuration explicitly because `--prefix frontend` does not inherit the root project's `.npmrc`.

## Tests

Tests live in `tests/specs`, outside the application routes. `jest.config.mjs` uses `next/jest` for TypeScript, JSX, CSS Modules, and asset handling, and maps the existing `@/` alias. Component tests use jsdom, React Testing Library, and jest-dom assertions configured in `tests/setup.ts`. Specs that need Node APIs declare `@jest-environment node`.

Run these from the repository root using the Node runtime from `.nvmrc`:

```sh
npm --workspace frontend test              # all specs, including admin integration
npm --workspace frontend run test:watch    # rerun affected specs while editing
npm --workspace frontend run test:ci       # noninteractive, at most two workers
npm --workspace frontend run test:admin    # only the admin specs
```

Date/time tests run in `Europe/Stockholm` to cover winter, summer, and daylight-saving transitions consistently on every machine. The fractional-hour-offset regression uses a separate Node process with `Asia/Kathmandu`, since changing Jest's virtual `process.env` does not change the runtime time zone.

Scrolling regressions live in `tests/specs/navigation/motion.spec.ts` and use controlled animation frames to cover completion, cancellation, replacement, anchor navigation state, and reduced motion without real-time delays. Markdown chapter regressions live in `tests/specs/components/collapsibleSections.spec.ts`. These replace the former `scripts/test-page-motion.mjs` checks.

The admin integration spec preserves the original HTTP checks. It starts temporary local Next.js and mock API servers with random credentials and throwaway SQLite session storage; it does not need Docker or a running backend. Keep this spec serial within its file and allow its server startup timeout. Use component tests for synchronous components and interactions; async server pages need integration or end-to-end coverage.
