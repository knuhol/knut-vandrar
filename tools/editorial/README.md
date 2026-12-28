# Deliver hike and location content from Codex

1. In the intended environment, open **System → API access → Create credential**. Select Read hikes, Read locations or both and the write permissions needed for the planned delivery. Each entity has separate draft and published write grants. Existing credentials gain no Locations access.
2. Run `make data/content/config` from the worktree. Select LOCAL, DEV or PROD. For LOCAL, enter a ticket from the list of existing previews (for example `KV-66`). The script discovers its API port. DEV and PROD use fixed HTTPS origins. Paste the token at the hidden prompt. DEV also prompts for the existing gate password. The script verifies the read-only context and displays the actual grants before confirming success. It asks before replacing an existing configuration and preserves it when verification fails.

   Each environment has a private curl file under `~/.config/knut-vandrar/editorial/` (directory 0700, file 0600). DEV also uses its expiring gate cookie jar. Only the admin UI manages credential issuance, permissions, expiry and revocation.

3. Run `make data/content/skill` to install or update both `$deliver-hike` and `$deliver-location` under `~/.agents/skills/`. You can also run `./scripts/editorial-skill.sh` directly. Skill updates and credential setup are independent.
4. Invoke `$deliver-hike` or `$deliver-location` in Codex and ask it to verify connectivity to the named environment. It checks the origin, environment and grants using the API. DEV also requires a valid gate cookie.

Location photo reads return a single order across linked photos and uploads, including hidden
entries within the credential’s scope. Read all pages with the same ETag before sending the
[complete order](deliver-location/operations.md). Reordering does not edit the source hike or
change visibility, cover, featured photos or translations.

The [Hikes](deliver-hike/operations.md) and [Locations](deliver-location/operations.md) guides cover discovery, DEV access, writes and reconciliation. Use the current field configuration and target status on every text and photo write. Only Manual targets can be edited. Czech source edits retain normal translation processing. Publication and translation settings stay in Admin.

Read locations includes basic linked hike identities. Read hikes is required for full hike data and images from private or draft hikes. Location edits never modify a source hike. The [location skill](deliver-location/SKILL.md) requires an explicit research request and separate approval of the preview before any researched change or rating proposal can be delivered, including to a draft.

The [v1 OpenAPI specification](openapi-v1.json) documents the complete contract. Remote access uses HTTPS. The API accepts up to 2 MiB of JSON and 25,000,000 bytes per raster upload. The 90-day access log includes mutation outcomes and authorization failures.
