# Media exports and imports

Published GPX collections, route metadata, track files, and hike collection selections
transfer in the same archive as pictures. Collections can belong to a trail or a hike;
`--map-location` and `--map-hike` remap their respective owners. Import requires archive
format 7. Photo records store translation state and English and target text-change timestamps
by field. An add or authorized replacement restores the archived timestamps, including unknown
values. Repair restores missing files while preserving the database metadata. Importing the
same archive again preserves the editorial timestamps. Draft reviews are excluded. See
[track imports](track-imports.md).

Use `scripts/media-export.sh` and `scripts/media-import.sh` to transfer images between
`local`, `dev`, and `prod` without replacing unrelated application content. Both
environments need the current migrations applied through their normal deployment or startup
process. The archive and the destination must have the same Alembic revision.
No additional dependencies, cloud storage, or API credentials are needed.

The commands execute Python inside an **already running backend**. They do not start,
restart, rebuild, or remove containers or volumes. Remote commands require SSH access
to the deployment account, Docker access, and the updated repository on the VPS.

## Localhost to dev

From the repository root:

```sh
./scripts/media-export.sh local backups/media.tar
./scripts/media-import.sh dev backups/media.tar --ssh deploy@your-vps --dry-run
./scripts/media-import.sh dev backups/media.tar --ssh deploy@your-vps
```

The dry run reports how many images would be added, replaced, repaired, or skipped,
and any conflicts. It validates all archive files and references, stages temporary
files privately, and locks affected database records while planning. It does not
change application records or published images. A conflict returns a nonzero exit
status and applies **no changes**, even when some other entries could be imported.

To accept conflicting image bytes or imported photo metadata explicitly:

```sh
./scripts/media-import.sh dev backups/media.tar --ssh deploy@your-vps --replace --dry-run
./scripts/media-import.sh dev backups/media.tar --ssh deploy@your-vps --replace
```

Take a matching database/media backup before replacing valuable destination content.
The recovery journal covers interrupted operations; it is not a versioned backup.

## Environment routing

`local` always uses the root `.env` and `docker-compose.yml` on this computer. It
ignores SSH transport settings.

With `--ssh`, dev/prod commands run in `/srv/knut-vandrar/dev` or
`/srv/knut-vandrar/prod` on the selected host. Override the directory containing the
`dev/` and `prod/` repository checkouts with `--remote-checkouts-dir /absolute/path`.
Archives stream over SSH; they are not copied to
a public directory or retained as separate archive files on the VPS.

Configure optional workstation defaults in the root `.env`:

```dotenv
MEDIA_SSH_HOST=deploy@your-vps
MEDIA_REMOTE_CHECKOUTS_DIR=/srv/knut-vandrar
```

`MEDIA_REMOTE_CHECKOUTS_DIR` selects the VPS repository location used to run commands.
`MEDIA_ROOT=/media` selects media storage inside the backend container. In local
Compose, the host's `${MEDIA_ROOT:-./backend/.media}/tracks` is mounted at
`/media/tracks`, so workstation GPX imports and container exports use the same
track files. Photos remain in the existing named media volume. The mount takes
effect when the backend container is next recreated; it does not require any
volume deletion.

`--ssh` and `--remote-checkouts-dir` override these defaults. By default, SSH uses batch authentication and
strict host-key checking; configure keys, ports, and host aliases in `~/.ssh/config`.
For interactive password authentication, add `--ssh-password`. SSH prompts in the
local terminal; the password is not stored in configuration or passed as an argument.
The server must allow password authentication for the selected account. Key-based
batch authentication remains the default. Archive streaming still uses stdin/stdout.
No passwords or tokens are included in the archive or command output.

Without an SSH host, dev/prod commands run on the current host, using the same Compose
projects and routing overlays as deployment. Environment files are read from
`/etc/knut-vandrar/development.env` or `../.env.vps.production` (override the directory with
`DEPLOY_CONFIG_DIR`). If missing, the scripts use the checkout's ignored
`.env.vps.development` or `.env.vps.production` file. Node and Python versions always
come from that checkout's `.nvmrc` and `.python-version`.

## Selecting content and mapping owners

Export all images by omitting filters, or repeat `--hike` and/or `--location`:

```sh
./scripts/media-export.sh local backups/one-hike.tar --hike <hike-uuid>
./scripts/media-export.sh local --hike "Bergslagsleden"
./scripts/media-export.sh dev backups/location.tar --ssh deploy@your-vps --location <location-uuid>
```

The `--hike` filter accepts a UUID or a case-insensitive partial title in any supported
language. Ambiguous titles fail with a list of candidates and their UUIDs.

The export filter `--unattached-collections` includes only saved GPX collections with no trail or hike attachment. It is mutually exclusive with `--hike` and `--location`. Unfinished import reviews stay private to the source environment.

A hike selection includes its cover, gallery, associated location logo,
and associated GPX collections with their route files and metadata. A location
selection includes its logo and all its hikes' images. Multiple filters form a union.
Unknown filter IDs fail the export. Omitting the output path creates a timestamped
archive under ignored `backups/`; existing archives are never overwritten. `-` writes
an export to stdout or reads an import from stdin. Import progress and its summary use stdout, with immediate stage messages and periodic byte/image counts. Export progress uses stderr to keep archive stdout clean. Errors use stderr.

Hikes and locations must already exist at the destination. UUIDs are matched exactly;
names and slugs are never used to guess associations. When records were created
independently, supply explicit, repeatable owner mappings:

```sh
./scripts/media-import.sh dev backups/media.tar --ssh deploy@your-vps \
  --map-hike <source-hike-uuid>=<destination-hike-uuid> \
  --map-location <source-location-uuid>=<destination-location-uuid> \
  --dry-run
```

The importer preserves photo IDs. A photo ID already owned by another destination
hike is an error, even with `--replace`. Multiple covers or logos cannot map to the
same destination slot. Importing media does not create hikes, locations, languages,
translation profiles, or other reference data.

## What is preserved

| Content | Transfer behavior |
| --- | --- |
| Covers and location logos | Exact stored bytes, content type, and checksum. Covers also include the private original and responsive variants when available. |
| Gallery photos | Exact private original, thumbnail, and fullscreen bytes; no re-encoding |
| Photo metadata | Dimensions, English source, captions, alt text, field-level protection, approval, freshness fingerprints and generation metadata |
| Photo order | Existing destination order stays intact; additions are appended in source order |
| Destination-only images and locales | Retained where the corresponding English source still exists |
| Identical entries | Skipped; repeating an import does not create duplicates |
| Missing gallery files | Repaired from the archive when existing bytes agree |
| Translation requests and history | Jobs and historical versions stay in the source database. The destination records replacements and supersedes affected jobs. |

Photo metadata replacement preserves the saved source fingerprint of each imported translation. The destination computes freshness from its English text. The import identifies protected fields and locales affected by replacement. `--replace-protected-translations` explicitly authorizes those changes when used with `--replace`.

Gallery public URLs contain the original's digest. Different derivatives for the same
photo ID and original digest are rejected, including with `--replace`, because changing
bytes under an immutable URL would leave visitors with inconsistent cached images.
Such separately processed images need distinct photo IDs. Missing files can be
repaired, but conflicting existing bytes are not treated as missing files.

## Validation, storage, and recovery

The uncompressed USTAR archive contains `manifest.json`, streamed `assets.jsonl`
metadata, and per-image files. The manifest records the archive format version and
Alembic revision; URLs and environment credentials are excluded. The archive includes
untouched private originals, which may contain EXIF/GPS metadata; keep it private.
Export files are created with owner-only permissions.

Imports reject unknown versions, invalid metadata, missing/extra/duplicate files,
checksum or size mismatches, corrupt/unsupported images, unsafe paths, links, and
extended tar headers. Archive reads and checksums stream in bounded chunks; a temporary
SQLite index handles metadata and ordering without loading the archive into memory.
The default archive limit is 100 GiB; use `--max-bytes <positive-integer>` to change it.
Allow disk space for the extracted archive plus new gallery generations until cleanup.

An exclusive filesystem lock serializes transfers sharing a media volume. Database
owner and photo locks coordinate application edits and translation workers. Exports
use a PostgreSQL repeatable-read snapshot with shared locks to keep gallery files and
metadata consistent; retry if PostgreSQL reports a concurrent-update failure.

Gallery imports publish complete private generations under
`MEDIA_ROOT/photos/<photo-id>/versions/<original-digest>/`. Existing uploads in the
legacy photo directory remain readable. New generations become public when their
database references commit; the previous generation remains available until then.
Missing files within an existing generation are restored using atomic file links.
Obsolete bytes are removed after a successful commit.

A durable journal under `MEDIA_ROOT/.transfers/` and a SQL commit receipt reconcile
filesystem changes after interruption. Recover promptly before further editing:

```sh
./scripts/media-import.sh dev --recover --ssh deploy@your-vps
```

Recovery removes uncommitted additions or finishes cleanup for committed imports.
Normal imports recover pending work before applying a new archive. Dry runs and exports
stop if recovery is pending. Do not manually delete journals or receipt records.
Keep the database and media volume together during backup/restore.

For a complete environment copy, restore a database dump first and then import media
exported from the matching source state. The database dump already includes covers,
logos, and gallery metadata; importing the archive then repairs the gallery files.
If content can change between the dump and media export, pause edits for that pair.
See [database backups](database-backups.md) for the existing database workflow.

## Generate desktop covers for existing hikes

Uploads generate a 2560 px desktop WebP and a 3840 px AVIF automatically. After
deploying migration `027_hike_cover_desktop`, run the following command as the deploy
account in the destination VPS checkout:

```bash
bash scripts/media-common.sh dev backfill-desktop-covers
```

Use the `prod` checkout and environment for production. The command fills missing
derivatives for covers already in that environment, including transferred covers.
It preserves the stored original and existing variants. Each cover is saved
separately, so an interrupted run can resume.
