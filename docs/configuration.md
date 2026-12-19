# Runtime configuration

## Configuration sources

| Environment           | Input and key                                                         |
| --------------------- | --------------------------------------------------------------------- |
| Local Compose         | Ignored root `.env`. An ignored `.env.keys` can decrypt local values. |
| Local branch previews | Worktree `.env` and the ordinary checkout's LOCAL admin hash.         |
| Host tests and checks | Synthetic values supplied by the test launcher.                       |
| Development VPS       | Tracked `.env.development` and `/etc/knut-vandrar/development.keys`.  |
| Production VPS        | Tracked `.env.production` and `/etc/knut-vandrar/production.keys`.    |

Compose receives scoped settings through dotenvx. Use the root `.env` for local configuration and
keep environment files out of `frontend/`. Deployment keys must use mode 0600. Set
`DEPLOY_CONFIG_DIR` on the deployment host if the owner keeps the keys in another directory.

For LOCAL admin sign-in, Compose reads `ADMIN_PASSWORD_HASH` from the primary Git worktree's
ignored `.env`, with its existing `.env.keys` when needed. A preview in a separate clone can set
`KV_LOCAL_ADMIN_CHECKOUT` in its ignored `.env` to the absolute path of the ordinary LOCAL checkout.
Only the admin hash comes from that source. The preview keeps its own origin, API token, PostgreSQL
credentials and session storage. [Set the LOCAL password](local-development.md#editor-access)

## Service settings

| Setting                                                  | Purpose                                                                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `SITE_URL`                                               | Canonical website origin for metadata and discovery.                                                                            |
| `NEXT_PUBLIC_API_URL`                                    | Browser-visible API URL. All `NEXT_PUBLIC_*` values are public.                                                                 |
| `INTERNAL_API_URL`                                       | API address used by the Next.js server. Compose supplies the address on its own network.                                        |
| `FRONTEND_PORT`, `BACKEND_PORT`, `POSTGRES_PORT`         | Host-published ports. Container database connections use `POSTGRES_INTERNAL_PORT`.                                              |
| `ADMIN_ORIGIN`, `ADMIN_PASSWORD_HASH`, `API_WRITE_TOKEN` | Editor origin, sign-in hash, and server-side API credential. [Local editor setup](local-development.md#editor-access)           |
| `OPENAI_API_KEY`                                         | Required encrypted provider credential for each VPS worker. [VPS worker instructions](vps-deployment.md#translation-processing) |

## What Git may disclose

Agents may prepare tracked configuration for assigned work. Use the existing dotenvx public key
for the target environment to encrypt new secrets. Agents may also update non-sensitive settings
and validate ciphertext structure and configuration completeness. Preserve existing credentials,
recipients, and encryption keys. Owner approval is required to rotate credentials or encryption
keys, access private decryption keys, or modify VPS configuration. Only the owner merges and
deploys.

The [backup guard](../scripts/check-backup-artifacts.py) validates ciphertext structure and pins
the visible deployment manifest. When adding settings or changing non-sensitive values, review the
visible changes and update the manifest digest with the configuration. Keep decrypted settings and
private key files outside Git and logs. Reviewers verify required settings, environment labels,
ciphertext, and deployment order before approving the implementation.

## Recovery

Record the configuration revision and offline key reference with the application revision, database
archive, and media inventory. Verify that the matching ciphertext and key can be retrieved before
rotation or retirement. After a compromise, rotate the underlying credentials too. Coordinate
database password changes with the PostgreSQL role.

The Garmin Fernet key decrypts stored MapShare credentials independently of dotenvx. Keep it with
the matching database recovery set.
[Credential recovery](database-backups.md#garmin-mapshare-credential-recovery)

## Editorial deployment keys

Generate each `EDITORIAL_BINDING_KEY` and `API_ACCESS_PROXY_SECRET` independently from 32 random
bytes and encode it as unpadded URL-safe base64. Python’s `secrets.token_urlsafe(32)` produces this
format. Set `DEPLOYMENT_ENVIRONMENT` explicitly to `local`, `dev`,
or `prod`. The environment label is public and can be stored in plaintext. The binding key belongs
only to FastAPI. The proxy proof belongs to FastAPI and the Next server. Keep both out of public
configuration, container builds, client profiles and databases. Encrypt both keys in the tracked
DEV and PROD files. The managed preview launcher creates its own LOCAL keys. Missing configuration
leaves editorial access unavailable. Rotating the binding key creates a new issuer and invalidates
prior credentials. [Client setup](../tools/editorial/README.md)
