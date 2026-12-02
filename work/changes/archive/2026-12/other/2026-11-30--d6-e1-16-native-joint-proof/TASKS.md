# D6-E1-16 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status residual H06 CORRECTED (focused re-review pending), no dispatch. Predecessors: D6-E1-15, D6-E1-14. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md)

## T01 | Build actual native transport and historical-provenance scenarios | H06 RESIDUAL CORRECTED (re-review pending)

DEPTH=PATCH

Requires: D6-E1-15, D6-E1-14; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/native-transport.mjs`; `apps/agent-worker/test/story-execution-fixture/proof-workflow.mjs`; `apps/agent-worker/test/story-execution-fixture/native-proof-bundle.mjs`; `apps/agent-worker/test/story-execution-fixture/transport-counter.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §§5.2 A retry barriers,5.2.1 SQL/native split,5.3 Run inventory,7 physical stream counter/7.2 artifacts; QUALIFICATION §2 A6; predecessor composition.mjs and build-bundle.ts.

Algorithm: Construct actual transport scenario run(ctx), exact HTTP/2 start counters/server history/SQL, matching direct unreserved Run park and genuine reserved lost ACK. Use fixed proof bundle build/verify and separate proof-only generation for actual crossed B valid R; reference the actual 15 T03 SQL-only eight-field discriminator receipt; never use sqlActivity or shaped context on native suite. Actual A attempt1 after-commit response suppression and attempt2 barrier while continuation commits, no deadline extension. Inventory all starts.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Native valid R reaches provenance refusal, actual accepted ACK lost not synthetic, proof profile cannot invoke other effects, actual A replay within native bounds or FAIL.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Build actual same-Run interruption and publication recovery scenarios | H06 RESIDUAL CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/native-recovery.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §§5.2 controlled retry/replace,5.2.2 injected observation,5.3 exact Run inventory,4.2 recovery; QUALIFICATION §2 A7; predecessor composition.mjs.

Algorithm: Construct actual native recovery run(ctx): pause/suppress actual committed Activity response, controlled Worker replacement after settled old generation, same bound Run and artifact. Use exact owned Run cancellation/termination in assigned scenarios, verify actual terminal history; incomplete envelope holds, complete eligible publication-only. For separate unavailable observation scenario use exact armed observe-bound-unavailable V+1 edge, real ctx.reconcileOnce and actual SQL/publication proof as §5.2.2; no new effects or starts. Simulated observation loss only, no claim of actual lost history.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: No local stop substituted for remote terminal; ambiguous Run stays unresolved, no foreign interruption/retention-expiry claim.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Build integrated native journey and final source checks | CORRECTED (re-review pending)

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/native-joint.mjs`; `apps/agent-worker/test/story-execution-fixture/native-suite.mjs`; `apps/agent-worker/test/story-execution-qualification.mjs`; `apps/agent-worker/test/story-execution-closure.test.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: CONSTRUCTION §§5.2 scenario ABI,5.3 cleanup,7.2 artifact verifier; QUALIFICATION §2 A1/A8; predecessor native/SQL suite modules.

Algorithm: Construct integrated run(ctx) opening and actual continuation, crossed prior base same key refusal, exact custody/owner/outbox/Run correlation. Fixed native suite selection and safe teardown with actual remote inventory, journal and bounded resource settlement. Final source checks and import closure incl default/synthetic/proof isolation, no live run by source agent.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/agent-worker... --filter=@offscreen/db-migrations... --force && pnpm --filter @offscreen/story-execution test && pnpm --filter @offscreen/agent-worker test && pnpm --filter @offscreen/db-migrations check:history && pnpm --filter @offscreen/db-migrations check:schema && pnpm --filter @offscreen/db-migrations test; affected typechecks; git diff --check.

Negative discriminator: Unresolved remote Run, failed artifact or cleanup cannot mark qualification quiescent; no paid or ordinary runtime activation.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
