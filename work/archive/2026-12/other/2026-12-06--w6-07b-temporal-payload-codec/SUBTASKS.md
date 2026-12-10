# W6-07b | Task queue

- **Base:** `main` `9ec1a05f4` or later; record the SHA at dispatch.
- **State:** PLANNED — not commissioned. **Selected task:** none.
- **Contract owner:** [DUR §9](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#9-temporal-history-content-payloads-versioning-and-run-transfer-dur-inv-1-concluded) and [CHANGE](ISSUE.md).
- **Shared locks:** the new package's `package.json`, the catalog and the lockfile belong to the custodian.
- **DAG:** T01 → T02 → T03, serial (one package `dist/`). T02's object-storage edit is a different package but its test consumes T01.

## T01 | Encryption codec, key ring and failure converter | PLANNER-READY

- **Depth:** PATCH (cryptography).
- **May write:** `packages/foundation/temporal-payloads/{src/{codec,key-ring,failure-converter,data-converter,index}.ts,test/unit/codec.test.ts,package.json scripts,README.md,tsconfig.json}`; `eslint.config.mjs:90` (add `temporal-payloads` to the server-only specifier list and the backend ban list; one-token edit, serialized with W6-04 T06 and W6-07).
- **Read:** `node_modules/@temporalio/common` 1.24.0 `lib/internal-non-workflow/codec-helpers.js:23–40` (encode first-to-last, decode last-to-first) and `:155–160` (`encodeFailure` passes encoded attributes through the codecs); DUR §9 "Confidentiality".
- **Algorithm:**
  - `KeyRing = {current: {id, key: Buffer(32)}, previous: {id, key}[]}`; constructor refuses a wrong key length or a duplicate id.
  - `EncryptionCodec implements PayloadCodec`: encode each payload by serializing it (`Payload.encode`) and sealing it with AES-256-GCM, 12-byte random IV, the key id as associated data; output metadata `encoding = binary/encrypted`, `encryption-key-id`; data `iv ‖ ciphertext ‖ tag`. Decode passes through payloads without that encoding, looks the key up in current then previous, and throws a non-retryable `PayloadDecodeError` (sanitized message) for an unknown id or a failed tag.
  - `failure-converter.ts` exports the named `failureConverter` (the SDK reads that name) `= new DefaultFailureConverter({encodeCommonAttributes: true})`; `failureConverterPath` is its resolved file path (exported constant).
  - `createDataConverter({keyRing, claimCheck?})` returns `{payloadCodecs: [encryption, claimCheck?], failureConverterPath}`.
- **Test:** round trip; decoding with a previous key; rotation (encode with B, decode with ring {B, A}); a flipped byte and an unknown id fail; failure message and stack encrypted after `encodeFailure`.
- **Stop:** 1.24.0 lacks `failureConverterPath` on the Client or bundle options.

## T02 | Claim check and local lifecycle emulation | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T01.
- **May write:** `temporal-payloads/src/claim-check.ts`, `test/unit/claim-check.test.ts`; `packages/foundation/object-storage/src/local-object-storage.ts` (one method), `object-storage/test/unit/local-sweep.test.mjs`.
- **Read:** `object-storage/src/object-storage.ts:25–35` (`putIfAbsent`, `get(key, maxBytes)`, `maximumObjectBytes` 32 MiB); `local-object-storage.ts:28–115`; DUR §9 "Large payloads".
- **Algorithm:**
  - `ClaimCheckCodec({storage, namespace, thresholdBytes = 131_072})`: on encode, a payload whose serialized size exceeds the threshold is stored with `putIfAbsent('temporal/<namespace>/<sha256hex>', bytes, 'application/octet-stream')` (`already-exists` is accepted because the key is the content hash) and replaced by metadata `encoding = offscreen/claim-v1` and data `{"sha256", "size"}`. A payload over 32 MiB throws before any write. On decode: `get(key, size)`, verify SHA-256 and size, else throw `PayloadDecodeError`; a storage error propagates (the Workflow task retries; no Activity runs).
  - `LocalObjectStorage.sweepOlderThan(prefix, ageMs)`: delete files under the prefix whose mtime is older than `ageMs`; returns the count. Not on the interface.
- **Test:** under, at and over the threshold; idempotent re-encode; a tampered blob fails; a missing blob fails; sweep deletes only aged files under the prefix.
- **Stop:** `ObjectStorage` would need a new interface method.

## T03 | Canary and replay tests (native) | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T02.
- **May write:** `temporal-payloads/src/testing.ts` (`replayWithConverter`), `test/integration/{canary,claim-check}.integration.ts`, `package.json` script `test:native`.
- **Read:** `packages/ai/models/package.json` `test:agent-durable` and `test/integration/durable/fixture-server.ts:28–44`; [PROOF](VERIFICATION.md).
- **Algorithm:** a test Workflow and Activity that carry a canary string as input, result, heartbeat detail and thrown failure message; run on the pinned dev server under `unshare --net`; implement PROOF G02.
- **Stop:** a case needs network access.
