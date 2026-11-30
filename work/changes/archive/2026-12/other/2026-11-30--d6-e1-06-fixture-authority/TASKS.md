# D6-E1-06 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status CORRECTED (focused re-review pending), no dispatch. Predecessors: D6-E1-05, D6-E1-07. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Implement authority locks and monotonic status | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: D6-E1-05, D6-E1-07; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/authority.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 StatusEvidence/Binding matrix; CONSTRUCTION §2.1 authority and §2.2 lock; predecessor schema.mjs; packages/domain/story-execution/src/server/errors.ts::CustodyRefusal.

Algorithm: Lock actual owner/campaign/op and validate immutable capture; active exact predicate and separate current disclosure; implement canonical mark tuple from locked scope/capture, persisted pair and exact replay before version CAS. Enforce legal matrix, same-phase crossed tag/run/reason conflicts, no absorbing regression. Import exact shared 07 CustodyRefusal class; no duplicate.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Same evidence unchanged version, wrong native Run/same-phase reason conflicts, no phase reactivation or revoked disclosure.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement exact fixture reserve/settle/read/seal | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/owner-effects.mjs`; `apps/agent-worker/test/story-execution-fixture/authority.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 PriorRead and port; CONTRACT §4 fixed values; SCHEMA §1 fixture_effect/stage; CONSTRUCTION §8.

Algorithm: Implement reserveEffect/settleEffect with explicit priorRead:null for ordinal1 and exact PriorRead for ordinal2. Independently reconstruct original read request from locked capture/preparation, compare exact owner receipt/value and presentation tuple with settled unique ordinal1 owner row under ascending owner-effect locks. Never acquire D06 invocation locks. Reserve owner receipt once, settle stage fence once, read exact bytes and seal under fence1. Compose mandatory port.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Crossed prior read request/owner receipt/value or malformed priorRead refuses; stage never interprets settled owner read alone as D06 presentation.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Implement authoritative publication and historical receipt | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/owner-publication.mjs`; `apps/agent-worker/test/story-execution-fixture/authority.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 publication ordering; SCHEMA §3 step6 and fixture scene; CONSTRUCTION §5.2 first paragraph; predecessor owner-effects.mjs.

Algorithm: Implement createOwnerPublication({afterSceneInsert}) and wire mandatory callable through createFixtureAuthority. Verify complete exact chain and current base/view/epoch/offer/stage; await real scene INSERT then invoke synchronous hook with exact op/scene/resultSha before selector/owner/D06 changes. Hook must return undefined or throw, no wait/IO under locks. Store original receipt/version and retain accepted status evidence. readPublished returns exact original bytes, only trusted caller after disclosure.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Actual hook throw rolls back scene/selector/owner/D06 tx; no later test rewrites owner implementation.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
