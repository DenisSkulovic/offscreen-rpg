# D6-E1-07 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status PROPOSED, no dispatch. Predecessors: D6-E1-01, D6-E1-02, D6-E1-03. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../CONSTRUCTION.md)

## T01 | Define authority ABI, exact policy and refusal types | PROPOSED

DEPTH=PATCH

Requires: D6-E1-01, D6-E1-02, D6-E1-03; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/authority.ts`; `packages/domain/story-execution/src/server/policy.ts`; `packages/domain/story-execution/src/server/errors.ts`; `packages/domain/story-execution/src/server/index.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 exact types; SCHEMA §2; packages/db/src/transaction/policy.ts::TransactionPolicy; packages/db/src/index.ts::DatabaseTransactionError; CONSTRUCTION §2 first paragraph.

Algorithm: Implement exact port/types, managed policy constants, finite refusal classification and safe errors. No generic retry, no authority defaults. Server export types and codec only until final factory.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Missing port refused by final factory; commit-unknown not classified as no-effect; no raw exception content.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement locked execution/capture and native context predicates | PROPOSED

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/lock.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: SCHEMA §2; SCHEMA §3 steps2,4; CONTRACT §3–4 actual origin/identity; CONSTRUCTION §§2–3 lock/NativeOrigin paragraphs.

Algorithm: Private locked authority then execution lookup, validate exact bytes/capture/scope/route, DB clock and expected version CAS; detached row evidence; enforce exact prior reservation, Run, actual native context, fixed activity coordinate, current authority and deadline for native effects. Separate immutable provenance check for historical publication.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Wrong actual origin or syntactically valid wrong native ID, no reservation, expired/terminal or revoked fail before effects.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Initialize immutable descriptor and durable inactive disposition | PROPOSED

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/initialize.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: SCHEMA §3 step2; RECOVERY §2 step1; CONTRACT §2 route/start; CONSTRUCTION §3 dispatch.initialize.

Algorithm: Lock exact authority; create row once from actual admitted capture/route, DB-clock horizons and dispatching; compare exact existing descriptor, no reinit or new IDs. Inactive known scope creates or transitions permanent park and owner held same tx; missing/corrupt poisons/no ACK. Expose trusted snapshot/handoff readers with bounded exact checks.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Unknown/corrupt no ACK; inactive exact park no start; changed descriptor refuses; initialized row cannot grant effects.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
