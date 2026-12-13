# Engineering standards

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
inputs. Exercise boundaries and failures as well as a normal result. Fake
the provider at the network boundary. A concurrency claim needs the native
database. When simplifying tests, keep the same guarantees and time limits.

Update the owning guide and verify its examples in the same change.
Record consequential alternatives and their costs in [decisions](decisions.md).
See [review authority](code-review.md) before changing an established rule.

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

### Python conditional expressions

`make lint` and `make check` run an independent [AST check](../tools/check_readability.py).
It rejects new or edited Python conditional expressions (`ast.IfExp`), including
inside a `with` item. Comprehension filters and ordinary `if` statements are
allowed. Ruff SIM108 is disabled because its fix can introduce the prohibited
form. Inline suppressions and formatter or linter exclusions have no effect
on this check.

The check compares Python source and stubs with the reviewed base. An
existing expression can remain while its syntax and source lines are
unchanged in the same file, named scope and enclosing statement context.
Moving a branch into a resource acquisition, renaming its function or
reformatting its lines can require writing it out. New files are checked in full.
See [local and CI comparisons](quality.md#match-a-local-check-to-ci).

## Architecture and dependency checks

The repository test suites run these checks against the application and against small failing examples.

| Check | What a failure identifies |
| --- | --- |
| Python import graph | A domain importing an HTTP adapter, FastAPI or Starlette, a runtime import cycle, or an exception that can now be removed. The check follows package-relative and function-local imports. Type-only imports still obey the domain boundary and do not create runtime cycles. |
| Frontend import graph | A chain from an admin entry into public styles, a public entry into admin styles, or a client entry into private environment reads and server-only modules. Type-only references disappear at runtime. Server components can render a declared client component. ESLint also reports direct restricted paths and import cycles during development. |
| Python dependency parity | A runtime, development or build pin that disagrees with the constraints, drift in the runtime requirements file, or an installed dependency that fails its active requirements. The check follows declared extras and evaluates platform markers in the active interpreter. Build-system pins apply to the isolated build environment. |
| npm dependency parity | An inexact direct version or a difference between the frontend dependency trees resolved by the workspace and standalone locks. Compare package versions, integrity, dependency edges and supported platforms at their resolved locations. Hoisting and inactive optional peers are supported. |

## Narrow exceptions

The backend import check records each allowed transport dependency by its full symbol in `tools/check_architecture.py`. Database request wiring and the Garmin connection adapter retain their existing FastAPI imports. The graph also records the existing deferred imports for evidence reconciliation and field acknowledgements. Hike editing, tag assignments, translation writes and image encoding have no transport exceptions. Remove an entry when its final caller moves. An unused exception fails the check.

The frontend owners share the developer accent variables across both surfaces. The existing `Flag` component owns a neutral stylesheet for flag image geometry. Admin uses it for the language indicator. The check permits that exact component-to-stylesheet import and still checks the stylesheet’s dependencies. Keep the exception tied to those two files. Shared focus behavior can be used by both surfaces.
