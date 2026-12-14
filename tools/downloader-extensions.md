# Browser downloader extensions

Garmin Connect and Plotaroute are independent Manifest V3 extensions. The build
copies their shared JavaScript, styles and Tabler icons into each package.
Neither extension requires the Knut vandrar application.

## Build and update

Use the Python and Node versions set by the repository. Build both extensions
into a new output directory.

```sh
python tools/build-downloader.py garmin-connect-extension plotaroute-extension --output ./dist/extensions
node --test tools/tests/route-export.test.mjs tools/tests/plotaroute-extension.test.mjs tools/tests/plotaroute-collection.test.mjs
```

The version comes from each extension’s manifest. A build writes a versioned
unpacked directory and a ZIP with the manifest at its root. File order,
timestamps and ZIP storage settings are fixed. To verify reproducibility, build
into two fresh output directories and compare the resulting ZIP hashes.

For development, load the generated unpacked directory through the browser’s
extensions page. Load a release ZIP as an update to its existing unlisted Chrome
Web Store listing after acceptance. Increment only the manifest for the affected
extension, retain its existing listing, and verify in Brave that the existing
installation receives the new version through the browser’s normal updater.

## Save destinations

On browsers that support native directory access, select the folder from the
extension and renew access when prompted. The chosen folder applies to the
entire export. Brave’s default configuration uses the browser download
destination. Browser-controlled collision names are shown after completion.

## Import verification

Use isolated test data to verify the Knut vandrar import path. Garmin ZIPs contain only GPX. Plotaroute collection ZIPs include the compatible
JSON by default, with a route-only option before approval. Numbered UTF-8 root
filenames preserve the extension’s ordering and keep the original activity ID
or route basename. Verify the archive with macOS extraction and compare the
manifest filenames with the extracted files.
The [recording importer](../docs/track-imports.md#actual-evidence) uses distinct
start times first and numbered names when timestamps cannot establish order.

Each unlisted listing needs its own publisher-approved name and artwork,
actual screenshots, privacy disclosure, support contact and permission
justifications. Submit only after the owner approves functionality and
listing content. Record the direct installation links once the Store has
approved both extensions and installation has been verified.
