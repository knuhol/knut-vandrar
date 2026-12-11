# Architecture and dependency checks

The repository test suites run these checks against the application and against small failing examples.

| Check | What a failure identifies |
| --- | --- |
| Python import graph | A domain importing an HTTP adapter, FastAPI or Starlette, a runtime import cycle, or an exception that can now be removed. The check follows package-relative and function-local imports. Type-only imports still obey the domain boundary and do not create runtime cycles. |
| Frontend import graph | A chain from an admin entry into public styles, a public entry into admin styles, or a client entry into private environment reads and server-only modules. Type-only references disappear at runtime. Server components can render a declared client component. ESLint also reports direct restricted paths and import cycles during development. |
| Python dependency parity | A runtime, development or build pin that disagrees with the constraints, drift in the runtime requirements file, or an installed dependency that fails its active requirements. The check follows declared extras and evaluates platform markers in the active interpreter. Build-system pins apply to the isolated build environment. |
| npm dependency parity | An inexact direct version or a difference between the frontend dependency trees resolved by the workspace and standalone locks. Compare package versions, integrity, dependency edges and supported platforms at their resolved locations. Hoisting and inactive optional peers are supported. |

## Existing boundaries under consolidation

The backend import check records each allowed transport dependency by its full symbol in `tools/check_architecture.py`. Database request wiring and the Garmin connection adapter retain their existing FastAPI imports. The graph also records the existing deferred imports for evidence reconciliation and field acknowledgements. Hike editing, tag assignments, translation writes and image encoding have no transport exceptions. Remove an entry when its final caller moves. An unused exception fails the check.

The frontend owners share the developer accent variables across both surfaces. The existing `Flag` component owns a neutral stylesheet for flag image geometry. Admin uses it for the language indicator. The check permits that exact component-to-stylesheet import and still checks the stylesheet’s dependencies. Review both names during the SCSS Modules migration. Shared focus behavior can be used by both surfaces.
