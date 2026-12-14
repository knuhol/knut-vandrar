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

The database archive contains three members.

| Member          | Contents                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------------------- |
| `database.dump` | PostgreSQL custom-format dump                                                                                    |
| `manifest.json` | Required media paths, file sizes and SHA-256 checksums, application revision, schema revision, and creation time |
| `backup.json`   | Archive format version, dump size, and SHA-256 checksums of the dump and media manifest                          |

The dump and manifest use the same exported PostgreSQL snapshot. Physical media goes into a separate media ZIP. Use `--snapshot /private-backups/database.zip` with sync or export to select the exact inventory in that database backup. The tool protects the source inventory for those later operations. [Media synchronization and backups](media-transfers.md)

## Restore and cutover

For routine cutovers, capture the dump and matched inventory first. Stage the media against the running destination, verify completeness with the restore dry run, and then perform the confirmed database restore. Check public and authenticated application reads before releasing protections.

Dry runs and ordinary restores verify the archive hashes and read the Alembic revision from the PostgreSQL dump before confirmation or staging. The dump revision must match both the manifest and the destination application's Alembic head. To recover an incompatible archive, use the historical application for that revision or migrate a separate restored copy through a supported upgrade path and create a fresh matched backup.

Missing or corrupt media is reported with counts and consequences. The operator can accept those warnings by typing the confirmation phrase. The tool loads a staging database and verifies its revision and references again before switching the names in one PostgreSQL transaction. Pause editorial writes and workers during cutover and verification. PostgreSQL closes active connections during the switch.

A confirmed restore prints the operation ID, destination database, staging database, planned predecessor, dump SHA-256, media inventory and a reconciliation command before staging begins. PostgreSQL records the attempt on the staging database, then records the switch atomically with the renames. The record follows the database's OID through the rename and retains the verification result and rollback protection when verification finishes.

If the connection drops, run the printed `db-restore.sh --reconcile OPERATION --to ENV --database NAME` command with the original SSH alias for remote destinations. Reconciliation reads the catalog and compares the recorded database identities with the active, staging and predecessor names. A verified cutover exits 0, or 3 if it completed with media integrity warnings. An established pre-cutover failure, a cutover with incomplete verification, or an unknown outcome exits 1. For an unknown outcome, the active database may already have changed. Keep writes paused and reconcile before starting another restore. Retain the staging and predecessor databases until their roles are established. After a confirmed switch with incomplete verification, check application health and the active media inventory before reopening writes or deciding on rollback. Use sync or import to repair missing media and run cleanup in dry-run mode to verify the repair.

Keep the previous database and associated `rollback-…` media protection until acceptance. To roll back using a backup, stage its media and restore its matched dump using the compatible application revision. Release backup and rollback protections after deciding which snapshots to retain. Database administration can remove the retained predecessor database once it is no longer needed.

## Database generations

A restore requires a matching database revision, application, file inventory and key set. A fresh Beta database starts at `beta_001`. An Alpha dump stays with the historical application. The two generations cannot share a live database or writer. A failed transfer must leave the previous matched generation recoverable. Keep every predecessor recovery set until the owner explicitly approves its retirement.

The original database contains historical translation profiles and ordered glossaries. Preserve them in the matched private archive under the original profile IDs. Beta keeps the active configuration, field state, history, jobs and approvals. A fresh installation supplies reference rows only.

For every recorded GPX, imported KML and normalized observation file, verify the digest and its owner. The database distinguishes `original-kml` from `recovered-kml`. Preserve the source evidence for each classification. A recovered file cannot prove the original upload bytes. Keep every normalized JSONL file at its established physical key. Retain staged files and all backup, incoming and rollback pins.

## Verify a matched recovery

Pause every writer and worker for a consistent snapshot. Rehearse on separate
stores with the matching application, configuration and keys. Compare identities,
original file digests, exact observation timestamps and fingerprints, live rows,
candidate values, protections and the full inventory including pins. Compare
stage results by hike and stage UUID, never by display number or row count.
Check archive retrieval by original profile ID, including glossary order.
A media warning or an unexplained difference leaves the recovery unverified.

Before writes resume, a failed switch can return to the intact predecessor set.
After any new writes, fence both generations and retain both sets. Account for
every later fix, edit, upload and retry receipt by ID and digest. Restore the
predecessor separately and reconcile all accepted changes before reopening it.
If lossless recovery cannot be demonstrated, keep writes paused for an
owner-controlled forward repair. Verify reads, [polling and recovery](tracking-recovery.md)
and a fresh matched restore before releasing protections. Database compaction
is a separate maintenance decision.

## Garmin MapShare credential recovery

Retain the Garmin encryption key with the corresponding database revision in secure custody. The key protects the existing ciphertext separately from the configuration encryption key. A credential rotation must keep the previous working pair recoverable until the replacement has been verified. Treat predecessor backups and WAL as private, including earlier revisions that may contain plaintext credentials.

A full VPS backup can cover both the PostgreSQL data directory and the media volume when the backup captures them consistently. Verify the backup's volume coverage and recovery before relying on it. Keep the application database role and deployment configuration available separately from the dump. Preserve PostgreSQL volumes during upgrades and restores.
