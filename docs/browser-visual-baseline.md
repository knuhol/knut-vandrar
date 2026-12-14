# Production browser checks and visual comparison

Use the repository's pinned Node and Python runtimes, run `make host-tools`, and install Chromium with `node node_modules/playwright-core/cli.js install chromium`. On Linux CI the installer also uses `--with-deps`.

```sh
make test-browser
make check-visual BASE=origin/dev
```

Both commands build the committed candidate, which defaults to `HEAD`. Set `CANDIDATE` to select another commit and `VISUAL_OUTPUT` to keep the report in a new directory of your choice. The runner prints its output path. Work on rendering can use the paired check to compare the base and candidate on the same Chromium installation. CI builds the base when production inputs change.

The candidate browser follows a public hike in English, Swedish and Czech, opens its gallery with the keyboard, and checks browser history and localized navigation. The admin journey signs in, verifies the session boundary and reopens an autosaved draft. The production build also checks that the navigation provider was compiled and that a synthetic private value stays out of the bundle. Fixture services bind to loopback with temporary databases, media and authentication. The browser uses synthetic tiles, and the fixture starts without scheduled or paid workers.

The regular captures cover a Czech phone viewport and an English desktop viewport, with representative public, editor and Field screens. Both sides use the same synthetic content and images. Compare the paired screenshots and the highlighted pixels in `differences/` when `report.json` flags a change. The comparison flags a region when more than 0.2% of its pixels change by more than 16 in any color channel. Browser assertions also check for horizontal clipping, theme isolation and a visible keyboard focus indicator.

For a rendering change that needs more detail, run the underlying command with full commit IDs. `--matrix full` adds Swedish, extra widths, enlarged text, forced colors and navigation timings. Use `--breakpoint PX` to check the widths on either side of a specific breakpoint.

```sh
backend/.venv/bin/python tools/tests/visual/compare.py \
  --base "$BASE_SHA" --candidate "$CANDIDATE_SHA" \
  --output tmp/visual-comparison --matrix full
```
