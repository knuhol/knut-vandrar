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
`local` covers ordinary LOCAL and all managed previews. Direct restore between distinct LOCAL stores
is outside this workflow. Seed a preview through the [preview sanitizer](local-previews.md#how-the-seed-works).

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
5. Verify the restored application and media. Keep the predecessor, archives, and rollback
   protection until verification is complete.

For all VPS restores, close external database clients and keep them disconnected until verification
ends. The cutover holds the same host lock as deployment, checks for running writers at the switch,
and refuses connected database clients. PostgreSQL stays running. Use the same deployment account
and state directory as the deploy job. A durable maintenance hold blocks deployments and new
cutovers even if the SSH launcher dies while Docker is still running the cutover helper. DEV
restarts use exact Docker container IDs, wait for health checks where configured, and check for
early restarts. These starts work without the newer `docker compose start --wait` options.

- **DEV.** After confirmation and staging, the destination stops the running backend and translation
  worker. It restarts their exact containers after a verified cross-environment switch or when it
  confirms the original database is active after a failed switch. A successful same-environment
  restore keeps the services offline for credential and work reconciliation. A dry run leaves
  services running.
- **PROD.** Stop the backend and translation worker before the live restore. Keep them stopped
  until the owner establishes the outcome and completes the recovery checks. Start them under
  owner control. Dry runs can proceed with services running.

Before enabling live VPS restores, roll out both the hold-aware deployment script and a backend
image advertising restore protocol 3 in each destination. The client checks the protocol before
staging. VPS cutover checks it again under the deployment lock and invokes the endpoint that verifies
staged Garmin credentials and requires quiescence. Update ZIP readers separately before relying
on new v2 archives.

A restore into a different environment applies the [preview cleanup policy](../scripts/preview-sanitize.sql)
to the staging database before the switch. It removes Garmin credentials and polling state, editorial
API credentials and access logs, import receipts, replay state, translation profiles and queues, and
source automation state. Hike content, recorded positions, current translations, and matched media
are retained. The source archive and original destination database stay intact. The policy does not
edit application configuration, external logs, or the separate Admin and gate session volumes.
Full same-environment recovery retains database-held credentials and history and requires matching keys.
Eligible overnight stays can still trigger the destination's public map enrichment after startup.
The sanitizer clears copied paid translation work and access credentials before any destination service starts.

Cross-environment staging revokes public database connections before loading the dump. A failed or
interrupted import or sanitizer can leave raw source data accessible to the database owner and
administrators. Treat that staging database as private source material. After confirming that the
original OID still owns the active name and the staging copy never switched, the owner can remove
the exact reported staging database through PostgreSQL maintenance. Retain the archive, predecessor,
and ambiguous staging copies until reconciliation is complete.

Both restore modes check the archive hashes and confirm that the dump revision matches the manifest
and the destination application’s Alembic head. Restore an incompatible archive under its matching
application, or upgrade a separate restored copy through a supported path before making a new
matched backup.

If the connection drops, keep writers offline. A successful database reconciliation alone cannot
confirm a DEV restart. A restart failure can leave an unhealthy container running even when
database verification passed. Check the recorded DEV containers or the original PROD service set
before reopening writes.

When a maintenance hold remains, follow this order as the owner:

1. Run the printed reconciliation command with the same destination and SSH alias. If the lock is
   busy, wait and retry the read-only check. Preserve both database copies while the OIDs or
   outcome remain uncertain.
2. Read the `<environment>.restore` record in the deployment account's state directory. Use its
   operation ID to check for a surviving helper with
   `docker ps -a --filter label=org.knut-vandrar.restore-operation=<operation-id>`. Establish that
   the helper has finished and the known database is active. Keep the hold if either is uncertain.
3. If the incoming database is a same-environment recovery, reconcile credential revocations,
   receipts, pending provider jobs and tracking state before authorizing application startup.
4. Release only this environment's hold under its deployment lock, using the same account and
   state directory as the restore. Then start the previously intended services and verify health
   before reopening writes.

   ```sh
   environment=dev  # Set to the confirmed destination, dev or prod.
   state_dir="${XDG_STATE_HOME:-$HOME/.local/state}/knut-vandrar"
   flock -xn "$state_dir/$environment.lock" rm -- "$state_dir/$environment.restore"
   ```

Exit status 0 records successful verification and any automatic restart that was attempted. A
deliberate owner-managed hold appears in the summary even on success. Status 3 reports media
warnings, status 1 requires investigation, and status 130 reports interruption. Read the database
and service results separately before resuming operations. Standalone reconciliation reports prior
verification but returns status 1 while any maintenance hold remains, including a hold from a later
operation. The owner controls service reopening.

### Retain and retire VPS predecessors

Run retention as the owner in the deployed checkout with the same account and state directory as
deployment. Use the launcher and backend image that include retention. No settings or database
schema changes are required. Verify the restored application and media and finish maintenance-hold
reconciliation before recording acceptance. Run this procedure after each accepted restore and
review the inventory again during monthly VPS maintenance.

```sh
environment=dev  # Use the confirmed destination, dev or prod.
./scripts/operation-endpoint.sh "$environment" restore-backend restore-retention inventory
./scripts/operation-endpoint.sh "$environment" restore-backend restore-retention accept <operation-id>
./scripts/operation-endpoint.sh "$environment" restore-backend restore-retention retire <operation-id>
```

1. Use `inventory` for a read-only dry run. Verify the environment and active database, and use
   the operation ID from the completed restore. `accept` requires that the active database and
   predecessor still match the recorded OIDs and that both media inventories verified cleanly.
   Inventory shows the result of acceptance and the next retirement candidate, if any.
2. Verify a matched recovery set for the candidate and check any owner-managed recovery holds.
   Run `retire` only with the operation ID of the row marked `next-to-retire`. The command
   rechecks the plan under the deployment lock and drops only that database. Review the returned
   inventory before approving another retirement. The three newest verified predecessors remain.
3. Review any `above_limit` count, unknown provenance, unaccepted restore, protected or connected
   predecessor, or separate `staging` entry. Rotation pauses while staging copies or ambiguous
   ordering remain. Reconcile unresolved copies as the owner, keeping their backups and media.
   Older predecessors may lack the verification and ordering evidence required for rotation.
   Treat those separately using the original recovery records. A `maintenance_hold` blocks
   acceptance and retirement until the restore hold is reconciled.

Retirement leaves the rollback media protection in place. Review it separately using
[media cleanup](media-transfers.md#cleanup-and-integrity). Review DEV and PROD independently.
Keep the PostgreSQL 18 rollback volumes and their recovery sets until the owner separately approves
retirement. Independent archive retention follows the existing backup procedure.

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
