# Deliver hike content

Install the shared `deliver-hike` skill in the local ChatGPT desktop app and in Codex. Both clients use the same signed macOS executable and versioned API. The skill accepts approved conversation text, original files or an explicitly selected repository revision. Its [operation guide](deliver-hike/operations.md) describes discovery, conditional writes and receipts.

## Build and configure the local client

Build from reviewed source on the owner's Mac. Install the executable outside content checkouts. Use a code-signing identity the owner controls. The following commands take the certificate name from `SIGNING_IDENTITY`.

```sh
swiftc -parse-as-library -O tools/editorial/Delivery.swift -o kv-deliver
codesign --force --options runtime --identifier se.vandrar.editorial.delivery --sign "$SIGNING_IDENTITY" kv-deliver
codesign --verify --strict --verbose kv-deliver
```

Record the installed absolute executable path with the skill in each client. The owner creates a named API credential in **System → API access** in the intended environment. Save its one-time value directly in a local login Keychain generic-password item. Set the service (item name) to `se.vandrar.editorial.bearer` and the account to the profile name. In Access Control, restrict access to the installed signed executable. Keep the item local, with iCloud synchronization off. Repeat per environment. Separate credentials per client allow independent revocation. A lost token requires replacement and revocation. Avoid passing credentials to shell commands or sharing creation-dialog screenshots.

In the private directory `~/Library/Application Support/Knut vandrar/Editorial`, create one owner-controlled JSON file per profile. Names use lowercase letters, digits and hyphens. Copy the deployment identifier from the credential reveal. For example, `kv-66.json` has the following shape.

```json
{"environment":"local","issuer":"<64 hex digits from the preview>","port":56349}
```

Use the assigned **API** port for a preview. The helper connects only to literal loopback for local profiles. DEV and PROD profiles use their pinned HTTPS origins. The DEV gate requires an additional local Keychain item with service `se.vandrar.editorial.dev-gate` and the same profile account. The helper uses the existing gate login and privately retains its expiring cookie. A disabled DEV gate or expired credential stops delivery. No port forwarding or public exposure is needed.

Keep profile files and the executable outside editable repositories. Copy the reviewed `tools/editorial/deliver-hike` directory to the personal skills directory `~/.agents/skills/deliver-hike`. Check the Skills sidebar in the local ChatGPT desktop app and the `/skills` picker in Codex. [OpenAI skill installation and invocation](https://learn.chatgpt.com/docs/build-skills)

In ChatGPT Work select it with `@deliver-hike` in a local desktop task. In Codex invoke `$deliver-hike`. Both require local execution, the installed helper, access to the selected source files and reachability of the profile's API. Production configuration and any actual draft delivery remain owner-controlled.

## API contract

The [v1 OpenAPI specification](openapi-v1.json) describes the mounted API at `/api/editorial/v1`. Its live schema is available at `/api/editorial/v1/openapi.json`. Read the target item and use the returned ETag as `If-Match`. Send an `Idempotency-Key` containing a UTC Unix timestamp, a period and 32 random UUID hex digits. The receipt is written in the same transaction as the change. Lookup requires the original active credential. A response lost after commit can be reconciled for 90 days. New execution is limited to the first 24 hours. An absent receipt alone cannot establish failure.

Inspect the request ID, error detail and status. A 403 requires the grant for the target's current publication state. A 409 requires inspection of the current content, request key or acknowledged removal. A 412 requires a fresh read and a decision about conflicting changes. A 428 requires the exact ETag. Validation errors reject the entire individual operation. A timeout or storage error requires reconciliation. Report every intended operation, including those still unattempted or uncertain.

Remote access requires HTTPS. The service bounds incoming JSON at 2 MiB and static raster uploads at 25,000,000 bytes, and applies the gallery's image decoding limits. Per-minute admission budgets are 240 requests per source, 120 per credential, 30 mutations and 10 uploads. Limits are local to the existing single backend process.
