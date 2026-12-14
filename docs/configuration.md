# Runtime configuration

## Configuration sources

| Environment           | Input and key                                                         |
| --------------------- | --------------------------------------------------------------------- |
| Local Compose         | Ignored root `.env`. An ignored `.env.keys` can decrypt local values. |
| Host tests and checks | Synthetic values supplied by the test launcher.                       |
| Development VPS       | Tracked `.env.development` and `/etc/knut-vandrar/development.keys`.  |
| Production VPS        | Tracked `.env.production` and `/etc/knut-vandrar/production.keys`.    |

Compose receives scoped settings through dotenvx. Use the root `.env` for local configuration and
keep environment files out of `frontend/`. Deployment keys must use mode 0600. Set
`DEPLOY_CONFIG_DIR` on the deployment host if the owner keeps the keys in another directory.

## Service settings

| Setting                                                  | Purpose                                                                                                                     |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `SITE_URL`                                               | Canonical website origin for metadata and discovery.                                                                        |
| `NEXT_PUBLIC_API_URL`                                    | Browser-visible API URL. All `NEXT_PUBLIC_*` values are public.                                                             |
| `INTERNAL_API_URL`                                       | API address used by the Next.js server. Compose supplies the address on its own network.                                    |
| `FRONTEND_PORT`, `BACKEND_PORT`, `POSTGRES_PORT`         | Host-published ports. Container database connections use `POSTGRES_INTERNAL_PORT`.                                          |
| `ADMIN_ORIGIN`, `ADMIN_PASSWORD_HASH`, `API_WRITE_TOKEN` | Editor origin, sign-in hash, and server-side API credential. [Local editor setup](local-development.md#editor-access)       |
| `COMPOSE_PROFILES=translations`                          | Enables the optional worker with a provider credential. [VPS worker instructions](vps-deployment.md#translation-processing) |

## What Git may disclose

Only the owner can approve encrypted deployment values, recipients, and readable metadata. The
[backup guard](../scripts/check-backup-artifacts.py) validates ciphertext structure and checks
owner-approved visible content. Keep decrypted settings and key files outside Git and logs.

## Recovery

Record the configuration revision and offline key reference with the application revision, database
archive, and media inventory. Verify that the matching ciphertext and key can be retrieved before
rotation or retirement. After a compromise, rotate the underlying credentials too. Coordinate
database password changes with the PostgreSQL role.

The Garmin Fernet key decrypts stored MapShare credentials independently of dotenvx. Keep it with
the matching database recovery set.
[Credential recovery](database-backups.md#garmin-mapshare-credential-recovery)
