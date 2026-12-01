# LIB-E1-12 | task queue

Base `5c2c0ec161551d29fe3f1b8d258f11defe8c2fd4`. Original T01 source commission may resume; added T01R requires explicit owner commission. Serial T01 → T01R → T02 → T03 → T04. Predecessors: 10, 11 and joined R01–R06 including corrective successors. [Construction contract](../CONSTRUCTION.md) · [Canonical contract](../../../../../packages/domain/library/CONTRACT.md) · [Schema](../../../../../packages/domain/library/SCHEMA.md).

## T01 | Build disposable target/identity and native runner guards | READY (dependency-gated)

DEPTH=PATCH

Requires: Change predecessors and refreshed exact baseline.

May write: `packages/domain/library/test/fixtures/native-target.ts`, `packages/domain/library/test/native-runner.mjs`, `packages/domain/library/test/native-target.test.mjs`, `packages/domain/library/test/fixtures/fault-controller.ts`, `packages/domain/library/test/fixtures/composition.ts`, `packages/domain/library/test/joint-contract.test.mjs`, `packages/domain/library/test/native-barrier.test.mjs`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF §§1–3; CONSTRUCTION §§3,5; packages/db/test/database.integration.ts; packages/foundation/document-versioning/CONTRACT.md §4.3. Required corrected contract: CONSTRUCTION §5.1; PROOF §1.1.

Algorithm: Require explicit owned target receipt and exact nonce/DB name/host/cluster/namespace/PVC/PV/bucket map, no implicit URL or credentials, no production connection. Verify retained target identity on restart; apply existing migration runner only to owned disposable DB and fixture DDL only there. Process deadline 45 min per native run, per barrier 15 s, SQL policy 5/2/1s, storage handler 2/5/5s; stop/retain on failure or uncertain holder, no Promise.race success. Separate cleanup action with exact target and authorization. Implement exact strict manifest/authorization/credential and target guard, owned Docker/PG identity/read-only preflight, explicit public applyMigrations, explicit kubectl verified scope/forward and process supervisor phases/exit receipts. No fallback target/provision/cleanup.

First consume the planner-supplied barrier correction already applied with this packet. Preserve its tests: a selected before/after-commit edge is one-shot, the other ordinary edge is not a fault, untagged transactions cannot consume it, release never fabricates arrival, wrong/duplicate order fails. Require `assertTriggered()` in each fault case plus the real expected transaction/row/origin postcondition.

Test / source gate: Repo root: pnpm --filter @offscreen/library run build:fixtures && pnpm --filter @offscreen/library test (offline guards; no real target connection). Import/parse/help/invalid arguments must not connect or start subprocesses. No successful stub stands in for native preflight.

Negative discriminator: Missing/mismatched identity, foreign scope, absent ownership or forbidden target refuse before connection/provision/delete. Missing or mismatched nonce/UID/digest/permission/host refuses before affected operation.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T01R | Restore reference successor and exact retained replay | OWNER COMMISSION REQUIRED

DEPTH=PATCH. Requires T01 receipt and explicit expanded-scope commission. This is settled-contract repair, not another design. At baseline the current source rejects all null-base successor entries, counts the old head rather than the complete new membership, refuses verified/admitted reserve replay, and checks the latest head even for its own admitted successor. The latter makes admitted-successor retry fail immediately after its own commit. SCHEMA §§5.2,6 are authoritative; no narrower semantics.

May write only `packages/domain/library/src/server/reference-releases.ts`, `packages/domain/library/src/server/publication.ts` (opening root canonical-byte guard only), `packages/domain/library/test/reference-successor-replay.test.mjs`, and existing `row-capacity-opening.test.mjs` / `row-capacity-admission.test.mjs` for directly affected bounds. No migrations, authority ABI changes, legacy work or other repair. Anchors: reference-releases.ts `assertEntryShape`, `assertSuccessorCollectionAndPredecessor`, `precheckReferenceRetainedRows`, `checkIntentReplay`, `lockAndRecheckPreparation`, `buildVerifiedCommitments`, `admitReferenceInCallerTx`, `tryReturnVerifiedWithoutOrigin`; persistence/schema.ts `libraryRoot`, `libraryMemberSlot`, `libraryMemberVersion`; SCHEMA §§2.2,5,6. The current reference origin adapter already branches on `entry.base === null` and calls D01 create vs revise correctly.

Algorithm (one retained original, no new identities):

- Genesis requires all null bases. Successor permits a mixture of new null-base entries and revisions. Under the existing collection/authority lock, select the exact original predecessor and its member count. For a fresh/unadmitted successor require that predecessor is still the current maximum admitted root; for an admitted replay select the immutable historical predecessor by exact library/id/digest, not latest. Preserve original namespace and current author checks. Verify each revision's exact slot/library/scope/path/document binding and greatest version ordinal <= predecessor ordinal, exact base version ID, revision SHA/generation, and fixed role/authority/visibility. New entries must not collide with a retained slot/path/document or reserved version ID; use parameterized typed predicates. Reject foreign/stale bases and wrong reference-purpose roles before permit/origin. Preserve existing entry bounds, immutable metadata policy and locks. Do not apply fresh collision tests to the already admitted rows during replay.
- Compute one exact count: genesis entries.length, otherwise parent.memberCount + number of null-base entries. Use it consistently in pre-origin prospective root tuple and row, verified commitment, admission, and retained replay. Remove MAX_INT memberCount placeholder; check reference <=64 releases (ordinal 0..63), <=16384 slots, root canonical <=500 KiB and full root row <=512 KiB before origin. Preserve exact original preparation and group charge. The existing opening precheck must likewise enforce the 500 KiB canonical root bound independently of its 512 KiB complete-row bound (no change to passage guard).
- In `admitReferenceInCallerTx`, insert a new slot iff entry.base is null (including a successor), otherwise verify retained selected slot and append its version. Root, versions, release and preparation state remain in the one existing caller transaction. Recheck the same bounds and original identities. Do not alter D01 effect generation or attempt handling.
- `checkIntentReplay` accepts exact retained reserved/verified/admitted rows; reject quarantine and changed binding/current author. Return actual internal status; do not charge again. `tryReturnVerifiedWithoutOrigin` recognizes verified and admitted, reuses the same `buildVerifiedCommitments` (remove duplicated latest-head reconstruction). For admitted state recompute from original predecessor and retained confirmed refs, validate the original admitted root (library, ID, ordinal, digest, member count, parent and delta) and associated release (ID/library/root/ordinal/label, current valid state/epoch) before returning historical original receipt. Keep current authorization and original request/namespace equality; no fresh effects, no current-head fallback, no write or charge on exact admitted retry. Changed permission/namespace/body/receipt or forged association refuses. The admitted branch of `admitReferenceInCallerTx` uses the same historical verification and returns the original root. A verified but not admitted preparation still requires current predecessor equality. No new public status or receipt fields.

Focused offline proof: real typed/recording query path tests for mixed successor (one revised and one new slot), new count and exact root digest, stale or wrong base/slot/path/role and collision before origin, 64-release/slot/root-size boundaries, verified prepare replay and admitted successor replay after own commit and another successor, zero new charge/permit/insert on retry, changed identity refusal. Include exact canonical vs full-row bound discriminator. Run package build then only affected tests, with final joint offline gate in T04. Recording proof is not native. Native A3 exercises actual mixed successor, old pinned view, verified/admitted ACK replay with later head and no origin. Stop on material contradictory ownership or unsafe lock order; do not invent a new authority or rewrite other paths.

Receipt: exact SHA, focused results, source disposition and still-unrun SQL/storage cases. Parent retains review and join custody.

## T02 | Build maintained historical, opening and mutation native cases | READY (dependency-gated)

DEPTH=PATCH

Requires: T01 and T01R source receipts and exact preceding postconditions.

May write: `packages/domain/library/test/fixtures/native-history.ts`, `packages/domain/library/test/fixtures/native-mutations.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF LIB-A2/A3/A4; packages/domain/library/test/fixtures/admission.ts; packages/domain/library/test/fixtures/mission.ts; packages/domain/library/test/fixtures/composition.ts; CONSTRUCTION §5. Required corrected contract: CONSTRUCTION §§3.1,5.2; PROOF §3.2.

Algorithm: Actual separate SQL sessions with explicit barriers: historical as-of/filter/cursor, scope denial and zero origin, partial opening/reference restart and swapped valid mapping with existing identical revision, authorization substitution, exact stage replay, after-I/O private discard/revise/seal/terminal and both compare operands, unknown ACK/returned/stopped holder/attempt caps; count actual origin and assert no effect inside tx. Use fixed synthetic data and separate bounded budgets for scenarios. Implement exact scenario-local tx ordinal barriers, current read both operands after actual D01 settled, caller ACK suppression after real commit distinct from driver failure, permit lost ACK zero origin, returned/stopped holder only. Actual selected scoped service counters and no I/O under tx.

Use the actual public `service.mission({scope,view})` and publication/reference facades, fixture `admitFixtureOpening`, `admitFixtureReference`, `issueFixtureInvocation`, `recordFixtureConsultation`. The barrier ordinal is zero-based across ALL wrapped managed transactions in one `runFixtureInvocation`, not the policy-local count in CONSTRUCTION §5.2. At the baseline normal first create-scratch has ordinal 0 mutation reserve, 1 read pending, 2 read namespace, 3 mutation permit, 4 mutation settle; revise-member has an additional parent-read after permit. Normal public first opening/reference: 0 reserve, 1 verified-replay check, 2 initial count, 3 current item count, 4 permit, 5 read namespace, 6 item settlement. Read/readArtifact/compare: ordinal 0 capture, 1 final read; require actual body-terminal observations at the second before-edge. Reconcile only the affected ordinal after T01R; require exact policy + ordinal + edge and observed phase/identity, never a permissive fallback. Nonempty passage evidence adds SQL reads; use exact case route rather than reusing scratch ordinals. Native A3 must include T01R mixed successor and admitted replay with newer head. Native A4 must include valid scratch/candidate/member revisions using retained metadata, not only creation.

Test / source gate: Compile/source gate; native acceptance runs cases.

Negative discriminator: Each documented H01–H03 discriminator must observe actual row and origin counts, not mocked OK. Wrong event or timeout holds proof; no sleep synchronization or early settlement.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Build maintained atomic adoption/capacity/stress native cases | READY (dependency-gated)

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/fixtures/native-adoption.ts`, `packages/domain/library/test/fixtures/native-capacity.ts`, `packages/domain/library/test/fixtures/native-plans.ts`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF LIB-A5/A6/A7; SCHEMA §§3,5,6; packages/domain/library/test/fixtures/publication.ts; CONSTRUCTION §5. Required corrected contract: CONSTRUCTION §§5.1–5.2; PROOF §1.1; SCHEMA §2.2.

Algorithm: Use actual two-session revoke/cancel/owner-disable races in both orders, force late scene failure, verify root/receipt/head rollback and retained origin, lost ACK exact receipt. Exercise max serialized row/group accounting including failed/losing keys, budget races, zero-unallocated settlement. Separate finite SQL-only plan stress 256/2000/4096/16384 slots and <=1,048,576 reference history rows; measure EXPLAIN, physical/WAL and deadlines with explicit owner disk/RAM budget; stop rather than widen limits if infeasible. Use exact caller rollback/selector replay and cross-owner global final slot/byte races, per-op caps and retained losing keys. Catalog C/FK/unique check; legal <=2048 reference slots vs defensive 16,384*64 metadata-only, batches 512, separate authorized DB, explicit 2GiB/8GiB/6GiB disk limits and 15min stress phase. Use the actual R06 `ROW_COLUMNS` and `measureRowBytes` / fixture `FIXTURE_COLUMNS` and `measureFixtureRowBytes` on complete persisted rows read from SQL, plus independent explicit byte/count/canonical readback assertions. Include both attempt slots, escaped IDs, NUL-containing canonical text, full admission rows, over-cap no origin and no post-effect extra charge. Never substitute column source scans or fake rows for A6/A7.

Test / source gate: Compile/source gate; native acceptance runs cases.

Negative discriminator: No live data, fake successful body references, or silent cap reduction; no partial adoption. No uncharged test allocation, fake origin success or silent cap reduction.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T04 | Build exact joint journey and acceptance receipt route | READY (dependency-gated)

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition.

May write: `packages/domain/library/test/fixtures/native-journey.ts`, `packages/domain/library/test/native-runner.mjs`, `packages/domain/library/test/NATIVE.md`.

Must not write: unassigned paths, other Changes, production activation or unrelated work. Read: PROOF §§2–4; packages/domain/library/test/fixtures/native-target.ts; packages/domain/library/test/fixtures/native-history.ts; packages/domain/library/test/fixtures/native-adoption.ts; CONSTRUCTION §5. Required corrected contract: CONSTRUCTION §§5.1–5.2; PROOF §3.2.

Algorithm: Run representative journey W1/W2/Q1, two campaigns, private stage and adoption, next mission, exact historical read after actual retained deployment/process restart; orchestrate A2–A8 tests with bounded receipts, restart and swapped binding proof, explicit held/failed cases. Record source SHA, target IDs, commands, timings, SQL counts, origin counts, actual negative results and resource observations; cleanup separately fenced. Author exact local CLI in NATIVE.md with required explicit manifest path, no auto provisioning/credential discovery. Compose exact supervisor preflight/run/resume and compiled entry, owned restart JSON patch with UID/resourceVersion tests, old/new pod with retained storage and same port, stopped-holder exit receipt, actual bounded journal and distinct cleanup receipt. Record actual A2–A8 outcomes only later. Each native invocation selects one named case/group in an explicit owned manifest and journal; separate owned manifests for independent budgets and SQL-only stress, no reset/reuse after allocation. A missing, held or skipped discriminator is not PASS. Use `admitFixtureContinuation` and `publishFixtureCaller`, not a second authority; verify joint A1 offline on the final SHA.

Test / source gate: Offline: pnpm --filter @offscreen/library run build:fixtures && pnpm --filter @offscreen/library test. Later owner-authorized: pnpm --filter @offscreen/library exec node test/native-runner.mjs --manifest <absolute-authorized-manifest> --phase preflight; same with --phase run or --phase resume under exact original manifest/receipt and permissions.

Negative discriminator: Native gates stay NOT RUN until actual evidence; no production composition or paid call. Native gates remain NOT RUN; no auto cleanup/provision or unknown-holder takeover.

Stop: material contract contradiction, unexpected pin/source/ownership, unsafe intermediate exposure, failed assigned check or unavailable required permission; preserve existing work and return exact evidence. No executor design choice.

Receipt: exact source SHA, changed paths, postcondition, actual assigned command/exit or NOT RUN, negative result where assigned, unresolved mismatch. Parent owns lifecycle and join.
