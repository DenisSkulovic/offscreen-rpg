# W6-07b | Temporal payload confidentiality and claim check

**State: DONE at source scope (2026-12-06).** Joined on `implementation/wave-vi-first-playable` from `change/w6-07b-temporal-payload-codec` (reviewed candidate `98588afad`); independent diff review ACCEPT WITH DEFERRED (no Critical/High). Receipt in [PROOF](VERIFICATION.md#construction-receipt-2026-12-06). Production bucket lifecycle (10-day expiry) and key provisioning belong to deployment ownership and stay outside this Change; no shared bucket, key or namespace was provisioned.
- **Kind:** implementation.
- **Authority:** owner ratification of the Wave VI designs at `7aa286d42` (2026-12-06), scope: design, canon promotion and construction planning.

**Outcome.** A foundation package `@offscreen/temporal-payloads` gives every Temporal Client and Worker one data converter: AES-256-GCM payload encryption with a rotating key ring, failure attributes encoded through the codec, and a codec-level claim check that moves encrypted payloads over 128 KiB into object storage under story-free, content-addressed keys.

**Measurable postconditions:**
- The E1 canary passes with the production module: zero canary hits in raw history, `temporal workflow show` and `describe`, including failure messages, stacks and a pending heartbeat.
- The E4 claim check passes against `LocalObjectStorage`: round trip, Worker restart and history replay; history holds only references.
- An object-storage outage blocks decoding before any Activity code runs.

## Authority and baseline

- **Design:** [DUR §9 table](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#9-temporal-history-content-payloads-versioning-and-run-transfer-dur-inv-1-concluded) (confidentiality, large payloads, payload ceiling, retention and erasure) and [§11 FND and object-storage rows](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#11-counterpart-obligations); [§12 E1, E4](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#12-proof).
- **Baseline:** `main` `9ec1a05f4` or later. No Wave V or W6 predecessor: this Change is eligible to start now, in parallel with W6-04 and W6-05.

## Scope

- **New package** `packages/foundation/temporal-payloads`: `src/{codec,key-ring,claim-check,failure-converter,data-converter}.ts`, `src/index.ts`, `./testing` subpath (replay helper), tests, README.
- **Object storage:** `LocalObjectStorage.sweepOlderThan(prefix, ageMs)` on the local adapter only, emulating the 10-day bucket rule for local and test use. The `ObjectStorage` interface is unchanged (DUR §9).
- **Lint and module graph:** add `@offscreen/temporal-payloads` to the server-only specifiers in `eslint.config.mjs:90` and the backend ban list.
- **Excluded:** the S3 bucket, its lifecycle rule and service-identity policy (deployment, held); key provisioning; Worker and Client wiring (W6-07 T06 and W6-08); per-story keys (not selected); SDK `externalStorage` (experimental, not selected).

**Placement.** DUR assigns codec and key custody to FND but names no package. It cannot live in `apps/worker` (the API Client needs the same converter) or in `@offscreen/story-play` (it is story-free and WRK-D01 will reuse it). A foundation package with two real consumers is the conventional home; recorded for the readiness review.

## Collisions

- `packages/foundation/object-storage/src/local-object-storage.ts`: one added method; no other Change edits it.
- `pnpm` catalog: `@temporalio/common` 1.24.0 (custodian; shared with W6-07).
- `eslint.config.mjs:90`: one-token edit; serialize with any concurrent lint-list edit.

## Route

- **Tasks:** [TASKS](SUBTASKS.md), T01–T03. **Proof:** [PROOF](VERIFICATION.md).
- **Downstream:** W6-07 T06 (Worker) and W6-08 (API Client) consume `createDataConverter` and `failureConverterPath`.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Disposition | Evidence |
| --- | --- | --- |
| Product | unchanged | — |
| Technical | changed at closure: `docs/technical/platform/persistence-and-caching.md` or the Temporal canon page gains the payload-encryption and claim-check statement, if not already present | closure check |
| Code | new package; one adapter method; negative: a tampered blob, a wrong key id or an unknown claim encoding fails decoding | [PROOF](VERIFICATION.md) |
| Related | `packages/README.md` inventory row | link health |

## Reconciliation ledger (required before Done)

At closure: `packages/README.md`; DUR §11 FND row; group README.
