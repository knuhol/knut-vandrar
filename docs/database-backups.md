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

Restore extracts and verifies the PostgreSQL dump and checks the matched media before confirmation. Missing or corrupt files are reported with counts and consequences. The operator can proceed after typing the displayed confirmation phrase. The tool first loads a staging database. It verifies the schema revision and reference inventory before switching database names in one PostgreSQL transaction. Put the destination in a maintenance window for the switch, since PostgreSQL closes active database connections. Restore retains the previous database. Use `--verbose` to see its name and media protection.

A successful restore with unresolved media integrity problems exits with status 3 and repeats the warning. A restore failure exits with status 1. Sync, import or manually repair the matching files, then use cleanup dry run to verify integrity.

Keep the previous database and associated `rollback-…` media protection until acceptance. To roll back using a backup, stage its media and restore its matched dump using the compatible application revision. Release backup and rollback protections after deciding which snapshots to retain. Database administration can remove the retained predecessor database once it is no longer needed.

## Initial filesystem migration

Apply the initial migration against a matched copy of the previous schema and legacy media layout before using the new sync and backup commands. Existing covers are still PostgreSQL blobs at that point. The migration verifies and publishes the files, appends each migrated cover to its hike gallery, and removes the old blob tables in the same database transaction. Any integrity failure aborts the database migration. Files already verified and published can be reused on retry.

Before a release, verify a matched pre-migration dump and media-volume copy with the prior application revision. Include open route reviews and all gallery generations. Keep that recovery pair through the cutover and acceptance. The old gallery directories are retained for rollback. Rehearse on an isolated copy, apply the migration with editorial writes and workers paused, and validate both the migrated records and file integrity before reopening editing. Subsequent dumps and media transfers use the new inventory. Recover historical backup sets with their matching version of the application and tooling.

A full VPS backup can cover both the PostgreSQL data directory and the media volume when the backup captures them consistently. Verify the backup's volume coverage and recovery before relying on it. Keep the application database role and deployment configuration available separately from the dump. Preserve PostgreSQL volumes during upgrades and restores.
