# Production browser checks and visual comparison

See [visual acceptance](visual-acceptance.md) for reviewing CI evidence, the required App check,
and release verification. Local `make check-visual` exits nonzero for both failures and pending
review. In `report.json`, `failure` means the run failed. A completed comparison lists the affected
states and any font difference in `reviewRequired`. Only CI defers the review to a separate gate.

Use a local Docker engine with a Unix socket and the repository's pinned Node and Python runtimes. Run `make host-tools`, and install Chromium with `node node_modules/playwright-core/cli.js install chromium`. On Linux CI the installer also uses `--with-deps`.

```sh
make test-browser
make check-visual BASE=origin/dev
```

Both commands build the committed candidate, which defaults to `HEAD`. Set `CANDIDATE` to select another commit and `VISUAL_OUTPUT` to keep the report in a new directory of your choice. The runner prints its output path. Work on rendering can use the paired check to compare the base and candidate on the same Chromium installation. CI builds the base when production inputs change. Documentation-only changes still run the candidate’s browser journeys.

The candidate browser follows a public hike in English, Swedish and Czech, opens its gallery with the keyboard, and checks browser history and localized navigation. The admin journey imports a GPX recording into a new hike, edits its titles and tags, reopens the saved draft and publishes it. A signed-out reader opens the published hike and sees the recorded statistics. The browser also checks session rejection, the admin proxy route allowlist and the SVG sandbox policy. The production build checks that the navigation provider was compiled and that a synthetic private value stays out of the bundle. Fixture services bind to loopback with temporary databases, media and authentication. The browser uses synthetic tiles, and the fixture starts without scheduled or paid workers.

The regular captures cover a Czech phone viewport and an English desktop viewport, with representative public, editor and Field screens. Both sides use the same synthetic content and images. Compare the paired screenshots and the highlighted pixels in `differences/` when `report.json` flags a change. The comparison flags a region when more than 0.2% of its pixels change by more than 16 in any color channel. Browser assertions also check for horizontal clipping, theme isolation and a visible keyboard focus indicator.

Each side builds both Dockerfiles' `production` targets from a fresh export of the commit.
Docker uses that revision's build exclusions, root `.npmrc` and standalone frontend lockfile.
The browser connects through a loopback HTTPS proxy to the image's own frontend entrypoint and
command. The runner supplies a fixed clock, synthetic credentials and fixture URLs. It checks
the actual container's compiled output and fonts. The backend image runs the SQLite fixture
in place of its PostgreSQL startup command. No ordinary application volumes are mounted.
Temporary containers, image tags and the private network are removed after the run. Docker
can retain its normal build cache.

Builds use the WOFF2 fonts committed with each revision. The comparison reports their content hashes as well as screenshot differences. When updating a font, update the content hash in its filename, the stylesheet and any preload that uses it. Keep the upstream license notice with the bundled files. [Font attribution](licensing.md#third-party-materials)

For a rendering change that needs more detail, run the underlying command with full commit IDs. `--matrix full` adds Swedish, extra widths, enlarged text, forced colors and navigation timings. Use `--breakpoint PX` to check the widths on either side of a specific breakpoint.

```sh
backend/.venv/bin/python tools/tests/visual/compare.py \
  --base "$BASE_SHA" --candidate "$CANDIDATE_SHA" \
  --output tmp/visual-comparison --matrix full
```
