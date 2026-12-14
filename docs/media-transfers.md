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

## Cleanup and integrity

Archives list files relative to the media root with their sizes and SHA-256 digests. The importer validates paths and bytes before publishing. The database and volume locks keep cleanup from removing files from an in-flight write or a protected snapshot. Exit status 3 means referenced media is missing or corrupt. Recover it from a matching source, then verify again with `media-cleanup.sh --dry-run`.

Use `--verbose` to identify `incoming-`, `backup-` and `rollback-` protections. Use `--release PROTECTION` after accepting a cutover or verifying a retained replacement backup. Review the dry run before releasing protection or deleting files. `--retire-legacy` includes old gallery and route review copies after the rollback window.

`media-backfill-gallery.sh --dry-run` shows missing or damaged profiles and required originals. A backfill or upload retry can repair an existing digest only when the encoder reproduces the saved bytes. Use the matched media backup when the bytes differ.
