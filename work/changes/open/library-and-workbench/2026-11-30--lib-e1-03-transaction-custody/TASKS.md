# LIB-E1-03 | task queue

Base `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`. Status: CORRECTED (independent re-review pending); no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-01, LIB-E1-02. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Wire authority interface and registered SQL policies | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/server/access.ts`, `packages/domain/library/src/server/index.ts`, `packages/domain/library/src/internal/transaction.ts`, `packages/db/src/telemetry/types.ts`, `packages/db/test/database-telemetry.test.ts`, `packages/domain/library/src/internal/context.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §5; SCHEMA §5; CONSTRUCTION §2; packages/db/src/database.ts::transaction; packages/db/src/telemetry/types.ts::resolveRegisteredOperationName. Required corrected contract: CONTRACT §5.1; CONSTRUCTION §1.1.

Algorithm: Define concrete typed bindings and mandatory AuthorityPort using existing Transaction type. Shared policy constructors constant registered names, clamp deadlines, explicit read-only/none vs read committed/none. Register seven library names in DB union/set and prove unknown maps to generic. Do not create real authority implementation; no permissive default. Implement exact authority binding return types and historical adoption lookup method, mandatory internal ServiceContext and typed capability interfaces. Factory assembled by 09 T02, no import of future feature modules. Policy names and positive timeout clipping as selected.

Test / source gate: Repo root: pnpm exec turbo run build --filter=@offscreen/db... --force && pnpm --filter @offscreen/db exec node --test dist/test/database-telemetry.test.js.

Negative discriminator: Missing/false or malformed binding denied, no raw ID telemetry or nested transaction. No caller boolean, wrong exact owner/phase/result/invocation or telemetry IDs.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement exact capacity reservation and row validation | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/internal/capacity.ts`, `packages/domain/library/test/capacity.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §6; SCHEMA §2; CONSTRUCTION §3; PROOF LIB-A6. Required corrected contract: SCHEMA §4.1; PROOF §1.1.

Algorithm: Compute full prospective canonical row size, fixed group charges and counts; bigint exact counters, unique charge by binding/key, same key changed original digest fails. Reserve under budget last; include failed/losing allocations and max worst-case receipt fields before effect. No refund; existing charge replay no increment; settlement uses held capacity. Implement exact B/OR tuple verification and canonical text row checks, original opening dual charge atomic under budget last; operation admission verifies same opening B and original verified IDs/view/grants, no replacement. Continuation distinct OR. D02 never acquires fixture allocation gate; fixture caller owns gate-first.

Test / source gate: Pure arithmetic/bound tests offline via library test.

Negative discriminator: Exhaustion blocks new group before any effect; same key mismatched binding cannot reuse charge. Changed original tuple conflicts, missing precharge held, exact retry no increment.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Implement exact namespace and bounded scoped service construction | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/internal/namespace.ts`, `packages/domain/library/test/namespace.test.mjs`, `packages/domain/library/test/transport.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §2 namespace binding; CONTRACT §4; packages/object-storage/src/s3-object-storage.ts::S3ObjectStorage; packages/foundation/document-versioning/src/document-versioning.ts::DocumentVersioning; CONSTRUCTION §3. Required corrected contract: CONSTRUCTION §§1.1,3.1; CONTRACT §5.1.

Algorithm: Validate descriptor canonical bytes and digest, exact scope/original reservation/configured deployment/bucket association. Compose actual bounded SDK client from descriptor, inject into existing S3 adapter and D01 once per scope; private map max eight. No alternate client or D01 namespace probe on mismatch. Trusted retained manifest identity verified by fixture custodian. Counted adapter instrumentation cannot route. Construct one internally owned exact pinned NodeHttpHandler/S3Client/S3ObjectStorage/DocumentVersioning per scope. Use exact 2s/5s/5s/throwOnRequestTimeout true options and immutable explicit creds, non-routing observer subclass, stable digest match. No default/alternate. Loopback actual pinned cases and actual settlement, trickle remains in flight, unknown PUT readback as selected.

Test / source gate: Repo root: pnpm exec turbo run build --filter=@offscreen/library... --force && pnpm --filter @offscreen/library test (includes bounded localhost transport test; no external network).

Negative discriminator: Swapped valid mappings or changed descriptor refuse before origin; no bucket provision or fallback. Zero alternate probe, one attempt, no early permit release; stalled/truncated/oversize and trickle discriminator.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Implement permit transitions and safe recovery disposition | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/internal/effects.ts`, `packages/domain/library/test/effects.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §5.1; CONTRACT §§4–5; CONSTRUCTION §3; packages/foundation/document-versioning/CONTRACT.md §4.3; PROOF LIB-A3/A4. Required corrected contract: CONTRACT §5.1; SCHEMA §4.1.

Algorithm: Implement pure attempt slot transition checks and private helpers to reserve/issue/return/verify/retire/quarantine exact item under caller receipt locks; only confirmed permit authorizes one D01 call. Preserve original payload/IDs, distinguish uncertain from definitive refusal, no third attempt, no stale callback or live takeover. Implement explicit terminal quarantine disposition; no new effect in same open stage after exhausted/nonrecoverable pending. Implement exact RecoveryKey and original receipt/attempt/holder proof using immutable stopped-executor receipt or durable returned slot. Original namespace digest validated before permit; unknown ACK never yields permission. All feature-specific recovery functions consume shared transitions, no new input or new IDs.

Test / source gate: Repo root: pnpm --filter @offscreen/library test; @offscreen/db focused telemetry test assigned T01.

Negative discriminator: Lost permit ACK, old attempt callback, live holder, terminal/revoked and attempt 3 never authorize origin. Foreign/live/unknown holder refuses, retired stale callback cannot settle.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
