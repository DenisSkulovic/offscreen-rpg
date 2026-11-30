# DV-E1-04 | task queue

Baseline `6f0bca8dc70c32e8d223758c53a680573491463f`, latest target recheck. 3 tasks, parent Change READY (dependency-gated); no selected task/commission. [CHANGE](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-04-source-qualification/CHANGE.md) · [SOURCE-MAP](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-04-source-qualification/SOURCE-MAP.md) · [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-04-source-qualification/PROOF.md) · [construction contract](../../../../open/document-versioning-foundation/CONSTRUCTION.md). Sequential T01 → T02 → T03; parent owns one writer and all join/lock custody. Each card reads exact sections/anchors, not the whole corpus. Paths in May write and short src/test anchors relative to `packages/foundation/document-versioning`, otherwise root-relative. All source-only, no live or provider permissions.

## T01 | Long history and real encoded economy | PLANNER-PREPARED

Type: TEST; DEPTH=PATCH.
Requires: verified Change prerequisites and actual branch/HEAD.
May write: test/fixtures/history.mjs; test/history.test.mjs.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: work/designs/open/document-versioning-foundation/representation-lab.mjs::history,line,rand; src/document-versioning.ts; src/physical.ts; test/fixtures/memory-origin.mjs. Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) §4 + PROOF §1; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-04-source-qualification/PROOF.md).
Ordered edit: Lift only deterministic synthetic content generator, preserve seed/order/count; independently compare expected content/ref and canonical bytes, observe actual persisted buffers and fixed compressed snapshot baseline. 10k edit history, append/scattered/JSON/rewrite, sample exact cold reads and compute size gate. Full-size cap and corruption fanout, record process CPU/RSS and actual request counts.
Proof: pnpm run build && node --test test/history.test.mjs. Negative if adaptive byte ratio >65% for small or append, any sampled >2 GETs, wrong history, anchor loss leaks or unrelated snapshot fails; no hard time SLA.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.

## T02 | Portability and isolation | PLANNER-PREPARED

Type: TEST; DEPTH=PATCH.
Requires: T01 accepted source/check receipt.
May write: test/portability.test.mjs; test/isolation.test.mjs.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: packages/object-storage/src/local-object-storage.ts::LocalObjectStorage; infra/images/common/workspace-graph.mjs::workspaceClosure,workspaceGraph,workspaceDirectoryForPath; infra/images/development/sync-plan.mjs::resolveDevSync; infra/images/release/production-workspace-closure.mjs::productionWorkspaceClosure. Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) §4 + PROOF §2; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-04-source-qualification/PROOF.md).
Ordered edit: Use own mkdtemp roots, exact physical copy of known traced fixture keys incl anchors, fresh local adapter and independent child read; separately re-encode same logical input in fresh store; compare refs/content/bytes. No public import API. Actual four app runtime/build closure excludes leaf, graph sees grouped package, sync images/workloads empty for leaf src, no change to existing app manifests, legacy codec.
Proof: pnpm run build && node --test test/portability.test.mjs test/isolation.test.mjs. Negative copy without required anchor refuses, empty or mismatched foreign partition refuses without probing another store; same logical bytes independently present in two scopes do not themselves grant access; closure does not accidentally include new leaf.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.

## T03 | Joined offline receipt and regression checks | PLANNER-PREPARED

Type: VERIFY; DEPTH=VERIFY.
Requires: T02 accepted source/check receipt.
May write: No product writes; proof receipt only in authorized Change archive/reconciliation at closure.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: package.json; test/logical-codec.test.mjs; test/history.test.mjs; test/isolation.test.mjs; infra/images/common/workspace-graph.test.mjs. Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) PROOF §3; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-04-source-qualification/PROOF.md).
Ordered edit: Parent/acceptance lead runs exact joined source build/tests and legacy focused checks from repository root. Record runtime/pins/SHA, command exits and per-gate observations, NOT RUN if unavailable. Check all source ownership and diff scope; no broad repairs, no native claims.
Proof: See PROOF §3 commands; failed required check stops affected source join. A6 remains separate NOT RUN/held.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.
