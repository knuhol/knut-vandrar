# Architecture decisions

These decisions explain why a change crosses a boundary. For the modules and tests behind each rule, see [Follow a hike through the application](architecture.md).

## Isolate development storage by generation

The [deployment and operations selector](../scripts/vps-compose.sh) gives
each development generation its own Compose project. Reusing the earlier
project would let a rebuild replace the stopped recovery containers. A
temporary volume override could also leave the next backup reading the
wrong database. The [development overlay](../docker-compose.vps.dev.yml)
names the three external stores explicitly so a missing store stops startup.

**Cost.** Operators provision matched stores and enable routing separately.
Retaining both projects needs disk space. Only one can use the development
port and routes at a time. See [VPS deployment](vps-deployment.md).

## Give Beta its own database history

Continuing the Alpha migration chain would couple every new installation to data repairs, historical encoders and assumptions about old stores. Running both generations against one schema would also make the previous application an unreliable recovery path.

The [Beta baseline](../backend/alembic/versions/beta_initial.py) creates `beta_001` in an empty PostgreSQL database with reference data. Later changes use incremental migrations. Existing content crosses generations through a verified transfer into a separate destination. Stamping an Alpha database with a Beta revision skips that work.

Beta retains the active translation configuration, field state, history, jobs and approvals. Historical translation profiles and their ordered glossaries stay recoverable by original ID in the matched private Alpha archive. A reconstructed KML carries different evidence from an original upload. Keep that distinction and preserve normalized observations at their physical keys.

**Cost.** Recovery requires space for both generations and a matched application, database, file inventory, configuration and keys for each. After a switch, reconcile any later writes before reopening the previous generation. See [database generations](database-backups.md#database-generations), [media transfers](media-transfers.md) and [migration tests](../backend/tests/test_migrations.py).

## Let components own their appearance

Page-level utility overrides make a shared control hard to change safely. A single global theme also lets public typography and interaction states leak into admin dialogs rendered through portals.

Public components own colocated SCSS Modules. [Tokens](../frontend/src/styles/tokens.css) supply shared values and [interaction rules](../frontend/src/styles/_public-interactions.scss) keep links, focus and hover behavior consistent. In [Heading](../frontend/src/components/Heading/Heading.tsx), `as` sets the document hierarchy and `variant` selects typography. Use a parent element for surrounding layout. Admin and Field own their [MUI theme and interaction rules](admin-ui.md), including portals.

**Cost.** A new shared appearance requires a deliberate component decision. Changes to shared tokens can also affect responsive image selection. Review the [production browser comparison](browser-visual-baseline.md) across the affected surfaces and viewport sizes.

## Select one configuration source per target

Allowing each tool to discover environment files independently makes a command depend on its working directory and on values left in the shell. It also makes it easy to send a server value into a browser build.

The [resolver](../scripts/config.py) runs pinned dotenvx privately, validates one root input and supplies each process with its own settings. Local development uses an ignored `.env`. Tests use synthetic values from `.env.example`. Deployment targets keep separate versioned ciphertext and privately held keys. An unprovisioned target fails validation. Browser origins, published host ports and internal service addresses have different consumers.

**Cost.** Local changes require refreshing the generated service settings. The [storage guard](../scripts/local_storage.py) verifies the checkout binding before writers start. A deployment needs a retrievable matching key for each retained configuration revision. Rotating a dotenvx key leaves the separate key protecting stored Garmin credentials unchanged. See [configuration and recovery](configuration.md).

## Separate integration from release

Deploying every feature merge would couple routine review to access to the deployment environments. Internal pull requests use disposable resources. The [review policy](code-review.md) assigns independent review by risk and reserves application merges into `dev` and `main` for the owner.

The owner squashes a feature into `dev` and promotes `dev` to `main` by rebase and merge. The [workflow](../.github/workflows/ci.yml) checks event identity and runs validation before automatically deploying the current eligible PR head to development or the current `main` push to production. Rebasing can change commit IDs. The next promotion compares ordered trees, authors and messages to recognize work already on `main`. The same [read-only verifier](../scripts/verify-promotion.py) checks the merged result and reports both branch tips.

**Cost.** A green build alone cannot release a revision. The owner must maintain the environment restrictions and keep deployment authority separate from agent credentials. See the [deployment guide](vps-deployment.md) for the controls and recovery path.
