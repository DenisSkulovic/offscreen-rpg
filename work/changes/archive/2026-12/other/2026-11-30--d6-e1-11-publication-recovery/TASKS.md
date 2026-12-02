# D6-E1-11 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status CORRECTED (focused re-review pending), no dispatch. Predecessors: D6-E1-10, D6-E1-08, D6-E1-06. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Implement publication provenance and exact historical receipt | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: D6-E1-10, D6-E1-08, D6-E1-06; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/publication.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 authoritative publication ordering; CONSTRUCTION §§2.1,4 historical branch; SCHEMA §3 step6; predecessor delivery.ts.

Algorithm: Private publication routine verifies authentic actual native or trusted recovery/receipt-only origin, exact scope/Run/reservation/result chain, current disclosure before owner historical lookup. Historical exact tuple/version can bypass fresh eligibility only; absent receipt-only returns null, crossed/claimed missing conflicts. Use shared typed refusals.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Exact R wrong Run/Activity or revoked owner refuses historical success; no raw exception bytes.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement fresh publication reservation and atomic owner write | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/publication.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 normal/recovery mutation; CONSTRUCTION §4.1 publication permit; SCHEMA §3 step6; predecessor owner-publication.mjs.

Algorithm: Implement private shared publication and recovery closure, consume WeakMap exact result-bound permit only for fresh mutation, current token/window/frontier/phase and stage/pending guards. Owner INSERT/selector/receipt + D06 published/due null one tx. Read exact primary history after commit unknown; no restored permit. Expose trusted receipt-only null if absent.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Unknown/stale/consumed permit never mutates; actual owner rollback leaves chain/selector unchanged; historical same result exact version.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Implement bounded observation and publication-only scheduling | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/reconcile.ts`; `packages/domain/story-execution/src/server/index.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §4.2 DueAction table and exact ABI; RECOVERY §3; SCHEMA §3 step6; CONSTRUCTION §3 factory types.

Algorithm: nextDue lock order, exact validated result selection and durable action reservation. Independent observation and publication horizons, one due row and one action; applyBoundObservation sticky terminal, exact CAS; finishPublication same token, unknown retains due, third/exhausted closes held, published absorbing. Factory shares SnapshotBook and all closures, export exact types.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/story-execution... && pnpm --filter @offscreen/story-execution test; real SQL and native proof later.

Negative discriminator: Observation expiry cannot clear eligible pub lane, count3/expired no rearm; unknown commit never restores permit, no effects after terminal.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
