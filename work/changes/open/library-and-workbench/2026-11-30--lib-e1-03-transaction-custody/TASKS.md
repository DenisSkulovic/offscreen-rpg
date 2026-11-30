# LIB-E1-03 | task queue

Base `32ee651bc613bbf97fcad23a767c288d614f74cc`. Status: PROPOSED; no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-01, LIB-E1-02. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Wire authority interface and registered SQL policies | PROPOSED

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/server/access.ts`, `packages/domain/library/src/server/index.ts`, `packages/domain/library/src/internal/transaction.ts`, `packages/db/src/telemetry/types.ts`, `packages/db/test/database-telemetry.test.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §5; SCHEMA §5; CONSTRUCTION §2; packages/db/src/database.ts::transaction; packages/db/src/telemetry/types.ts::resolveRegisteredOperationName.

Algorithm: Define concrete typed bindings and mandatory AuthorityPort using existing Transaction type. Shared policy constructors constant registered names, clamp deadlines, explicit read-only/none vs read committed/none. Register seven library names in DB union/set and prove unknown maps to generic. Do not create real authority implementation; no permissive default.

Test / source gate: Build @offscreen/db and run focused dist/test/database-telemetry.test.js; library T04 covers composition.

Negative discriminator: Missing/false or malformed binding denied, no raw ID telemetry or nested transaction.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement exact capacity reservation and row validation | PROPOSED

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/internal/capacity.ts`, `packages/domain/library/test/capacity.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §6; SCHEMA §2; CONSTRUCTION §3; PROOF LIB-A6.

Algorithm: Compute full prospective canonical row size, fixed group charges and counts; bigint exact counters, unique charge by binding/key, same key changed original digest fails. Reserve under budget last; include failed/losing allocations and max worst-case receipt fields before effect. No refund; existing charge replay no increment; settlement uses held capacity.

Test / source gate: Pure arithmetic/bound tests offline via library test.

Negative discriminator: Exhaustion blocks new group before any effect; same key mismatched binding cannot reuse charge.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Implement exact namespace and bounded scoped service construction | PROPOSED

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/internal/namespace.ts`, `packages/domain/library/test/namespace.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §2 namespace binding; CONTRACT §4; packages/object-storage/src/s3-object-storage.ts::S3ObjectStorage; packages/foundation/document-versioning/src/document-versioning.ts::DocumentVersioning; CONSTRUCTION §3.

Algorithm: Validate descriptor canonical bytes and digest, exact scope/original reservation/configured deployment/bucket association. Compose actual bounded SDK client from descriptor, inject into existing S3 adapter and D01 once per scope; private map max eight. No alternate client or D01 namespace probe on mismatch. Trusted retained manifest identity verified by fixture custodian. Counted adapter instrumentation cannot route.

Test / source gate: Offline loopback transport and mismatch tests; native retained deployment restart LIB-A8.

Negative discriminator: Swapped valid mappings or changed descriptor refuse before origin; no bucket provision or fallback.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Implement permit transitions and safe recovery disposition | PROPOSED

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/internal/effects.ts`, `packages/domain/library/test/effects.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §5.1; CONTRACT §§4–5; CONSTRUCTION §3; packages/foundation/document-versioning/CONTRACT.md §4.3; PROOF LIB-A3/A4.

Algorithm: Implement pure attempt slot transition checks and private helpers to reserve/issue/return/verify/retire/quarantine exact item under caller receipt locks; only confirmed permit authorizes one D01 call. Preserve original payload/IDs, distinguish uncertain from definitive refusal, no third attempt, no stale callback or live takeover. Implement explicit terminal quarantine disposition; no new effect in same open stage after exhausted/nonrecoverable pending.

Test / source gate: Repo root: pnpm --filter @offscreen/library test; @offscreen/db focused telemetry test assigned T01.

Negative discriminator: Lost permit ACK, old attempt callback, live holder, terminal/revoked and attempt 3 never authorize origin.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
