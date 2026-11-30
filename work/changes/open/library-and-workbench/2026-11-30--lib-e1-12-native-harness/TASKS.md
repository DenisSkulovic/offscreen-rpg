# LIB-E1-12 | task queue

Base `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`. Status: CORRECTED (independent re-review pending); no dispatch. Serial T01 → T02 → T03 → T04. Predecessors: LIB-E1-10, LIB-E1-11. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Build disposable target/identity and native runner guards | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/test/fixtures/native-target.ts`, `packages/domain/library/test/native-runner.mjs`, `packages/domain/library/test/native-target.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF §§1–3; CONSTRUCTION §§3,5; packages/db/test/database.integration.ts; packages/foundation/document-versioning/CONTRACT.md §4.3. Required corrected contract: CONSTRUCTION §5.1; PROOF §1.1.

Algorithm: Require explicit owned target receipt and exact nonce/DB name/host/cluster/namespace/PVC/PV/bucket map, no implicit URL or credentials, no production connection. Verify retained target identity on restart; apply existing migration runner only to owned disposable DB and fixture DDL only there. Process deadline 45 min per native run, per barrier 15 s, SQL policy 5/2/1s, storage handler 2/5/5s; stop/retain on failure or uncertain holder, no Promise.race success. Separate cleanup action with exact target and authorization. Implement exact strict manifest/authorization/credential and target guard, owned Docker/PG identity/read-only preflight, explicit public applyMigrations, explicit kubectl verified scope/forward and process supervisor phases/exit receipts. No fallback target/provision/cleanup.

Test / source gate: Repo root: pnpm --filter @offscreen/library run build:fixtures && pnpm --filter @offscreen/library test (offline guards; no real target connection).

Negative discriminator: Missing/mismatched identity, foreign scope, absent ownership or forbidden target refuse before connection/provision/delete. Missing or mismatched nonce/UID/digest/permission/host refuses before affected operation.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Build maintained historical, opening and mutation native cases | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/fixtures/native-history.ts`, `packages/domain/library/test/fixtures/native-mutations.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF LIB-A2/A3/A4; packages/domain/library/test/fixtures/admission.ts; packages/domain/library/test/fixtures/mission.ts; packages/domain/library/test/fixtures/composition.ts; CONSTRUCTION §5. Required corrected contract: CONSTRUCTION §§3.1,5.2; PROOF §3.2.

Algorithm: Actual separate SQL sessions with explicit barriers: historical as-of/filter/cursor, scope denial and zero origin, partial opening/reference restart and swapped valid mapping with existing identical revision, authorization substitution, exact stage replay, after-I/O private discard/revise/seal/terminal and both compare operands, unknown ACK/returned/stopped holder/attempt caps; count actual origin and assert no effect inside tx. Use fixed synthetic data and separate bounded budgets for scenarios. Implement exact scenario-local tx ordinal barriers, current read both operands after actual D01 settled, caller ACK suppression after real commit distinct from driver failure, permit lost ACK zero origin, returned/stopped holder only. Actual selected scoped service counters and no I/O under tx.

Test / source gate: Compile/source gate; native acceptance runs cases.

Negative discriminator: Each documented H01–H03 discriminator must observe actual row and origin counts, not mocked OK. Wrong event or timeout holds proof; no sleep synchronization or early settlement.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Build maintained atomic adoption/capacity/stress native cases | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/fixtures/native-adoption.ts`, `packages/domain/library/test/fixtures/native-capacity.ts`, `packages/domain/library/test/fixtures/native-plans.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF LIB-A5/A6/A7; SCHEMA §§3,5,6; packages/domain/library/test/fixtures/publication.ts; CONSTRUCTION §5. Required corrected contract: CONSTRUCTION §§5.1–5.2; PROOF §1.1; SCHEMA §2.2.

Algorithm: Use actual two-session revoke/cancel/owner-disable races in both orders, force late scene failure, verify root/receipt/head rollback and retained origin, lost ACK exact receipt. Exercise max serialized row/group accounting including failed/losing keys, budget races, zero-unallocated settlement. Separate finite SQL-only plan stress 256/2000/4096/16384 slots and <=1,048,576 reference history rows; measure EXPLAIN, physical/WAL and deadlines with explicit owner disk/RAM budget; stop rather than widen limits if infeasible. Use exact caller rollback/selector replay and cross-owner global final slot/byte races, per-op caps and retained losing keys. Catalog C/FK/unique check; legal <=2048 reference slots vs defensive 16,384*64 metadata-only, batches 512, separate authorized DB, explicit 2GiB/8GiB/6GiB disk limits and 15min stress phase.

Test / source gate: Compile/source gate; native acceptance runs cases.

Negative discriminator: No live data, fake successful body references, or silent cap reduction; no partial adoption. No uncharged test allocation, fake origin success or silent cap reduction.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Build exact joint journey and acceptance receipt route | CORRECTED (independent re-review pending)

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/fixtures/native-journey.ts`, `packages/domain/library/test/native-runner.mjs`, `packages/domain/library/test/NATIVE.md`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF §§2–4; packages/domain/library/test/fixtures/native-target.ts; packages/domain/library/test/fixtures/native-history.ts; packages/domain/library/test/fixtures/native-adoption.ts; CONSTRUCTION §5. Required corrected contract: CONSTRUCTION §§5.1–5.2; PROOF §3.2.

Algorithm: Run representative journey W1/W2/Q1, two campaigns, private stage and adoption, next mission, exact historical read after actual retained deployment/process restart; orchestrate A2–A8 tests with bounded receipts, restart and swapped binding proof, explicit held/failed cases. Record source SHA, target IDs, commands, timings, SQL counts, origin counts, actual negative results and resource observations; cleanup separately fenced. Author exact local CLI in NATIVE.md with required explicit manifest path, no auto provisioning/credential discovery. Compose exact supervisor preflight/run/resume and compiled entry, owned restart JSON patch with UID/resourceVersion tests, old/new pod with retained storage and same port, stopped-holder exit receipt, actual bounded journal and distinct cleanup receipt. Record actual A2–A8 outcomes only later.

Test / source gate: Offline: pnpm --filter @offscreen/library run build:fixtures && pnpm --filter @offscreen/library test. Later owner-authorized: pnpm --filter @offscreen/library exec node test/native-runner.mjs --manifest <absolute-authorized-manifest> --phase preflight; same with --phase run or --phase resume under exact original manifest/receipt and permissions.

Negative discriminator: Native gates stay NOT RUN until actual evidence; no production composition or paid call. Native gates remain NOT RUN; no auto cleanup/provision or unknown-holder takeover.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
