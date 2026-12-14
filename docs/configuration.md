# Runtime configuration

| Target | Source |
| --- | --- |
| Local | Ignored root `.env`. For encrypted local values use the ignored `.env.keys`. |
| Host checks | Synthetic values from the check launcher. |
| Development | `.env.development` and `/etc/knut-vandrar/development.keys`. |
| Production | `.env.production` and `/etc/knut-vandrar/production.keys`. |

`make setup` copies `.env.example` on first use and generates a local database password. Edit the existing root `.env` to change ports or credentials. `make up` reads it through dotenvx and passes only the settings declared by each Compose service. Keep frontend-specific `.env` files out of `frontend/`. `NEXT_PUBLIC_*` values are browser-visible. The Next.js server uses a separate internal API address. [Local commands](local-development.md)

Deployments use the selected dotenvx file and a mode-0600 file holding that environment's key. `DEPLOY_CONFIG_DIR` can select another key directory. Decrypted configuration goes directly to Compose. `POSTGRES_PORT` is the published port. Container connections use `POSTGRES_INTERNAL_PORT` and their own Compose network. `COMPOSE_PROFILES=translations` enables the optional worker in a deployment.

## What Git may disclose

Only the owner may approve deployment ciphertext, its recipient and readable metadata. The [backup guard](../scripts/check-backup-artifacts.py) checks ciphertext structure and pins the owner-approved visible text of the selectively encrypted files. Keep local inputs and private keys outside Git. Key rotation requires the matching ciphertext and key to be recoverable together.

## Recovery

Keep the configuration revision and offline key reference with the matching application revision, database backup and media. Rehearse retrieval before changing or retiring either key. Rotate underlying credentials after a compromise. Coordinate any PostgreSQL password change with the role. The Garmin Fernet key separately protects stored MapShare credentials and belongs in the matched recovery set. [Database and media backups](database-backups.md)
