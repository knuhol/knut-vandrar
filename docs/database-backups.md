# Database and media backups

Keep the PostgreSQL backup ZIP and a media ZIP or another verified copy of the exact media inventory. Store backups in private storage outside the checkout and retain the compatible application revision. Database backups cover editorial data, translated content, relationships, and database-only assets such as trail logos.

```bash
./scripts/db-dump.sh --from local
./scripts/db-dump.sh --from local --to /private-backups/knut-vandrar-local.zip
./scripts/db-dump.sh --from dev --to /private-backups/database.zip --ssh knut-1-vps
./scripts/db-restore.sh --from /private-backups/database.zip --to dev --ssh knut-1-vps --dry-run
./scripts/db-restore.sh --from /private-backups/database.zip --to dev --ssh knut-1-vps
```

The default path `backups/knut-vandrar-ENV-YYYYMMDDTHHMMSSZ.zip` uses UTC. Treat this ignored checkout location as temporary staging. Retain the verified database and media together outside the checkout. If the output name lacks `.zip`, the command appends it. Existing output paths are protected from overwrite. The ZIP is published after verification. Archive paths are on the invoking machine. For local operations, omit `--ssh`. Git ignores `backup/` and `backups/`. Repository verification also checks tracked files for operational backup formats at custom paths.

The ZIP contains a PostgreSQL custom dump and its checksums and media manifest. Use `--snapshot database.zip` with media sync or export to select the exact protected inventory. [Media operations](media-transfers.md)

## Restore and cutover

For routine cutovers, capture the dump and matched inventory first. Stage the media against the running destination, verify completeness with the restore dry run, and then perform the confirmed database restore. Check public and authenticated application reads before releasing protections.

Dry runs and ordinary restores verify the archive hashes and read the Alembic revision from the PostgreSQL dump before confirmation or staging. The dump revision must match both the manifest and the destination application's Alembic head. To recover an incompatible archive, use the historical application for that revision or migrate a separate restored copy through a supported upgrade path and create a fresh matched backup.

Missing or corrupt media is reported with counts and consequences. The operator can accept those warnings by typing the confirmation phrase. The tool loads a staging database and verifies its revision and references again before switching the names in one PostgreSQL transaction. Pause editorial writes and workers during cutover and verification. PostgreSQL closes active connections during the switch.

If the connection drops, run the printed `db-restore.sh --reconcile OPERATION --to ENV --database NAME` command with the original SSH alias if applicable. Status 0 means verified, 3 means media warnings, and 1 means the restore or verification needs investigation. Keep writes paused when the outcome is uncertain. Retain the staging database, predecessor and rollback protection until verification establishes which copy is active.

## Database generations

A restore requires a matching database revision, application, file inventory and key set. A fresh Beta database starts at `beta_001`. An Alpha dump stays with the historical application. The two generations cannot share a live database or writer. A failed transfer must leave the previous matched generation recoverable. Keep every predecessor recovery set until the owner explicitly approves its retirement.

The original database contains historical translation profiles and ordered glossaries. Preserve them in the matched private archive under the original profile IDs. Beta keeps the active configuration, field state, history, jobs and approvals. A fresh installation supplies reference rows only.

For every recorded GPX, imported KML and normalized observation file, verify the digest and its owner. The database distinguishes `original-kml` from `recovered-kml`. Preserve the source evidence for each classification. A recovered file cannot prove the original upload bytes. Keep every normalized JSONL file at its established physical key. Retain staged files and all backup, incoming and rollback pins.

## Verify a matched recovery

Use separate stores and the matching code and keys. Check application reads, database revisions, original file digests, observation times, archive retrieval by original profile ID, and protected inventories. Resolve every media warning. If writes have resumed after cutover, preserve both copies and reconcile writes before switching again.

## Garmin MapShare credential recovery

Retain the Garmin encryption key with the corresponding database revision in secure custody. The key protects the existing ciphertext separately from the configuration encryption key. A credential rotation must keep the previous working pair recoverable until the replacement has been verified. Treat predecessor backups and WAL as private, including earlier revisions that may contain plaintext credentials.

A full VPS backup can cover both the PostgreSQL data directory and the media volume when the backup captures them consistently. Verify the backup's volume coverage and recovery before relying on it. Keep the application database role and deployment configuration available separately from the dump. Preserve PostgreSQL volumes during upgrades and restores.
