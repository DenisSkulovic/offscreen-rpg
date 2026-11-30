# D6-E1-13 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status PROPOSED, no dispatch. Predecessors: D6-E1-11, D6-E1-12, D6-E1-05. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../CONSTRUCTION.md)

## T01 | Implement pure fixed Workflow and bounded Activity calls | PROPOSED

DEPTH=PATCH

Requires: D6-E1-11, D6-E1-12, D6-E1-05; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/src/workloads/narrative/workflow.ts`; `apps/agent-worker/src/workloads/narrative/activity-contract.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONTRACT §4 Workflow sequence; RECOVERY §2 gate retry; CONSTRUCTION §3 activities ABI; apps/agent-worker/src/workloads/storyteller/workflow.ts (structural precedent).

Algorithm: Schedule named remote gate/prepare/read/stage/freezeTerminal/buildBody/seal/saveResult/publish with fixed IDs and exact refs; one start tuple, no Node imports, no dynamic tool registry. Gate 5s/120s/30 attempts, remaining activities 10s/45s/3 attempts, retry 1–5s. Carry actual returned read/stage refs and only classified non-success prefix, no synthetic success on uncertainty.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: No arbitrary Activity ID/type or caller provenance, no new model/tool after failed/terminal chain; no plugin or provider import.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Implement actual Activity wrappers and fixed profile | PROPOSED

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/src/workloads/narrative/activities.ts`; `apps/agent-worker/src/workloads/narrative/profile.ts` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §3 NativeOrigin and activity ABI; CONTRACT §3–4 actual provenance; apps/agent-worker/src/workloads/storyteller/profile.ts (structural precedent); packages/platform/temporal-runtime/src/host.ts::TemporalHost.

Algorithm: Register fixed remote Activities wrapping trusted custody factory; synchronous Context.current().info detached actual native context + trusted namespace UUID from admitted host; reject nonworkflow/local/missing fields, compare exact types and IDs even historical. Map finite typed refusal to SDK ApplicationFailure with nonRetryable flag, only allowed transient/pending retry. No caller-supplied mode or public fixture endpoint.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Actual wrong context/refused authority cannot get historical result; no raw error/private bytes in Workflow; test origin only via isolated injected adapter.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Build isolated fixture bundle and verify closure | PROPOSED

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/src/workloads/narrative/build-bundle.ts`; `apps/agent-worker/package.json`; `apps/agent-worker/test/story-execution-bundle.test.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: apps/agent-worker/src/build-bundle.ts::locatePackage,assertBundleResources,assertLockfileComposition; apps/agent-worker/package.json; CONSTRUCTION §5 artifact paragraph; QUALIFICATION §1 compiled artifact.

Algorithm: Use separate artifact builder with actual bundleWorkflowCode and captured webpack resources; record exact compile source/lockfile/entry paths/dependency pins and bytes SHA. Assert pure contracts/workflow and SDK closure; no server/persistence/DB/outbox/AI/provider/test module from ordinary workflow. Preserve existing build script and synthetic receipt; new explicit fixture build script. Add actual negative resource/receipt tampering tests.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/agent-worker... --force && pnpm --filter @offscreen/agent-worker build:story-execution-fixture && pnpm --filter @offscreen/agent-worker exec node --test test/story-execution-bundle.test.mjs

Negative discriminator: Wrong artifact hash, unexpected package or fixture import from default workflow, swapped pin fail; original default behavior unchanged.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
