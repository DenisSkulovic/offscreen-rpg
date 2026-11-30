# D6-E1-13 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status CORRECTED (focused re-review pending), no dispatch. Predecessors: D6-E1-11, D6-E1-12, D6-E1-05. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Implement pure fixed Workflow and bounded Activity calls | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: D6-E1-11, D6-E1-12, D6-E1-05; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/src/workloads/narrative/workflow.ts`; `apps/agent-worker/src/workloads/narrative/activity-contract.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §§2.1 failure mapping,3 activities ABI; CONTRACT §4; pinned SDK common failure.ts ActivityFailure/ApplicationFailure; predecessor server type exports.

Algorithm: Workflow-safe exact Activity types via erased imports; fixed sequence and IDs, actual returned refs only, gate/other bounded retry. Only exact current ActivityFailure with known nonretryable classified read/stage refusal may freeze prefix, then safe status; propagate cancellation/unknown/refusal elsewhere, no invented result. No Node imports.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Unknown/timeout/authority failure cannot produce classified terminal or new body/seal; exact phase-changing retry uses actual Activity ref.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement actual Activity wrappers and fixed profile | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/src/workloads/narrative/activities.ts`; `apps/agent-worker/src/workloads/narrative/profile.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §§2.1 classification,3 NativeOrigin/activity ABI; CONTRACT §3 provenance; pinned SDK activity Context.current().info and common failure.ts.

Algorithm: Register exact remote Activity map from mandatory custody, capture actual native context each command, no caller origin. Translate actual local/wrapped trusted refusals with safe ApplicationFailure and bounded retry classification. Export actual publish adapter through map so test proof-only composition picks only that member, no general profile switch.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Wrong context even historical fails, wrapped application cause recognized; forged failure name/code cannot become classified success.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Build isolated fixture bundle and verify closure | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/src/workloads/narrative/build-bundle.ts`; `apps/agent-worker/package.json`; `apps/agent-worker/test/story-execution-bundle.test.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §7.2 artifact format/verifiers; apps/agent-worker/src/build-bundle.ts::locatePackage,collectResources; SDK v1.24.0 workflow/bundler.ts::genEntrypoint; app package.json.

Algorithm: Build fixed normal artifact + fixed proof-only builder/verifier interface (proof entry absent until 16; do not evaluate on normal path), capture exact physical/SDK virtual resources and pinned closure. Fixed receipt/hash/clean gates, separate verified bundle identity; normal-only explicit build script. Offline tests wrong/tampered profile, resource, source/pins; no live invocation.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/agent-worker... --force && pnpm --filter @offscreen/agent-worker build:story-execution-fixture && pnpm --filter @offscreen/agent-worker exec node --test test/story-execution-bundle.test.mjs

Negative discriminator: No dirty artifact admission, arbitrary proof entry or test/server/provider reachability in normal/default bundle.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
