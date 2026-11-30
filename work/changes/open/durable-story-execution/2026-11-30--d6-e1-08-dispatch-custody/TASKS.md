# D6-E1-08 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status PROPOSED, no dispatch. Predecessors: D6-E1-07, D6-E1-02. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../CONSTRUCTION.md)

## T01 | Reserve once-only process-local start permits | PROPOSED

DEPTH=PATCH

Requires: D6-E1-07, D6-E1-02; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/dispatch.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: SCHEMA §3 step3 negative/reserve paragraph; RECOVERY §2 steps2–3; CONSTRUCTION §3 dispatch.reserveStart; packages/outbox/src/managed-relay.ts::current (02 predecessor).

Algorithm: Current exact lease read in separate managed tx; lock immutable scope and row, compare snapshot version/count, no sticky positive/park/bind, deadline/backoff, CAS increment 1..3 and latest token/time. Only resolved commit yields closure consumed before one send; unknown commit never restores permit. Return postreservation snapshot.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Competing claim, stale negative, wrong version, expired lease or ambiguous commit cannot create usable permit.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Record positive evidence and permanent park | PROPOSED

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/dispatch.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: SCHEMA §3 step3 positive/park paragraph; RECOVERY §2 step2; CONSTRUCTION §3 recordObservation.

Algorithm: Persist sticky fact before further RPC; zero snapshot/current zero while unbound parks unreserved-native atomically including owner held and due cleared; mismatch/different candidate/closed parks; unreadable positive observe-only; expired bind horizon parks even unavailable. Preserve existing bound/published facts and hold on contradiction.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Late positive racing fresh reservation still unbound parks; stale negative cannot rearm; unknown park commit no ACK.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Bind exact verified Run and verify initial native gate | PROPOSED

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/dispatch.ts`; `packages/domain/story-execution/src/server/gate.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: SCHEMA §1 bound constraint; SCHEMA §3 step4; RECOVERY §2 steps4–5; CONTRACT §4 gate; CONSTRUCTION §3 dispatch/gate ABI.

Algorithm: Require current exact admitted authority, reserved snapshot+count/ID/time, matching positive running candidate, prior immutable descriptor and bind deadline; CAS null→Run + running owner mark same tx. Duplicate exact binding read-only, different cannot replace. First gate verify-only with pending retry, permanent parked/expired/wrong refuses. Handoff read exact committed row before ACK.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Zero-reservation matching real native Run cannot authorize, lost committed binding ACK recovers exact Run, stale ACK zero.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
