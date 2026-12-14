# Garmin Connect downloader

The extension uses an open, signed-in Garmin Connect tab. Preview an inclusive date range to select
hiking activities by their local activity dates. The review shows matching and selected totals and
identifies unavailable source metrics.

## Export behavior

- GPX archives contain the original files in chronological preview order with numbered filenames.
  Standalone filenames retain activity IDs.
- **Include JSON metadata** saves metadata separately. The option starts unchecked. **Export JSON**
  saves metadata without GPX. The readable summary and **Copy summary** are available independently.
- Closing the popup keeps an active export running. Reopen it for progress, cancellation, retry, or
  results. The user must confirm a partial archive before saving it.

Preferences are local and active export state is scoped to the browser session. The extension uses
Garmin’s web endpoints through the existing browser session and sends its authorization data only to
Garmin. Activity processing takes place locally.

See [build and verification](../downloader-extensions.md#build-and-test) for development and release
packages.
