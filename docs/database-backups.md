# Database and media backups

A recoverable snapshot includes a PostgreSQL backup ZIP, a verified copy of its exact media
inventory, and the matching application revision and configuration keys. Keep the set in private
storage outside the checkout. The database archive contains the PostgreSQL custom-format dump,
archive checksums, and a media manifest. Use native volume snapshots for VPS backups only when they
capture the database and volume consistently and you have verified recovery.

## Create a backup

Run these commands from the repository root against a running local stack.

```sh
./scripts/db-dump.sh --from local --to /private-backups/database.zip
./scripts/media-export.sh --from local \
  --snapshot /private-backups/database.zip \
  --to /private-backups/media.zip
```

For an authorized VPS operation, use `dev` or `prod` and supply an explicit `--ssh` alias. Archive
paths refer to the machine running the client commands. Omitting `--to` writes a UTC-timestamped
archive under the ignored `backups/` directory. The tools verify archives before publishing them and
protect existing output paths. [Media commands](media-transfers.md#commands)

From a foreground terminal, database and media commands allow the configured SSH alias to prompt
for authentication. The command reuses its authenticated connection across remote steps and closes
it on exit. Unattended invocations use batch mode. Both require a trusted SSH host key.
Before a remote restore, verify authentication separately:

```sh
ssh -T -o StrictHostKeyChecking=yes ALIAS true
```

Database backups record their source environment. Older ZIPs need an explicit source, for example
`source-env=prod` in `make data/db/restore` or `--source-env prod` in the script. Use the actual
source environment, including for same-environment recovery. Use an updated client to read new ZIPs.

### Restricted Codex backups

The `knut-1-vps-codex` SSH alias can download a matched pair from `knut_vandrar_prod` through the
owner-managed export gateway. [Local previews](local-previews.md) use this same path. Create a
private directory outside Git checkouts, set `private_dir` to that directory, and run:

```sh
umask 077
./scripts/db-dump.sh --from prod --ssh knut-1-vps-codex --to "$private_dir/database.zip"
./scripts/media-export.sh --from prod --ssh knut-1-vps-codex \
  --snapshot "$private_dir/database.zip" --to "$private_dir/media.zip"
```

The clients stream both ZIPs to the Mac and verify their contents. The gateway creates backup
inventory protections that can retain old media until owner-controlled cleanup. Keep the pair
private. Use the local preview sanitizer before any application accesses the database.
[Agent authority and prohibited operations](../AGENTS.md#restricted-vps-access)

## Restore and cutover

1. Confirm the application and database revision, destination identity, and matched media and keys.
   Pause editorial writes and workers for cutover and verification.
2. Stage the media against the running destination with [media import or sync](media-transfers.md).
3. Run `./scripts/db-restore.sh --from /private-backups/database.zip --to local --dry-run`. Resolve
   missing or corrupt media before verifying recovery.
4. Run the same command without `--dry-run` and enter the displayed confirmation phrase. The tool
   loads and verifies a staging database and switches database names in one PostgreSQL transaction.
   Active connections close during the switch.
5. Verify the restored application and media. Keep the predecessor, archives, and rollback
   protection until verification is complete.

For a DEV restore, close other clients connected to the DEV database. After confirmation and
staging, the command stops the running DEV backend and translation worker for the database switch.
It restarts only the services it stopped once the switch is verified or confirmed to have failed
before committing. An unresolved switch leaves them stopped for investigation. Dry runs leave
services running. PostgreSQL stays running throughout.

For a PROD restore, stop the backend and translation worker in a maintenance window and close
other database clients before running the live restore. Start the services after establishing the
cutover outcome. VPS restore and reconciliation use temporary containers from the deployed image
and configuration. Verify the restored application before resuming editorial writes.

A restore into a different environment applies the [preview cleanup policy](../scripts/preview-sanitize.sql)
to the staging database before the switch. It removes Garmin credentials and polling state, editorial
API credentials and access logs, import receipts, replay state, translation profiles and queues, and
source automation state. Hike content, recorded positions, current translations, and matched media
are retained. The source archive and original destination database stay intact. The policy does not
edit application configuration, external logs, or the separate Admin and gate session volumes.
Full same-environment recovery retains database-held credentials and history and requires matching keys.

Both restore modes check the archive hashes and confirm that the dump revision matches the manifest
and the destination application’s Alembic head. Restore an incompatible archive under its matching
application, or upgrade a separate restored copy through a supported path before making a new
matched backup.

If the connection drops, run the reconciliation command printed by the tool. Use the same
destination and SSH alias. Exit status 0 means verified. Status 3 reports media warnings, and status
1 requires investigation. If the outcome is uncertain, keep writes paused and retain the staging and
predecessor databases while establishing which copy is active.

## Database generations

The current database generation starts at `beta_001`. The Czech-source cutover applies in one
revision, `beta_005_about_copy`.
Keep Alpha archives with their compatible application, files, and keys. Keep generation-specific stores and writers separate. Retain
historical translation profiles and ordered glossaries in the private matched archive under their
original profile IDs. Preserve predecessor recovery sets until the owner approves retirement.

Preserve each recorded GPX, imported KML, and normalized observation file at its expected digest,
key, and owner. Keep `original-kml` and `recovered-kml` provenance distinct. Preserve backup,
incoming, and rollback protections with the recovery set.

The Czech-source migration checks existing published records and stops if applicable editorial
fields or localized slugs are missing. Pause translation dispatch and reconcile active jobs before
upgrading. Keep the matching predecessor backup and application for recovery. The migration keeps
historical profiles in `translation_configuration_history` and preserves earlier jobs and text.
Check the deployed schema against the local preview sanitizer before refreshing a preview seed.

## Verify a matched recovery

Use separate disposable stores. Verify the schema revision, public and authenticated reads, original
file digests, observation times, protected inventories, and retrieval by original profile ID when
the archive includes those records. Resolve every media warning. If writes resumed after a cutover,
preserve both copies and reconcile them before switching again.

## Garmin MapShare credential recovery

Retain the Garmin encryption key with the corresponding database revision. It protects stored
MapShare credentials separately from the configuration key. Keep the previous working pair through
credential rotation and protect predecessor backups and WAL as private.

## Restoring editorial credentials

Matched backups can include verifiers, revoked identities, operation receipts and access events. Retention on the live database is 90 days. Backup custody follows the existing private backup policy. A rollback can resurrect revoked grants or forget a committed operation. Before reopening a restored deployment, the owner must reconcile revocations and receipts or rotate the binding key and reissue credentials. Clients must reconcile uncertain deliveries with the owner before resuming. Keep the corresponding binding key in the owner's separate secret custody.
