# Engineering standards

## Project boundaries

Keep the Docker-first Next.js, React, TypeScript and FastAPI, SQLAlchemy,
Alembic architecture simple as it grows. Centralize configuration and routing.
Keep page-specific behavior out of generic components. Preserve Compose build,
hot reload and health checks. Follow [configuration](configuration.md) for
public browser values, host ports and internal addresses. FastAPI owns the
API contract. Regenerate the feTS schema and verify it after a contract change.

- Pin every direct npm and Python dependency to an exact stable version. Never introduce caret, tilde, wildcard, or dependency version ranges. Update both npm lockfiles with manifest changes. Pin Python transitive dependencies in `backend/constraints.txt` and use it for all installs. Python runtime compatibility constraints are not dependency pins.
- `.nvmrc` is the only source of the Node runtime version. `.python-version` is the only source of the Python runtime version. Docker and CI must read those files; do not duplicate runtime versions elsewhere.
- Preserve ESLint rules and their severity/options whenever possible. Change only what is necessary for dependency compatibility, and explain any such change. Fix application violations instead of disabling checks.
- Use Tabler as the sole general-purpose icon library. Reuse shared semantic icon definitions and prefer native variants. Follow the design conventions for size, colour and stroke weight. Obtain explicit owner approval before adding a competing dependency for functionality already covered.

## Write a change someone can follow

Start with the business rule, its owner and the behavior a user can observe.
The [architecture guide](architecture.md) traces a public request and an editor save.
Keep an HTTP adapter responsible for identity, request data and the response.
Put a rule shared by the API, a worker or a CLI in its domain. Give the
operation that coordinates a write responsibility for its transaction.

- Name the decision and units. A poll interval in seconds and a tracking
  interval in minutes describe different clocks. Preserve those distinctions
  in identifiers, types and boundary tests.
- Keep the ordinary path easy to read. Handle invalid input early. Separate
  pure calculations from network reads, database writes and file publication.
  Document a side effect where the caller needs to know how to recover.
- Share code when the callers follow the same rule. A planned template
  and a recording both accept GPX, but their [ordering rules](track-imports.md)
  differ. Share archive validation and name each ordering decision separately.
- Explain why a constraint exists. For instance, checking a saved receipt
  before freshness lets the editor recover a successful save after losing
  its response. A comment repeating the function name adds little.

Use [observable tests](quality.md) with a deterministic clock and synthetic
inputs. Exercise boundaries and failures as well as a normal result. Choose
cases that fail if a key decision is skipped or reversed. Fake the provider
at the network boundary. A concurrency claim needs the native database.
When simplifying tests, keep the same guarantees and time limits.

Update the owning guide and verify its examples in the same change.
Record consequential alternatives and their costs in [decisions](decisions.md).
See [review authority](code-review.md) before changing an established rule. The
normal feature-branch and PR workflow is part of authorized implementation work.

### Readability

A brief scan should give a reader confidence that they can follow a function
when they need it. Start with the normal path. Keep a cohesive calculation
or traversal together, even when it takes several steps. Extract an operation
when its name explains a distinct responsibility and the caller can follow
the result without opening another file.

- Use guards or explicit `if` and `else` branches in Python. Never put a
  conditional expression in a context manager. Make ownership, mutation and
  cleanup visible on both success and failure.
- In TypeScript, use a ternary for an immediately clear choice. Spell out
  compound decisions in procedural code. Keep natural conditional JSX.
- Name intermediate calculations, units and domain values. Unpack coordinates
  and profiles where their parts acquire meaning. Give a complex type a
  domain name when that clarifies the signature. Preserve its precision.
- Give independent validations their own steps. Separate setup, calculations,
  checks, state changes and the result with whitespace where the task changes,
  including inside loops and resource scopes.
- A simple transformation can be a comprehension. Use a loop when traversal,
  calculations, coordinate access and domain rules would compete for attention.

Review the whole operation, including supporting modules. Trace a normal
case and a boundary or failure. Explain where the data comes from, which
step changes it and who releases resources. When a structural measure grows
or crosses a review threshold, record why to keep it, revise it or correct
the measurement. Length and complexity alone never require splitting code.

### Organization and names

Prefer the public operation before its private support. Put the module
description, imports, constants and domain types first when definitions permit.
Keep a transaction, traversal or resource lifetime understandable in one place.
Use names that identify the operation, predicate, collection or unit. Preserve
wire keys and framework exports.

Use snake_case for Python functions and variables, camelCase for ordinary
TypeScript bindings, PascalCase for types, classes and React components.
A leading underscore marks Python private declarations. Use UPPER_SNAKE_CASE
for genuine constants. A single module binding to a scalar literal qualifies,
including a signed number. Python also checks literal arithmetic marked
`Final`. The [Python source check](../tools/check_readability.py) scans
tracked and visible untracked modules and stubs, including scripts and tests.
One leading underscore is allowed for private constants. Alembic's four
revision metadata names are reserved in its versions directory.

Keep local bindings, clients, runtime objects and reassignable variables
in ordinary case. Review computed values and fixed collections by meaning.
The check does not evaluate expressions, imports or dynamic assignments.

Prefer accurate domain types, named compound results and substantial component
props declared separately. Reuse models and generated API types. A small tuple
with obvious parts needs no wrapper. Keep strict mypy and TypeScript checks.
Document a consequential contract that a caller cannot infer, including units,
ownership, side effects, cancellation and recovery. Use Google-style Python
docstrings or JSDoc. Add sections or tags only when they convey more than the
signature. Ordinary helpers and straightforward JSX need no boilerplate.

### Paragraphs, rendering and styles

Keep linked branches together, including exception handlers. Give the return
its own paragraph after several steps. A trivial operation may stay together.
Leave a blank line before an exported function when another statement precedes it.

Compose React components around what is rendered. A typical reading order is
context, state and hooks, derived values, effects, handlers, then rendering.
Respect hook and dependency order. Use effects to synchronize external systems.
Keep simple inline callbacks. Name substantial decisions. Keep manual memoization
where a consumer relies on identity or measurements support it. Avoid speculative
providers, barrel files and generic hooks. Use the [public interface guide](../frontend/README.md#public-interface)
and [admin UI guide](admin-ui.md) for the applicable surface.

Use descriptive camelCase SCSS Module classes. Group related declarations
with whitespace. Preserve cascade, shorthand order and shared mixins. Prefer
shallow selectors and at most three nesting levels. Explain necessary global
selectors and important declarations. Prettier owns formatting. Do not sort
properties automatically or reorganize readable styles to satisfy a metric.

### TypeScript and JavaScript checks

The [web source check](../tools/check_web_policy.mjs) reads the Git inventory,
including new files. It checks simple module-level `const` literals through
assertions, `satisfies` and signed numbers. Next page, layout and route settings
keep their framework names when exported from an actual entry point.
JSX and TSX files and JavaScript files containing JSX under frontend source
use PascalCase apart from Next file conventions. Private folders do not
define routes. The same check rejects source directives that opt out of
lint, formatting, typing or compilation.

The [frontend ESLint configuration](../frontend/eslint.config.mjs) requires
a blank before exported functions and returns after two statements in a
block. It rejects directly nested choices in procedural code. A conditional
that renders JSX can still select a component in another branch. Check that
a complex decision has a domain name and that a rewrite preserves the order
and conditions under which work runs. ESLint checks literal user-facing JSX
copy and common display attributes, including static templates and type
assertions. Review constructed text, translations and props with mixed
roles such as `label`, which can also carry a field key. Ambient declarations
mirror external names.

Run `node tools/check_web_policy.mjs` at the root and use the installed
ESLint, Prettier, TypeScript and Jest tools from `frontend` for focused checks.
The repository commands and CI also check source ownership and imports.

The Hooks rules cover both standard and module-specific file extensions.
The repository tests verify the generated icon loader and its assets against
the pinned Tabler package. Run `node frontend/scripts/generate-icon-registry.mjs --check`
to diagnose a mismatch without replacing files.

### React Compiler

The Next production build uses inference and preserves existing manual
memoization. Keep resource owners, cleanup and stable identities explicit.
A compiler skip can be valid. Before removing a memo, trace its consumers
and effect dependencies, compare changed and unchanged inputs and check
the production build for extra requests, subscriptions or renders. Keep
the existing memo if that comparison leaves an identity requirement open.

The [production check](../tools/check_compiler.mjs) inspects the home page's
navigation provider in its browser chunks. It verifies one known transform.
A runtime symbol alone cannot prove that the compiler optimized a component.
If a Next upgrade or routing change alters this output, compare enabled and
disabled builds and update the check and controls together.

### Stylesheet checks

From the repository root run `node tools/check_frontend_boundaries.mjs`
for case-sensitive SCSS Module ownership and public versus admin imports.
Keep application styles and their local dependencies inside `frontend/src`
so the import graph and Stylelint inspect the same files. The check copy
includes hidden source folders and rejects environment inputs.
Shared layout entries, public map adapters and page styles have explicit
owners. Keep associated controls inside a feature folder when it owns the
whole operation. A matching import identifies the owner. Review additional
consumers and computed paths. The checker follows static Sass imports and
CSS Modules composition but cannot resolve generated references.

Exercise responsive layouts on both sides of each breakpoint. Also test a
narrow parent on a wide viewport and long localized content. Check actual
text bounds for overlap, including when a grid item shrinks to zero width.

From `frontend`, `npm run lint:styles` runs the mandatory Stylelint checks.
The project command includes hidden source paths. Run
`npm run lint:styles -- --warnings` to see additional review warnings.
Check token choices, nesting, global selectors and cascade
order in context. Class-name checks allow vendor spellings. Only use them
for actual vendor markup. The lint configuration verifies precise conditions
for reduced motion, hidden streamed content and vendor inline overrides.
Do not add inline suppressions or run an automatic property sorter.
Prettier owns operator spacing and line breaks. Review unknown pseudo-classes
in SCSS until Stylelint can check an unknown pseudo after an attribute
selector without crashing. Retest that input when upgrading.

### Python conditional expressions

Use explicit branches or a guard. `make lint` and `make check` run the
[Python source check](../tools/check_readability.py) on every tracked module
and stub, plus new files visible to Git. The same inventory goes to Ruff,
including scripts, tools, tests and migrations. An existing violation fails
even without a diff. The AST check rejects `ast.IfExp` in every position.
Ordinary `if` statements and comprehension filters are allowed. Ruff SIM108
is off because it suggests conditional expressions. SIM110 can hide validation
decisions in a generator, so explicit validation loops remain valid.

Separate a return after two or more statements in its own block with a blank
line. A docstring does not count. A comment immediately before the return
already separates it. Keep `elif`, `else`, `except`, `except*` and `finally`
attached to the preceding block. The check uses tokens so examples inside
strings and comments cannot trigger it. Review other paragraph boundaries
for changes in purpose.

## Architecture and dependency checks

The repository test suites run these checks against the application and against small failing examples.

| Check | What a failure identifies |
| --- | --- |
| Python import graph | A domain importing an HTTP adapter, FastAPI or Starlette, a runtime import cycle, or an exception that can now be removed. The check follows package-relative and function-local imports. Type-only imports still obey the domain boundary and do not create runtime cycles. |
| Frontend import graph | A chain from an admin entry into public styles, a public entry into admin styles, or a client entry into private environment reads and server-only modules. Type-only references disappear at runtime. Server components can render a declared client component. ESLint also reports direct restricted paths and import cycles during development. |
| Runtime selection | A workflow setup action overriding its version file, a hardcoded base runtime in an application Dockerfile, or a literal pip install missing the backend constraints in CI, Make or the application Dockerfiles. Review shell expansion, wrappers and dynamic paths separately. |
| Python dependency parity | A runtime, development or build pin that disagrees with the constraints, drift in the runtime requirements file, or an installed dependency that fails its active requirements. The check follows declared extras and evaluates platform markers in the active interpreter. Build-system pins apply to the isolated build environment. |
| npm dependency parity | An inexact direct version or a difference between the frontend dependency trees resolved by the workspace and standalone locks. Compare package versions, integrity, dependency edges and supported platforms at their resolved locations. Hoisting and inactive optional peers are supported. |

## Narrow exceptions

The backend import check records each allowed transport dependency by its full symbol in `tools/check_architecture.py`. Database request wiring and the Garmin connection adapter retain their existing FastAPI imports. The graph also records the existing deferred imports for evidence reconciliation and field acknowledgements. Hike editing, tag assignments, translation writes and image encoding have no transport exceptions. Remove an entry when its final caller moves. An unused exception fails the check.

The frontend owners share the developer accent variables across both surfaces. The existing `Flag` component owns a neutral stylesheet for flag image geometry. Admin uses it for the language indicator. The check permits that exact component-to-stylesheet import and still checks the stylesheet’s dependencies. Keep the exception tied to those two files. Shared focus behavior can be used by both surfaces.
