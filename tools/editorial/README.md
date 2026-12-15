# Deliver hike content from Codex

1. In the intended environment, open **System → API access → Create credential**. Select Read hikes and the write permissions needed for the planned delivery.
2. Run `./scripts/editorial-config.sh`. Select LOCAL, DEV or PROD. For LOCAL, enter a ticket from the list of existing previews (for example `KV-66`). The script discovers its API port. DEV and PROD use fixed HTTPS origins. Paste the token at the hidden prompt. DEV also prompts for the existing gate password. The script verifies the read-only context and displays the actual grants before confirming success. It asks before replacing an existing configuration and preserves it when verification fails.

   Each environment has a private curl file under `~/.config/knut-vandrar/editorial/` (directory 0700, file 0600). DEV also uses its expiring gate cookie jar. Only the admin UI manages credential issuance, permissions, expiry and revocation.

3. From the reviewed worktree, install or update the skill.

   ```sh
   mkdir -p "$HOME/.agents/skills/deliver-hike"
   cp tools/editorial/deliver-hike/{SKILL.md,operations.md} "$HOME/.agents/skills/deliver-hike/"
   ```

4. Invoke `$deliver-hike` in Codex and ask it to verify connectivity to the named environment. It checks the origin, environment, deployment identifier and credential grants. The deployment identifier comes from the API. For DEV, the existing preview gate also requires a valid cookie.

The [operation guide](deliver-hike/operations.md) covers discovery, DEV access, writes and reconciliation. The [v1 OpenAPI specification](openapi-v1.json) documents the complete contract. Remote access uses HTTPS. The API accepts up to 2 MiB of JSON and 25,000,000 bytes per raster upload. The 90-day access log includes mutation outcomes and authorization failures.
