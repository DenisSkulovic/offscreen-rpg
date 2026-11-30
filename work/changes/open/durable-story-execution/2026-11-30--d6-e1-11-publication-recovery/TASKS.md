# D6-E1-11 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status PROPOSED, no dispatch. Predecessors: D6-E1-10, D6-E1-08, D6-E1-06. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../CONSTRUCTION.md)

## T01 | Implement publication provenance and exact historical receipt | PROPOSED

DEPTH=PATCH

Requires: D6-E1-10, D6-E1-08, D6-E1-06; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/publication.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §3 authoritative publication ordering; SCHEMA §3 step6 first half; CONSTRUCTION §4 first half; CONSTRUCTION §3 NativeOrigin/ResultRef.

Algorithm: Private common routine accepts only internally selected authenticated origin. Verify actual bound remote publish Activity even historical; lock exact chain, prior reservation and current disclosure before owner receipt. Historical returns unchanged original tuple/version, no frontier or fresh permit check; receipt-only absent never mutates; crossed/claimed missing conflicts.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Exact R from wrong actual Run, revoked epoch/owner or wrong Activity refuses historical success; receipt-only absent never mutates.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement fresh publication reservation and atomic owner write | PROPOSED

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/publication.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: SCHEMA §3 step6 mode-specific mutation; CONTRACT §3 publish/recovery; CONSTRUCTION §4 recovery permit paragraph; apps/agent-worker/test/story-execution-fixture/owner-publication.mjs.

Algorithm: Unpublished exact eligible chain requires active authority, no pending effect, stage/frontier and mode-specific normal or recovery checks. Reserve exact result+current pub token only under bounded window; fresh confirmed commit returns closure; consume once before new mutation. Owner publication and D06 phase same tx; unknown re-read original receipt through authentic path. Re-read same locked owner operation for exact committed version after mutation.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Unknown/stale/consumed token cannot mutate; wrong origin never success; rollback leaves no partial scene; current historical reader can replay after frontier advance.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Implement bounded observation and publication-only scheduling | PROPOSED

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `packages/domain/story-execution/src/server/reconcile.ts`; `packages/domain/story-execution/src/server/index.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: RECOVERY §3 final paragraph; SCHEMA §3 step6 reconciler tail; CONSTRUCTION §4 due observation paragraph; CONSTRUCTION §3 factory ABI.

Algorithm: Due select limit1 without execution lock; lock authority then execution and CAS exact due/version, reserve count before external observation, next cadence/horizon; stale running never clears terminal, incomplete result hold, complete exact eligible result schedules once-only 60s publication window/3 attempts. Factory assembles private dispatch/activities/recovery closures with mandatory port and actual origin capture; no raw write escape.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/story-execution... && pnpm --filter @offscreen/story-execution test; real SQL and native proof later.

Negative discriminator: No rearm, new Run, new tool/body/seal after terminal/horizon; published absorbing; missing authority no ACK.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
