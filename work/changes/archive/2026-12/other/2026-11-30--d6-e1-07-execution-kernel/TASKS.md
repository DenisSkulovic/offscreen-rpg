# D6-E1-07 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status CORRECTED (focused re-review pending), no dispatch. Predecessors: D6-E1-01, D6-E1-02, D6-E1-03. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Define authority ABI, exact policy and refusal types | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: D6-E1-01, D6-E1-02, D6-E1-03; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/authority.ts`; `packages/domain/story-execution/src/server/dispatch-types.ts`; `packages/domain/story-execution/src/server/policy.ts`; `packages/domain/story-execution/src/server/errors.ts`; `packages/domain/story-execution/src/server/index.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 exact port/status/prior-read; SCHEMA §2; CONSTRUCTION §§2.1,3.1 shared types; packages/db/src/transaction/errors.ts::classifyDatabaseError; packages/db/src/transaction/execute.ts::executeManagedTransaction.

Algorithm: Implement authority.ts (port and actual shared types/refs), policy.ts, errors.ts and dispatch-types.ts. Exact finite refusal class and classifyFailure with direct actual DB application cause recognition, safe mapping by activity, no generic string/chain. Issue snapshot book with private detached originals, compare exact copies and spent-send mark. Export shared classes/types/codec only until final factory.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Wrapped trusted refusal recognized; forged same-name/code or commit-unknown cause not trusted; snapshot copy/mutation cannot issue capability.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement locked execution/capture and native context predicates | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/lock.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: SCHEMA §2 lock order; CONSTRUCTION §2.2 lock/fresh replay table; CONTRACT §3 immutable provenance; predecessor authority.ts and dispatch-types.ts.

Algorithm: Implement private createLocks with exact owner→campaign→operation→execution, DB clock/CAS and actual immutable native origin/reservation/route validation. Separate requireLive, requireFresh and narrow exact non-success freeze replay check. Pending gate only matching unbound active dispatching before deadline. Do not mix historical publish with ordinary replay.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Lost phase-changing response replay allowed only exact own saved bytes/live authority; wrong context/terminal/expired or missing receipt cannot create fresh effect.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Initialize immutable descriptor and durable inactive disposition | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/initialize.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: SCHEMA §3 step2; CONSTRUCTION §3.1 DispatchSnapshot and initialization/handoff; CONTRACT §3 status matrix; predecessor lock.ts.

Algorithm: createInitialization produces issued detached snapshot only after confirmed tx; initialize exact route derived from mission, known inactive parked atomically with legal owner mark, no disclosure/new effect. snapshot and handoff read exact immutable scope, current committed bound/parked state and prior reservation. Unknown/corrupt poison no ACK.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Current row snapshot alone not negative proof; no handoff when unbound or uncertain commit, exact inactive park retains owner evidence.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
