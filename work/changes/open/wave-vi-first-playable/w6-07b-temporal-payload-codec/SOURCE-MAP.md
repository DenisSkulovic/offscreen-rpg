# W6-07b | Source map

Verified 2026-12-06 on `main` `9ec1a05f4`, Node v24.19.0.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/foundation/` | `cache`, `config`, `db`, `object-storage`, `observability`, `text-versioning`; no Temporal package | New `temporal-payloads` |
| `packages/ai/models/package.json:31–35` | `@temporalio/{activity,client,testing,worker,workflow}` pinned 1.24.0 directly, not in the catalog | Catalog move (custodian, shared with W6-07) |
| `@temporalio/common` 1.24.0 `lib/internal-non-workflow/codec-helpers.js:23–40` | Encode runs codecs first to last; decode last to first | `[encryption, claimCheck]` stores ciphertext |
| same file `:155–160` | `encodeFailure` sends `encodedAttributes` through the codecs | Message and stack encrypted with `encodeCommonAttributes: true` |
| `@temporalio/common` `lib/converter/data-converter.d.ts` | `payloadCodecs`; `externalStorage` marked experimental | Codec route selected (DUR §9) |
| DUR §9 (E1 note) | A failure converter passed as an object is silently ignored in 1.24.0; `failureConverterPath` works | Path-based converter (T01) |
| `packages/foundation/object-storage/src/object-storage.ts:25–35` | `ObjectStorage` has `putIfAbsent` and `get(key, maxBytes)`; `maximumObjectBytes` 32 MiB | Used unchanged |
| `object-storage/src/local-object-storage.ts:28`, `:88` | `LocalObjectStorage` with `putIfAbsent`, `get`, `exists`; exported via `./testing` | Adds `sweepOlderThan` (T02) |
| `eslint.config.mjs:90` | Server-only specifier regex lists foundation packages | Add `temporal-payloads` |
| `packages/ai/models/test/integration/durable/fixture-server.ts:28–44` | Pinned CLI SHA-256 and restricted environment | Native harness pattern (T03) |

## Gaps

- **Placement** (see CHANGE): DUR names FND custody but no package; a new foundation package is proposed and recorded for the readiness review.
- None blocking.
