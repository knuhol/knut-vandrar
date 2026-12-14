# Plotaroute downloader

The extension uses the current Plotaroute route or collection. It preserves collection order and
original download bytes. Defaults are GPX, Track, and POIs. GPX Route, KML, TCX, and FIT are also
available. Preferences are stored in the browser.

## Export behavior

- **Download this route** uses the current format and delivery preferences. **Review collection**
  shows available route metrics and lets the user choose stages before requesting files.
- Collection ZIPs include the JSON manifest by default. It describes the included stages and lists
  their exact numbered archive names. Use the same option to include a route reference in a
  single-route ZIP. Individual downloads can save a separate JSON sidecar. **Export JSON** is
  available from the review and results.
- The export can continue with the popup closed. Reopen it to check progress, pause between files,
  or retry. Cancellation retains downloaded individual files. A partial ZIP or a ZIP without
  approved metadata requires a new save decision.

For Knut vandrar route geometry, use **GPX → Track**. Include the JSON manifest for associations and
planned source metrics. A single route can be imported with its matching JSON and GPX, including
after extraction. [Route imports](../../docs/track-imports.md)

## Browser access

The extension sends Plotaroute’s prepared export form to the service’s own download host. Use the
site’s ordinary authentication and access prompts. The extension stores one active collection and
its progress for recovery, plus non-sensitive preferences. Starting a new download replaces the
previous export state.

See [build and verification](../downloader-extensions.md#build-and-test) for development and release
packages.
