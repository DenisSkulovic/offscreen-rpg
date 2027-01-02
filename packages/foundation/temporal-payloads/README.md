# `@offscreen/temporal-payloads`: the Temporal data converter

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The one data converter of every Temporal Client and Worker: payload encryption, encrypted failure text and large payloads moved to object storage. Server-only.

## Source map

The folders under `src/`, and what each is for, are listed in [Folders](REQUIREMENTS.md#folders). Offline specification tests sit beside their files; `test/public/` holds those of the assembled converter and the built export, and `test/integration/` those against a test-owned Temporal server.

| Export                         | Compiled path   | Role                                                                                                                                                                                            |
| ------------------------------ | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/temporal-payloads` | `dist/index.js` | `createDataConverter`, `failureConverterPath`, `KeyRing`, `readKeyRing`. Decode and size failures reach callers as `ApplicationFailure`s typed `PayloadDecodeError` and `PayloadTooLargeError`. |

## How it works

`createDataConverter` returns `payloadCodecs: [encryption, claim check]` and `failureConverterPath`. The SDK encodes through the codecs in array order and decodes in reverse, so the claim check only sees ciphertext. Encryption seals the serialized `Payload` with AES-256-GCM: 12-byte random nonce, then ciphertext, then 16-byte tag, with the key id as associated data. The claim check measures the encrypted payload; above `CLAIM_THRESHOLD_BYTES` it calls `putIfAbsent` and leaves `{ sha256, size }` in history. The failure converter is the SDK's `DefaultFailureConverter` with `encodeCommonAttributes: true`. It is passed by path because it runs inside the workflow sandbox, so it imports nothing from Node. A prebuilt workflow bundle must be built with the same `failureConverterPath`.

The SDK's own `externalStorage` (1.24) does what the claim check does but is marked experimental. Revisit when it is stable: a driver over `ObjectStorage` could then replace `claim-check.codec.ts`.

Decoding refuses every payload that the encryption did not write, so a Client or Worker built without the converter is noticed as soon as it hands over a readable input or result. A decode error is non-retryable because the key ring is fixed for the life of a process: retrying the same bytes with the same keys cannot succeed. A missing object is permanent; any other storage failure is retried.

## Tests

`pnpm test:unit --filter=@offscreen/temporal-payloads` runs the unit specifications. `pnpm test:integration --filter=@offscreen/temporal-payloads`, with the services of `scripts/test-services.sh`, starts a Temporal server and searches what it stored for the clear text.

## Known gaps

- The store beside the local cluster and a developer's store expire the stored objects; in a developer's, what was stored before the rule stays until removed by hand. Nothing here sets such a rule in a store that an operator attaches, so there encrypted copies outlive the namespace's three-day history retention indefinitely. The rule belongs to the [object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md) ([erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure)).
- No prebuilt workflow bundle is built yet; staging and production Workers require one ([Worker](../../../apps/worker/README.md)).
