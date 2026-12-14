# Plotaroute downloader

The extension uses the current Plotaroute tab to review a collection or download
a single route. It preserves collection stage order and the original bytes
supplied by Plotaroute. The starting settings are GPX, Track and POIs.
GPX Route, KML, TCX and FIT are also available. Preferences are stored in the
browser.

Build an unpacked review package or a reproducible store ZIP with the
[shared release procedure](../downloader-extensions.md).

## Exports

Open a Plotaroute route or collection. **Download this route** uses the
current format and delivery preferences. **Review collection** shows the
matching stages and available source metrics before any files are requested.
All stages are initially selected. Uncheck any stage to exclude it from the
export. **Export JSON** is available from the review and results.

Collection ZIPs include a compatible JSON manifest by default. Clear
**Include JSON metadata in ZIP** to save only route files. The archive uses
numbered filenames in source order. The embedded manifest describes the
stages actually included in the archive and references the exact ZIP member
names. A single-route ZIP can include its route reference with the same
checkbox. Individual delivery can save a separate JSON sidecar.

Closing the popup leaves the active export running. Reopen it for progress,
pause between files or retry failures. Exported individual files stay on disk
after cancellation. A partial ZIP requires a separate save decision. If the
ZIP cannot be created with its approved JSON, retry the ZIP or explicitly
approve a route-only archive. A previous extension version’s unfinished
collection can still be resumed using its original settings.

For route geometry in Knut vandrar, choose **GPX → Track**. Use the collection
ZIP with JSON to import route associations and planned source metrics along
with the geometry. For a single route, the importer accepts the route reference
alongside its GPX, including when both files are extracted from a ZIP. See
[track imports](../../docs/track-imports.md).

## Browser access

The extension uses the route and collection controls in the user-selected
tab. It sends the service’s prepared export form to Plotaroute’s own download
host. Use the site’s ordinary sign-in and access prompts. The extension stores
one active collection and its progress for recovery, plus non-sensitive
preferences. Starting a new download clears the previous export state.
