# Engineering standards

Use the existing Next.js, FastAPI, SQLAlchemy and Alembic boundaries. Keep HTTP adapters responsible for requests, identity and responses. Put shared business rules in their domain and give each coordinated write one transaction owner. FastAPI owns the API contract. Regenerate the feTS client schema after a contract change. [Architecture](architecture.md)

Prefer standard tools and native platform features. Keep an existing mechanism when it meets the need. Before replacing it or materially expanding infrastructure, explain the actual problem, simpler alternatives and the cost of maintaining each option. Count supporting scripts, tests, configuration and documentation as part of the solution.

## Readability

Make the ordinary path recognizable on a short scan. Use guards, name domain decisions and keep side effects and cleanup visible. Keep cohesive calculations together. Extract a helper when the name conveys a distinct responsibility and lets the reader follow the caller. Share code where callers follow the same rule. Review complexity, nesting, responsibility and duplication in context.

- Use explicit branches in Python. Use comprehensions for straightforward transformations and loops for traversals with domain decisions. Separate a return after several steps, and keep `elif`, `else`, `except` and `finally` with their preceding block. Name genuine module constants in `UPPER_SNAKE_CASE` and use `snake_case` for variables and functions. Use annotations in the implementation so mypy checks the actual code.
- Use direct choices and natural conditional JSX in TypeScript. Name compound decisions and substantial types. Use `camelCase` for ordinary bindings and `PascalCase` for components and types. Use `UPPER_SNAKE_CASE` for literal module constants. Preserve framework exports and wire keys. Separate an exported function from preceding code.
- Keep React state, effects, handlers and rendering easy to follow. Use effects to synchronize with external systems. Keep memoization where a caller relies on identity or measurement supports it. Keep localized copy in the message files. Follow the [frontend conventions](../frontend/README.md#public-interface).
- Colocate camelCase SCSS Modules with their owners. Use design tokens and keep selectors shallow. Retain the order that the cascade requires. Explain global selectors, vendor overrides and necessary important declarations. Use Prettier for formatting.
- Preserve existing linters, strict types and readability controls. Fix diagnostics in the checked source and keep the affected paths in scope. Measure changed responsibilities where relevant with `make analyze` or `make analyze-changes BASE=<commit>`. The reports inform a review. A threshold alone never requires a split.

Ruff, mypy, ESLint, TypeScript, Prettier and Stylelint run through `make check`. The Python source check covers conditional expressions, return and clause layout, and literal constants. The Python and web directive checks prevent source from bypassing the configured rules. The frontend ownership check follows client/server, public/admin and Sass imports. Production verification checks the React Compiler transform for the navigation provider. Keep the existing compliant and failing controls when changing any of these checks.

## Dependencies and runtime

Use `.nvmrc` for Node and `.python-version` for Python. Pin direct dependencies and update both npm lockfiles when changing manifests. Install Python dependencies with `backend/constraints.txt` so host, CI and containers use matching versions. Use Tabler for general-purpose icons and reuse existing semantic icon definitions.
