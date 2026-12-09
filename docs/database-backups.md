# Database and media backups

Keep the PostgreSQL backup ZIP and a media ZIP or another verified copy of the exact media inventory. Store backups in private storage outside the checkout and retain the compatible application revision. Database backups cover editorial data, translated content, relationships, and database-only assets such as trail logos.

```bash
./scripts/db-dump.sh --from local
./scripts/db-dump.sh --from local --to /private-backups/knut-vandrar-local.zip
./scripts/db-dump.sh --from dev --to /private-backups/database.zip --ssh knut-1-vps
./scripts/db-restore.sh --from /private-backups/database.zip --to dev --ssh knut-1-vps --dry-run
./scripts/db-restore.sh --from /private-backups/database.zip --to dev --ssh knut-1-vps
```

The default path is `backups/knut-vandrar-ENV-YYYYMMDDTHHMMSSZ.zip`, using UTC. If the output name lacks `.zip`, the command appends it. Existing output paths are protected from overwrite. The ZIP is published after verification. Archive paths are on the invoking machine. For local operations, omit `--ssh`. Git ignores `backup/` and `backups/`. Repository verification also checks tracked files for operational backup formats at custom paths.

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

## Tracking evidence cutover

From revision `063_live_tracking_only`, a matched backup includes references for recorded GPX, imported KML and any private normalized legacy evidence. Verify those files with the same manifest as the other media. Live inReach observations remain in the database dump. Revision 063 rejects imported point rows, and its normal Alembic upgrade stops when historical imported point rows still need verification. The verified migration stages recovered or lossless evidence before publishing references and retiring the corresponding rows. Keep the revision 061 application, dump and exact media together. Recovering a predecessor after retirement requires that full bundle. [KV-55 evidence cutover](kv-55.md#batch-16-evidence-storage-and-cutover)

## Garmin MapShare credential recovery

From revision `064_private_mapshare`, the Garmin credential in PostgreSQL is a Fernet token. The backend and startup migration use the same persistent `GARMIN_MAPSHARE_ENCRYPTION_KEY` from private deployment configuration. Protect the key under the same access controls as other deployment secrets. Keep a recoverable copy outside the checkout and separately from the PostgreSQL and media archives. An encrypted archive requires the key used by its source deployment. A fresh database can run without a key until a password is configured.

The normal Alembic startup migration encrypts any existing password and retires the public sharing setting in one transaction. If the key is missing or invalid, a populated database stays at the predecessor revision. Starting the backend against an encrypted database also checks decryption, so using a different key fails startup. Restore the original key from the secret backup before retrying. Replacing a lost key does not recover the credential.

Keep the pre-upgrade database, matching media and predecessor application as a private recovery bundle. Its logical dump may contain the previously stored password. Physical PostgreSQL snapshots and WAL that retain pre-migration page versions may also contain it. An Alembic downgrade is blocked to prevent recreating plaintext storage or the public exposure path. Recover forward with the matching key and current application. If a predecessor snapshot must be used for recovery, restore it in isolation and apply the forward migration before restoring public service.

## Initial filesystem migration

Apply the initial migration against a matched copy of the previous schema and legacy media layout before using the new sync and backup commands. Existing covers are still PostgreSQL blobs at that point. The migration verifies and publishes the files, appends each migrated cover to its hike gallery, and removes the old blob tables in the same database transaction. Any integrity failure aborts the database migration. Files already verified and published can be reused on retry.

Pause editorial writes and workers before taking the fresh matched pre-migration dump and media-volume copy. Verify it with the deployed application revision, including open route reviews and all gallery generations. Size the maintenance window's storage from the actual inventory. Allow for both media layouts, temporary encoding and writes, database storage, WAL, and retained backups. Apply `056_unified_photo_storage` against the matched volume and validate the migrated records, application health and file integrity before reopening editing. Keep the matching recovery pair and legacy files through the rollback decision. If migration fails, resolve the reported integrity problem and retry with the matched volume. To roll back, restore the verified pre-migration database and media together with the compatible application revision.

A full VPS backup can cover both the PostgreSQL data directory and the media volume when the backup captures them consistently. Verify the backup's volume coverage and recovery before relying on it. Keep the application database role and deployment configuration available separately from the dump. Preserve PostgreSQL volumes during upgrades and restores.
