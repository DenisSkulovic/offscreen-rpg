# D6-E1-16 | task queue

Planning baseline `c8820f03cc2f787932faf0f8cec1ee6c07b41427`; status PROPOSED, no dispatch. Predecessors: D6-E1-15, D6-E1-14. Serial T01 → T02 → T03. Parent selects exactly one eligible card. [CONTRACT](../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../CONSTRUCTION.md)

## T01 | Build actual native transport and historical-provenance scenarios | PROPOSED

DEPTH=PATCH

Requires: D6-E1-15, D6-E1-14; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/native-transport.mjs`; `apps/agent-worker/test/story-execution-fixture/proof-workflow.mjs`; `apps/agent-worker/test/story-execution-fixture/native-proof-bundle.mjs`; `apps/agent-worker/test/story-execution-fixture/transport-counter.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: QUALIFICATION §2 A6 (all discriminators); CONSTRUCTION §3 native transport and §5 fault injection; packages/platform/temporal-runtime/test/qualification.mjs::verifyEndpointNamespace; infra/verification/smoke/temporal/qualify.mjs::main; CONSTRUCTION §7 physical counter and proof-only origin.

Algorithm: Use actual strict namespace, actual SDK calls, Node HTTP/2 diagnostics counter (CONSTRUCTION §7) and exact server history; verify raw event/Run IDs/descriptor/no retry, actual matching zero-reservation start must park and no effects; separately genuine reserved start with lost accepted ACK, fresh relay binds same Run. Test real duplicate/mismatch and bounded unknown; actual wrong Run/type/Activity reaches publish provenance branch with valid R via proof-only workflow bundle (no ordinary path). A-after-later-head controlled postcommit Activity ACK loss + actual continuation within bounded retry window; no deadline extension. Revoked/foreign and wrong context at assigned native/adapter tier; exact historical authorized result unchanged.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Count actual RPCs, no unbound effects/scene, no misleading success from wrong actual origin. If replay timing cannot fit accepted horizon fail evidence; no manufactured reset/extension.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T02 | Build actual same-Run interruption and publication recovery scenarios | PROPOSED

DEPTH=PATCH

Requires: T01 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/native-recovery.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: QUALIFICATION §2 A7; RECOVERY §3; CONSTRUCTION §5 controlled replacement and fault controller; packages/platform/temporal-runtime/test/qualification.mjs (existing replacement precedent).

Algorithm: Pause/suppress actual Activity response after committed logical effect; controlled Worker replacement only after settled old generation, same admitted bundle/namespace/Run. Check actual history/Activity IDs and one logical effect. Terminal before complete envelope holds; after complete exact envelope actual terminal then recovery-only publish from same saved result. Native cancellation/timeout and injected unavailable history, no new start/tool/body/seal; do not claim retention expiry or hard OS crash.

Test / source gate: Source gate only; downstream proof as assigned in PROOF.md.

Negative discriminator: Original bound Run unchanged, no replacement or new logical effect; incomplete result never published, exact complete eligible result publishes once via fresh recovery permit.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.

## T03 | Build integrated native journey and final source checks | PROPOSED

DEPTH=PATCH

Requires: T02 exact source postcondition; actual verified integration reference and assigned commission.

May write: `apps/agent-worker/test/story-execution-fixture/native-joint.mjs`; `apps/agent-worker/test/story-execution-fixture/native-suite.mjs`; `apps/agent-worker/test/story-execution-qualification.mjs`; `apps/agent-worker/test/story-execution-closure.test.mjs` .

Must not write: unassigned paths, other Changes, default/legacy activation, live resources or unrelated files. Read: QUALIFICATION §2 A1/A8; CONTRACT §1 exclusions; CONSTRUCTION §5 suite ceiling and closure; apps/agent-worker/src/build-bundle.ts::assertBundleResources.

Algorithm: Run native opening and continuation on actual committed offered choice; crossed prior scene same key refused, exact outbox/Run/invocation/result/owner scene/receipt correlation, controlled interruption and recovery-only publication. Explicit separate transport/recovery/joint suite selection, per-suite 30min and <=12min scenario, no timer rollback claim. Verify compiled pure/server/persistence exports/no root/wildcard and fixture not reachable from default Worker; preserve synthetic tests and legacy behavior.

Test / source gate: pnpm exec turbo run build --filter=@offscreen/agent-worker... --filter=@offscreen/db-migrations... --force && pnpm --filter @offscreen/story-execution test && pnpm --filter @offscreen/agent-worker test && pnpm --filter @offscreen/db-migrations check:history && pnpm --filter @offscreen/db-migrations check:schema && pnpm --filter @offscreen/db-migrations test; affected typechecks; git diff --check.

Negative discriminator: Wrong profile/artifact/target refuses, zero paid/provider calls, no duplicate scene, no cleanup overclaim. No default activation.

Stop: material source/contract drift, unsafe scope or permission, unexpected required failure after bounded diagnosis; no architecture invention. Preserve original work.

Receipt: exact source SHA, changed paths and postcondition, assigned check and actual result/NOT RUN, negative evidence where assigned, unresolved mismatch. Parent owns lifecycle and join.
