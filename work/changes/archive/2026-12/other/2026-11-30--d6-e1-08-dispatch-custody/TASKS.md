# D6-E1-08 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status CORRECTED (focused re-review pending), no dispatch. Predecessors: D6-E1-07, D6-E1-02. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Reserve once-only process-local start permits | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: D6-E1-07, D6-E1-02; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/dispatch.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §3.1 exact Negative/Reservation/StartPermit; SCHEMA §3 step3; predecessor dispatch-types.ts and managed-relay.ts.

Algorithm: createDispatch owns WeakMap Negative and permit. reserveStart consumes only issued negative for exact observation/snapshot and exact notice, checks managed.current immediately before locked CAS, count/backoff/clock. Commit once, issue postreservation snapshot and once-only consume closure with conservative monotonic budget and spent mark. Unknown commit no capability.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Arbitrary current snapshot, copied/foreign/stale negative or crossed notice cannot reserve; no revived permit or send after budget.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Record positive evidence and permanent park | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/dispatch.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §3.1 recordObservation; RECOVERY §2 positive/zero-snapshot; predecessor dispatch.ts; CONTRACT §3 status evidence.

Algorithm: Implement recordObservation union and actual snapshot book checks. Discover absent only exact current negative capability; start response cannot mint one. Persist sticky positive before verify output, zero snapshot/current zero parks still-unbound even after fresh reserve, conflict parks; unavailable wait, stale never clears positive. Exact parkExpired and legal owner mark.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Stale zero-positive race, sticky unknown duplicate, no second send, no owner mark churn, no ACK before committed handoff.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Bind exact verified Run and verify initial native gate | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/dispatch.ts`; `packages/domain/story-execution/src/server/gate.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: SCHEMA §3 step4; CONSTRUCTION §§2.2,3.1 verification/handoff; predecessor dispatch.ts and initialize.ts; CONTRACT §3 binding.

Algorithm: Verify exact positive snapshot/candidate and prior durable reservation, active scope/current CAS/deadline; set permanent Run and owner running mark atomically. Implement gate using immutable and live guards, pending refusal only gate. Handoff/ACK checks exact committed bound or parked before separate current-lease conditional ACK.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: No gate/effects for matching unreserved native Run, exact prior reservation lost ACK reconciles once, stale lease ACK zero.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
