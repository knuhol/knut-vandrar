# Production visual comparisons

The visual check builds two immutable Git commits and captures both on the same Chromium installation. Public home, collection and hike detail use one synthetic multilingual hike, location and generated landscape. The authenticated locations list, editor, options dialog, failed read with keyboard focus, and Field workspace exercise each revision’s own FastAPI responses. Each side runs its exported backend in a fresh Python process with its own constrained dependencies, disposable SQLite database and media directory. Both receive equivalent localized records and identical generated image bytes. The sign-in uses production HTTPS and a new local session for each revision. Only authenticated contexts share this in-memory session. Capture files contain no session cookies.

Run from the repository root with its pinned Node and Python runtimes, the locked workspace and backend development dependencies, OpenSSL and Playwright's Chromium installed. Builds can fetch the pinned Python and npm packages and the application’s public Google Fonts. During capture, fonts are served from each built frontend. Map fixtures and images are served locally. Browser traffic to other origins is blocked.

```sh
backend/.venv/bin/python tools/tests/visual/compare.py \
  --base "$REVIEWED_BASE_SHA" --candidate "$CANDIDATE_SHA" \
  --output tmp/visual-comparison
```

Pass full commit IDs. The output directory must be new. The PR matrix covers English at 390 and 1440 CSS pixels with separate anonymous and authenticated contexts, fixed browser and frontend server clocks, UTC, reduced motion and settled visible images and fonts. Use `--matrix full` for Swedish, English and Czech at 390, 700, 1024 and 1440 px, plus enlarged root text and forced-colour states. The check adds the widths immediately below and above changed breakpoint tokens. Pass `--breakpoint <px>` for changes to how an existing breakpoint is used.

Keep `report.json`, both capture directories and any `differences/` images from the same run. The report records the shared input image hashes and identifies the commit and backend and frontend Git trees used for each side. Each viewport has independent budgets for its top, content and named target. A pixel counts when any RGB channel changes by more than 16. More than 0.2% changed pixels in any region requires review. Target regions cover both the old and new locations. Differences appear in pink. Geometry, missing targets, visible keyboard focus and public/admin stylesheet isolation also have direct assertions. The harness applies no pixel masks and never updates a reference image.

CI takes the reviewed base and candidate IDs from the PR event. Changes to the harness, region budgets, or reference policy require independent review. The owner reviews perceptual changes against the paired images and records the decision with the PR. The fixtures exercise the application’s actual rendering with synthetic data. Record automated keyboard and simulated touch behavior, layout, accessible names, focus and computed contrast separately. Physical-phone Field use, human screen-reader use and manual marker contrast over terrain are deferred. They do not block Beta completion or release. The browser comparison complements the existing router, production theme and admin interaction tests.
