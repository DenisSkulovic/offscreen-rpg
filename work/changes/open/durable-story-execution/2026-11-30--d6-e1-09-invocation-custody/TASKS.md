# D6-E1-09 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status PROPOSED, no dispatch. Predecessors: D6-E1-07, D6-E1-06, D6-E1-08. Serial T01 → T02. Parent selects exactly one eligible card. [CONTRACT](../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../CONSTRUCTION.md)

## T01 | Prepare once and reserve exact invocation | PROPOSED

DEPTH=PATCH

Requires: D6-E1-07, D6-E1-06, D6-E1-08; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/invocations.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §2 Preparation/Invocation request; CONTRACT §3 reserveEffect; SCHEMA §3 step5 first four sentences; CONSTRUCTION §3 activities ABI.

Algorithm: Native gate exact origin and current authority; persist canonical preparation once. Reserve read/stage by actual fixed Activity coordinate and ordinal, stage requires exact returned prior read ref; owner reservation and D06 invocation insert same tx. Exact replay compares all immutable fields.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Wrong actual activity, crossed preparation or ordinal, old view/grant, mismatched original request cannot reserve.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Settle and present exact logical effect | PROPOSED

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/invocations.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §4 fixture value/presentation; SCHEMA §3 step5 settlement/presentation; CONSTRUCTION §3 read/stage ABI; apps/agent-worker/test/story-execution-fixture/owner-effects.mjs.

Algorithm: Separate managed settle then present transactions. Re-lock current authority/execution/invocation; reconcile exact saved owner reservation/value, write exact receipt and present fixed alias once. Native attempt diagnostic, not key. Return only PresentedRef after commit. Unknown response resumes exact coordinate, no new effect.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Overlapping retries same value, changed receipt/crossed read and revoked owner fail; no effect after terminal fence.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
