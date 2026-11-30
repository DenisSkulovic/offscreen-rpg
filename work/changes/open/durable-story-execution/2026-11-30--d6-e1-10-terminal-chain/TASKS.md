# D6-E1-10 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status PROPOSED, no dispatch. Predecessors: D6-E1-09. Serial T01 → T02. Parent selects exactly one eligible card. [CONTRACT](../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../CONSTRUCTION.md)

## T01 | Freeze exact terminal and observation delivery | PROPOSED

DEPTH=PATCH

Requires: D6-E1-09; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/delivery.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §2 Terminal/Observations/Delivery; CONTRACT §4 actual returned observation refs; SCHEMA §3 step5 terminal; CONSTRUCTION §3 DeliveryRef.

Algorithm: Verify actual freezeTerminal origin/prepare and returned ordered presentation refs against both saved rows and owner receipts. Completed requires 2/fence1/no pending; explicit non-success preserves only valid prefix. Derive fixed candidate in Node; one generated deliveryId and exact immutable row, phase sealing or classified held/rejected/uncertain. Replay exact tuple only.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Same prepare crossed observation history, missing actual presented ref, pending effect or fake success fails.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Persist body, seal, complete result monotonically | PROPOSED

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/delivery.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §2 Body/Seal/Result; SCHEMA §3 step5 last sentences; CONSTRUCTION §3 BodyRef/SealRef/ResultRef; CONTRACT §3 seal port.

Algorithm: Build body from exact saved completed terminal/observations; lock authority, phase and origin each step; owner seal same tx; save exact Result and mark result-ready only after full chain. Return refs, never new invocations after freeze. Unknown response exact replay, no fresh content.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Non-success cannot create body/seal/result; altered body/seal/digest, revoked or terminal origin refuses; exact replay no new IDs.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
