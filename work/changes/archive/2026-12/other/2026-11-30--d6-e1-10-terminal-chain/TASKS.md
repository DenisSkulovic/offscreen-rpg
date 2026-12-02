# D6-E1-10 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status CORRECTED (focused re-review pending), no dispatch. Predecessors: D6-E1-09. Serial T01 → T02. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Freeze exact terminal and observation delivery | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: D6-E1-09; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/delivery.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §2 Terminal/Delivery/Observations; CONSTRUCTION §§2.1 classification,2.2 replay table; SCHEMA §3 step5; predecessor invocations.ts.

Algorithm: Freeze terminal from exact prepared ref and actual returned ordered presentation prefix; validate owner effects/no pending for success. For matching saved delivery require live exact replay (narrow own non-success exception), no new delivery. Fresh executing only; completed→sealing, explicit classified non-success owner disposition and no body. No terminal from generic uncertainty.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Postcommit lost freeze response after phase transition replays original delivery; crossed prefix/status or expired authority refuses.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Persist body, seal, complete result monotonically | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/delivery.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §2 Body/Seal/Result; CONSTRUCTION §2.2 replay table; SCHEMA §3 step5; predecessor delivery.ts.

Algorithm: Rebuild expected body only from exact saved terminal/observations; lock exact chain and current live authority. Existing exact pair returns same ref before fresh phase gate, only missing stage while sealing writes. Owner seal once; result-ready after complete envelope; unknown result COMMIT retry reads exact stored result. No new mutation after phase advanced.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Lost saveResult response after result-ready replays same ref; crossed/expired/revoked/terminal cannot mutate or disclose ordinary receipt.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
