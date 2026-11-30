# LIB-E1-04 | task queue

Base `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`. Status: PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required); no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-03. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Reserve authored release before origin | PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required)

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/src/server/reference-releases.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §§2,5; SCHEMA §§2,4,5.2 reference; CONSTRUCTION §§2–3; packages/domain/library/src/internal/capacity.ts. Required corrected contract: SCHEMA §§2.2,4.1; CONTRACT §5.1.

Algorithm: Lock exact author intent/permission, collection then release, enforce positive author and matching purpose/predecessor. Genesis reserves scope with original immutable namespace and empty collection; successor verifies original scope. Charge and persist immutable original inputs/IDs and receipt before origin; hold unresolved/quarantined predecessor; no conflicting duplicate. Consume ReferenceBinding Q, exact B reference charge, original publisher permission/entry IDs/namespace. Preserve selected predecessor and quarantine lane.

Test / source gate: Source gate; T04 proof assignment.

Negative discriminator: Same key changed input, denied author, wrong predecessor/scope, cap exhaustion produce no origin. Same key changed Q or scope refuses before effect.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Execute and recover original reference preparation | PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required)

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/reference-releases.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: SCHEMA §5.1–5.2 reference; packages/domain/library/src/internal/effects.ts; packages/domain/library/src/internal/namespace.ts; SCHEMA §4; CONSTRUCTION §3. Required corrected contract: CONTRACT §5.1; SCHEMA §4.1; CONSTRUCTION §3.1.

Algorithm: Process bounded exact entry order, use reserved D01 create/revise and original parent, durable one-at-a-time verified refs. Recheck authority/namespace on each dispatch/settlement; skip verified items and preserve original attempt/capacity. Compute exact reference preparation commitment after verification. Explicit trusted recovery only. Use exact original RecoveryKey for recoverReference; same request text/digest, durable scope pair and actual one scoped service. No new effect on replay without confirmed permit.

Test / source gate: Source gate.

Negative discriminator: Partial restart cannot mint new IDs or use other bucket; unknown ACK never yields second charge. No foreign bucket, new input or holder bypass.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Admit reference and revoke live release/attachment permissions | PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required)

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/src/server/reference-releases.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: CONTRACT §5; SCHEMA §§2,5.2 reference; CONSTRUCTION §2; packages/domain/library/src/persistence/schema.ts. Required corrected contract: CONTRACT §5.1; CONSTRUCTION §1.1.

Algorithm: SQL-only admitReference in caller tx; verify original author/predecessor and verified receipt, append sparse root, member changes and release epoch1, mark admitted. withdrawRelease and revokeAttachment use exact expected epoch, positive control port, conflicting locks, monotonic transition once, authorized replay. No reissue/regrant, no mutable root change. Expose internal makeReference(context) returning exact trusted reference methods plus recoverReference; no public feature barrel export; final factory 09 T02. Exact positive control bindings and epoch-return DTOs.

Test / source gate: Source gate; T04 targeted contract checks.

Negative discriminator: Stale epoch/foreign caller refuses; old immutable view unchanged after withdrawal. No raw repo or fixture implementation in production.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Bind reference discriminators to maintained tests | PLANNER-READY (dependency-gated; readiness-01, corrected predecessor required)

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/reference-contract.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: packages/domain/library/src/server/reference-releases.ts; SCHEMA §5.2 reference; PROOF LIB-A3/A6; CONSTRUCTION §3. Required corrected contract: PROOF §§3.1–3.2; CONTRACT §5.1; SCHEMA §4.1.

Algorithm: Add offline exact tuple/role/predecessor and transition checks, no fake SQL authority PASS; assign actual DB races/rollback/recovery and namespace swap to LIB-E1-12, including same revision in wrong bucket. Bind exact original Q/B reference reservation, predecessor/root, publisher withdrawal, quarantine, namespace and recovery discriminators to maintained tests; actual SQL and origin races assigned native.

Test / source gate: pnpm --filter @offscreen/library test.

Negative discriminator: No test substitutes fake document engine or permissive authorization for native proof. No successor bypasses unresolved quarantined lane; same-key changed input and foreign scope refuse.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
