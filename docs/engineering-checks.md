# Engineering standards

## Architecture and dependencies

Keep HTTP request handling, authentication, and responses in the API layer. Place shared business
rules in domain modules. Coordinate related writes in one transaction. Follow the
[architecture guide](architecture.md) for ownership and application boundaries.

Use the runtimes pinned in `.nvmrc` and `.python-version`. Pin direct dependencies, update both npm
lockfiles when changing frontend dependencies, and install Python dependencies with
`backend/constraints.txt`. Use Tabler for general-purpose icons and reuse existing semantic icon
definitions.

## Readability

Make routine control flow explicit. Name domain decisions and keep side effects and cleanup visible.
Keep cohesive calculations together. Extract a helper when it has a distinct responsibility and its
name makes the caller easier to understand. Share code where callers follow the same rule. Review
complexity, nesting, responsibility, and duplication in context.

| Area       | Conventions                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Python     | Use explicit branches, comprehensions for straightforward transformations, and loops for traversals with domain decisions. Separate a return after several steps, and keep `elif`, `else`, `except`, and `finally` with the preceding block. Name genuine module constants in `UPPER_SNAKE_CASE` and use `snake_case` for variables and functions. Add annotations to the implementation mypy checks. |
| TypeScript | Use direct choices and natural conditional JSX. Name compound decisions and substantial types. Use `camelCase` for bindings, `PascalCase` for components and types, and `UPPER_SNAKE_CASE` for literal module constants. Preserve framework exports and wire keys. Separate an exported function from preceding code.                                                                                 |
| React      | Keep state, effects, handlers, and rendering easy to follow. Use effects to synchronize with external systems. Retain memoization where a consumer relies on identity or measurements support it. Store localized UI copy in message files. [Frontend conventions](../frontend/README.md#public-interface)                                                                                            |
| SCSS       | Colocate camelCase modules with their owners. Use design tokens and shallow selectors. Preserve required cascade order and explain global selectors, vendor overrides, and necessary important declarations. Use Prettier for formatting.                                                                                                                                                             |

## Automated checks

`make dev/lint` runs Ruff, mypy, ESLint, TypeScript, Prettier, and Stylelint. The repository checks
also cover Python conditional expressions and statement layout, source suppressions, and
client/server and public/admin import ownership. Production verification checks the React Compiler
transform for the navigation provider.

Fix diagnostics in the checked source and preserve strict types and existing readability controls.
Keep the passing and failing examples when changing the checks themselves. Use the
[verification guide](quality.md) for test selection and maintainability reports.
