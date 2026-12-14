# Media synchronization and backups

The private media volume stores raster originals, gallery and cover derivatives, GPX files for templates and recordings, imported MapShare KML and normalized observations. The database owns photo UUIDs, hike ownership, cover selection, gallery order, translations, and route records. Trail logos stay in PostgreSQL.

Image files use `images/<first two SHA-256 characters>/<SHA-256>`. GPX files use `tracks/<first two SHA-256 characters>/<SHA-256>.gpx`. [Media keys](../backend/src/knut_vandrar_backend/media/storage.py) use the same digest layout for `mapshare` files ending in `.kml` and private `legacy-evidence` files ending in `.jsonl`. A normalized file preserves timed observations when the original cannot reproduce them. It cannot supply missing original geometry. Include these files in [matched recovery](database-backups.md#database-generations). The app and the operational tools share these keys. A destination can hold multiple versions at once. Originals are available through the authenticated download route.

## Commands

Run commands from the application checkout. The invoking machine needs the Python runtime specified in `.python-version`, Docker Compose for local operations, and OpenSSH for remote operations. The selected deployments must already be running. Use `local`, `dev`, or `prod`. The remote host or SSH configuration alias is explicit. Archive paths are on the invoking machine. `MEDIA_REMOTE_CHECKOUTS_DIR` can set the directory containing the remote `dev` and `prod` checkouts.

```bash
./scripts/media-sync.sh --from local --to dev --ssh knut-1-vps
./scripts/media-sync.sh --from dev --to local --ssh knut-1-vps
./scripts/media-export.sh --from dev --to /private-backups/media.zip --ssh knut-1-vps
./scripts/media-export.sh --from local
./scripts/media-import.sh --from /private-backups/media.zip --to dev --ssh knut-1-vps
./scripts/media-import.sh --from /private-backups/media.zip --to local
./scripts/media-cleanup.sh --target dev --ssh knut-1-vps --dry-run
./scripts/media-backfill-gallery.sh --target local --dry-run
```

All commands support `--help` and `--verbose`. The latter shows exact byte counts in summaries, file-level integrity diagnostics, and protection identifiers. Interactive output updates in place. Redirected output records periodic progress. Set `NO_COLOR=1` to turn off color. Sync, cleanup and gallery backfill have dry runs. A local export defaults to `backups/media-local-YYYYMMDDTHHMMSSZ.zip`, using UTC. Treat ignored checkout output as temporary. Retain the verified pair in private storage outside the checkout. Existing output paths are protected from overwrite.

Sync compares actual destination checksums with the source inventory, then sends a tar stream of the required individual files through the existing Docker and SSH transport. The comparison works when the media volume is private to Docker. Files already at the destination with matching size and checksum are reused. The destination records the incoming inventory before it publishes any transfer files. Retry an interrupted transfer with the same snapshot to reuse completed files. The process leaves the source and both databases untouched.

Use `--snapshot PATH.zip` with sync or export to select the exact media inventory from a database backup ZIP. Without it, each command takes the selected environment’s current database inventory. Photo captions and ordering only affect the database. A changed derivative or GPX file gets its own checksum key.

## Portable ZIP contract

The ZIP has a version 1 `manifest.json` and one regular file per listed path, relative to the media root. The manifest contains the application revision, schema revision, UTC creation time, and sorted file paths with exact byte sizes and SHA-256 checksums. The ZIP includes only physical media. Readers reject duplicate or unexpected entries, symlinks and unsafe paths, mismatched sizes and invalid checksums. The importer validates the entire local ZIP before sending the required files to the destination. It can run against an empty editorial database.

## Cleanup and integrity

Cleanup verifies active database references and protected inventories and reports obsolete files, interrupted writes, and recoverable space. It requires the displayed confirmation phrase before deletion. A concurrent change to the inventory invalidates the plan and requires a fresh review.

Each deployment uses one active database per private media volume. Photo upload, cover changes and GPX publication acquire the shared volume lock, then a shared PostgreSQL transaction advisory lock, then any editorial row locks needed for the write. Files are verified and published before their references commit. The volume lock coordinates live processes, and PostgreSQL holds the advisory lock through the actual commit or rollback even if the publisher disappears. After publication is interrupted, cleanup takes the volume lock exclusively, waits for the exclusive database barrier, and opens a fresh reference snapshot. It retains files from committed transactions and can reclaim unreferenced files from rolled-back transactions. Migration also acquires the volume lock before the database lock.

Database backup and media export take the shared volume lock before reading a consistent database snapshot. The database backup pins its inventory while the snapshot is still open. Sync and import use shared volume locks while working with file bytes and record the incoming inventory before publishing files. A live sync whose source inventory changes between planning and transfer can be retried from a fresh inventory, or run against a pinned database backup. Database cutover takes the volume lock exclusively, serializes the restore on the maintenance connection, and drains unresolved publishers before identifying and pinning the predecessor's media. It releases the database barrier connection before the rename and keeps the exclusive volume lock through cutover verification.

A [gallery backfill](../backend/src/knut_vandrar_backend/media/backfill_gallery.py)
dry run identifies missing or damaged profiles and required originals. It
cannot establish that encoding will reproduce a saved digest. Backfill processes
one photo at a time and can add absent responsive profiles. Repair a damaged
referenced file only if the new bytes match its digest. Otherwise recover it
from the matched media backup.

An exact upload retry verifies the original, thumbnail and fullscreen against the saved SHA-256 keys. It repairs matching files from the original upload bytes when the saved encoding can be reproduced. If it cannot reproduce a stored version, restore those files from a verified media backup and retry the same upload. The saved photo and its editorial metadata remain available for recovery.

An `incoming-…` protection stays in effect until the matching database becomes active or the operator releases the protection. A `backup-…` protection keeps files from a database dump available for later sync and export. A `rollback-…` protection covers the previous database’s files after cutover. Use `--verbose` to list protection identifiers. Pass the chosen identifier to `--release PROTECTION` when you have accepted the cutover or have another verified backup and can retire the protection. Review the counts with `--dry-run` before applying a release. Media still referenced by an active database or another protection stays available.

Cleanup exits with status 3 if referenced files are missing or corrupt. Restore them from a matching source with sync, media import, or manual recovery. Rerun cleanup to verify the repair.

Retain legacy gallery and route review copies throughout their rollback window. These are separate from referenced normalized observation files. The cleanup summary counts them separately. Include them with `--retire-legacy` only after closing the initial rollback window and verifying that the matched historical backup is available.
