# D6-E1-06 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status PROPOSED, no dispatch. Predecessors: D6-E1-05. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../CONSTRUCTION.md)

## T01 | Implement authority locks and monotonic status | PROPOSED

DEPTH=PATCH

Requires: D6-E1-05; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/authority.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 FixtureAuthorityPort + StatusEvidence; SCHEMA §2 lock order; CONSTRUCTION §2 active and fixture authority paragraphs; apps/agent-worker/test/story-execution-fixture/schema.mjs.

Algorithm: Lock owner/campaign/operation in fixed order; verify exact capture/binding and distinguish missing from retained inactive. Return current active predicate; mark expected version CAS and exact replay; parked maps held; preserve absorbing publication/rejection. Implement checkPublicationDisclosure using current owner and captured epoch, not frontier.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Revoked or wrong owner cannot authorize work or disclosure; retained inactive remains diagnosable, unknown/corrupt not ACKable.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement exact fixture reserve/settle/read/seal | PROPOSED

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/owner-effects.mjs`; `apps/agent-worker/test/story-execution-fixture/authority.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 port and §4 fixed fixture values; SCHEMA §1 fixture effect/stage; SCHEMA §3 step5; apps/agent-worker/test/story-execution-fixture/schema.mjs.

Algorithm: Reserve exact owner receipt once under locked authority; settle fixed read or stage, require exact prior presented read binding, increment fence once, compare original request and receipt. Read exact bytes; seal requires stage fence1 and exact body, immutable replay. Compose methods into mandatory authority port.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Overlapping exact invocation settles once, crossed request/value/owner and pending effect seal fail; grant change refuses.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Implement authoritative publication and historical receipt | PROPOSED

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/owner-publication.mjs`; `apps/agent-worker/test/story-execution-fixture/authority.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 publication ordering; SCHEMA §3 step6; SCHEMA §1 fixture scene/operation; CONSTRUCTION §2 fixture paragraph and §8.

Algorithm: Owner verifies complete body/seal/result chain and current base/view/epoch/offer/stage, inserts one scene, stores choice key/label and original result/receipt, advances head clears active and updates status/version in same tx. Read exact owner receipt only via caller after provenance/disclosure; never reconstruct from current head.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Rollback after scene insert restores head/receipt; wrong result/base/choice/grant refuses; old receipt remains original after later head.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
