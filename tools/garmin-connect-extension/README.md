# Garmin Connect downloader

The extension uses an open, signed-in Garmin Connect tab. Choose an inclusive
date range and fetch the preview. It selects Garmin activities classified as
hiking by their local activity dates. The preview shows matching and selected
totals and identifies unavailable source metrics.

Build an unpacked development package or a reproducible store ZIP with the
[shared release procedure](../downloader-extensions.md).

## Exports

Choose the activities to export. The ZIP contains original GPX files in
chronological preview order with numbered filenames. Standalone files keep
Garmin activity IDs in their names. Select **Include JSON metadata** to save
a separate JSON file. The checkbox starts unchecked for each export. Use
**Export JSON** from the review or results to save just the metadata. The
readable summary and Copy summary remain available independently.

Closing the popup leaves the active export running. Reopen it for progress,
cancellation, retry or the saved result. A partial ZIP requires a separate
save decision. Preferences persist locally and active Garmin export state is
limited to the browser session.

Garmin’s web endpoints are unofficial and may change. The extension uses the
existing browser session, keeps its authorization data within Garmin requests,
and processes activity data locally.
