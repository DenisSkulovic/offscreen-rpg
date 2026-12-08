# @offscreen/temporal-payloads

Server-only foundation package: the one Temporal data converter shared by every Client and Worker ([DUR section 9](../../../work/designs/open/durable-agent-execution/E2-CANDIDATE.md#9-temporal-history-content-payloads-versioning-and-run-transfer-dur-inv-1-concluded)).

- **Encryption:** `EncryptionCodec` seals each serialized Payload with AES-256-GCM (12-byte random IV, key id as associated data). `KeyRing` holds the current key and previous keys for decoding during rotation. A wrong key id or failed tag throws the non-retryable `PayloadDecodeError`.
- **Failures:** `failure-converter.ts` exports `failureConverter` (`encodeCommonAttributes: true`), so failure messages and stacks go through the codecs. The SDK needs a path, not an object: pass `failureConverterPath`.
- **Claim check:** `ClaimCheckCodec` stores encrypted payloads over 128 KiB in object storage at `temporal/<namespace>/<sha256>` and leaves a reference in history. Storage errors propagate so the task retries before any Activity runs.
- **Assembly:** `createDataConverter({ keyRing, claimCheck? })` returns `{ payloadCodecs: [encryption, claimCheck?], failureConverterPath }`.
- **Codec server:** `@offscreen/temporal-payloads/codec-server` serves Temporal's remote decode protocol over the same codec chain, for one namespace, to one Temporal UI origin, behind a one-run login link. Development only; `pnpm dev:codec` ([runbook](../../../docs/runbooks/development.md#showing-decoded-payloads)).

No bucket, lifecycle rule or key is provisioned here. Key custody and wiring belong to the composition roots.
