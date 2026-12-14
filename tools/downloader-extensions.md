# Browser downloader extensions

[Garmin Connect](garmin-connect-extension/README.md) and
[Plotaroute](plotaroute-extension/README.md) are independent Manifest V3 extensions. The build
packages each extension with the shared JavaScript, styles, and icons it uses.

## Build and test

Run from the repository root with the pinned Python and Node.js runtimes.

```sh
python3 tools/build-downloader.py \
  garmin-connect-extension plotaroute-extension --output ./dist/extensions
node --test tools/tests/route-export.test.mjs \
  tools/tests/plotaroute-extension.test.mjs \
  tools/tests/plotaroute-collection.test.mjs
```

The build reads each manifest version and creates an unpacked directory and a ZIP with the manifest
at its root. Load the unpacked package from the browser’s extensions page. To verify
reproducibility, build into two fresh output directories and compare the ZIP hashes.

## Verify the import contract

Export with isolated test data and import the archive using the application’s
[route import workflow](../docs/track-imports.md). Garmin ZIPs contain GPX files. Plotaroute
collection ZIPs include compatible JSON by default. Check exact member names and order after
extraction. Numbered UTF-8 filenames preserve export order and source identifiers. The recording
importer uses recording times when they uniquely determine order and numbered prefixes otherwise.

## Browser storage and distribution

Where the browser supports native directory access, select a directory and renew access when
prompted. The selected folder applies to the whole export. Brave’s default uses the configured
browser download location, and the browser resolves name collisions.

Increment the affected manifest version for a release. The owner approves the package and store
listing, including its artwork, screenshots, privacy disclosure, support contact, and permissions.
Update the existing unlisted Chrome Web Store listing and verify that an existing Brave installation
receives the update.
