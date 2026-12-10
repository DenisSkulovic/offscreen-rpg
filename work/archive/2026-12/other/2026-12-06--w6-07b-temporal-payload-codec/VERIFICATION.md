# W6-07b | Proof

All NOT RUN at planning. Native gates use the pinned `TEMPORAL_CLI` (CLI 1.10.1, server 1.32.2) under `unshare --net` and `LocalObjectStorage` in a temporary directory; an unset `TEMPORAL_CLI` means NOT RUN, never PASS. No bucket, key store or shared namespace.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Build, typecheck and unit tests of `@offscreen/temporal-payloads` and `@offscreen/object-storage`; lint (server-only specifier list); module graph |
| G02 native (T03) | Join | Cases below |
| Bucket lifecycle and service-identity read policy | Deployment (held) | 10-day rule and read restriction verified in the target environment by its operator |

## G02 cases

- **E1 canary (DUR §12 case 4):** a canary in Workflow input, Activity input and result, heartbeat details and a thrown failure message. Zero hits in raw history, `temporal workflow show`, `describe` and the pending-activity view. Visible metadata is limited to failure type, `nonRetryable`, type names, ids, worker identity and cause depth. **Negative control:** the same run without the codec shows the canary.
- **Rotation and replay:** histories written under key A replay with ring {B current, A previous}; with A removed, replay fails at decode with `PayloadDecodeError`.
- **E4 claim check (DUR §12 case 5):** a 600 KiB Activity input and result round-trip; history holds references of about 90 bytes; the stored blob is ciphertext (no canary); Worker restart and `replayWithConverter` pass.
- **Outage:** storage made unreadable before an Activity is scheduled: the Workflow task fails and retries, the Activity never starts, and it completes after storage returns.
- **Sweep:** blobs older than the configured age are removed; a replay of a closed history whose blob was swept fails at decode, documenting why the lifecycle is 10 days against the 8-day reference bound.

## Owned elsewhere

- Worker and Client wiring, pinned deployments and the CI replay of Story Play histories (DUR §12 case 12): W6-07.
- Erasure-driven execution deletion (case 13): W6-07.

## Construction receipt (2026-12-06)

Source: `change/w6-07b-temporal-payload-codec` at `98588afad` (base `implementation/wave-vi-first-playable` `0ab0ed888`). Local disposable resources only.
- **G01: PASS.** `@offscreen/temporal-payloads` unit 11/11; `@offscreen/object-storage` unit 24/24 (with `sweepOlderThan`); `typecheck:native` PASS; workflow bundle with `failureConverterPath` builds; eslint clean on the new package and `eslint.config.mjs`; `repo:module-graph:test` 38/38. `repo:module-graph` reports pre-existing `unresolved-relative` entries in `scripts/repo-tools`, none for this package.
- **G02: PASS.** `TEMPORAL_CLI=<temporal-cli 1.10.1> pnpm --filter @offscreen/temporal-payloads test:native`: 2/2 (E1 canary with negative control; E4 claim check: 600 KiB round trip, worker restart and replay, outage fails closed, swept blob breaks replay).
- **Independent diff review:** ACCEPT WITH DEFERRED. Deferred Low: the unit test imports an SDK-internal `codec-helpers` path (re-verify on Temporal upgrades); `@temporalio/*` pinned in the package, not the catalog (move when a second package adopts Temporal); AAD binds the key id only, as DUR §9 states.
- **Deviation recorded:** `failure-converter.ts` exports the named `failureConverter`, which the SDK reads.

