# `@offscreen/temporal-payloads`: the Temporal data converter

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The one data converter of every Temporal Client and Worker: payload encryption, encrypted failure text and large payloads moved to object storage. Server-only.

## Source map

```text
packages/foundation/temporal-payloads/
  src/
    index.ts              # package root export
    key-ring.ts           # KeyRing; readKeyRing: PAYLOAD_CODEC_KEYS → KeyRing (format comment)
    codec.ts              # EncryptionCodec, PayloadDecodeError, the encryption labels and layout
    claim-check.ts        # ClaimCheckCodec, PayloadTooLargeError, CLAIM_THRESHOLD_BYTES, the reference format
    data-converter.ts     # createDataConverter, failureConverterPath
    failure-converter.ts  # failureConverter, loaded by path into the workflow sandbox
  test/unit/              # offline specification tests through createDataConverter and the SDK's codec helpers
  test/integration/       # specification tests against a test-owned Temporal server (test:native)
```

| Export                         | Compiled path   | Role                                                                                                                                                                                            |
| ------------------------------ | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/temporal-payloads` | `dist/index.js` | `createDataConverter`, `failureConverterPath`, `KeyRing`, `readKeyRing`. Decode and size failures reach callers as `ApplicationFailure`s typed `PayloadDecodeError` and `PayloadTooLargeError`. |

## How it works

`createDataConverter` returns `payloadCodecs: [encryption, claim check]` and `failureConverterPath`. The SDK encodes through the codecs in array order and decodes in reverse, so the claim check only sees ciphertext. Encryption seals the serialized `Payload` with AES-256-GCM: 12-byte random nonce, then ciphertext, then 16-byte tag, with the key id as associated data. The claim check measures the encrypted payload; above `CLAIM_THRESHOLD_BYTES` it calls `putIfAbsent` and leaves `{ sha256, size }` in history. The failure converter is the SDK's `DefaultFailureConverter` with `encodeCommonAttributes: true`. It is passed by path because it runs inside the workflow sandbox, so it imports nothing from Node. A prebuilt workflow bundle must be built with the same `failureConverterPath`.

The SDK's own `externalStorage` (1.24) does what the claim check does but is marked experimental. Revisit when it is stable: a driver over `ObjectStorage` could then replace `claim-check.ts`.

A decode error is non-retryable because the key ring is fixed for the life of a process: retrying the same bytes with the same keys cannot succeed. A missing object is permanent; any other storage failure is retried.

## Tests

`pnpm --filter @offscreen/temporal-payloads test` builds and runs the unit specifications. `TEMPORAL_CLI=<path to the pinned Temporal CLI 1.10.1> pnpm --filter @offscreen/temporal-payloads test:native` runs the integration specifications inside an offline user namespace against a test-owned dev server ([WSL setup](../../../infra/host/windows-wsl/README.md)).

## Known gaps

- No lifecycle rule expires the stored objects, so encrypted copies outlive the namespace's three-day history retention indefinitely. The rule belongs to the [object storage platform](../../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md) ([erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure)).
- No prebuilt workflow bundle is built yet; staging and production Workers require one ([Worker](../../../apps/worker/README.md)).
