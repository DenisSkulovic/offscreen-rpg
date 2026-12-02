# D6-E1-09 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status CORRECTED (focused re-review pending), no dispatch. Predecessors: D6-E1-07, D6-E1-06, D6-E1-08. Serial T01 → T02. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Prepare once and reserve exact invocation | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: D6-E1-07, D6-E1-06, D6-E1-08; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/invocations.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §§2,3 PriorRead; CONSTRUCTION §2.2 replay table and §3 activity refs; SCHEMA §3 step5; predecessor owner-effects.mjs.

Algorithm: Prepare exact capture once; reserve invocation under exact origin/current live authority and fresh executing only if missing. For stage lock ordinal1 before ordinal2, exact returned readRef/state presented and canonical stored presentation/request/effect, owner readEffect value; construct detached PriorRead and pass owner reserve. Same coordinate compares immutable existing reservation.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Correct owner settled read without presentation refuses stage; crossed actual presented ref refuses even with same prepare.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Settle and present exact logical effect | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/invocations.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 PriorRead, §4 values; CONSTRUCTION §2.2 replay table; predecessor invocations.ts and owner-effects.mjs; SCHEMA §3 step5.

Algorithm: Settlement/presentation separate actual managed tx revalidate immutable origin and live authority; priorRead independently revalidated and passed to stage settle. Exact existing receipt returned, fresh mutation only executing. Present exact owner value/effect/alias and commit before returning ref; partial replay cannot create missing mutation in later phase.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Lost settlement/presentation ACK exact same effect/ref, no stage duplicate; revoked/crossed/settled-unpresented refuses.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
