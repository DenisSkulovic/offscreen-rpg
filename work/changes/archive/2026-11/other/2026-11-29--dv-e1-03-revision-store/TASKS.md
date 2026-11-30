# DV-E1-03 | task queue

Baseline `6f0bca8dc70c32e8d223758c53a680573491463f`, latest target recheck. 3 tasks, parent Change READY (dependency-gated); no selected task/commission. [CHANGE](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-03-revision-store/CHANGE.md) · [SOURCE-MAP](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-03-revision-store/SOURCE-MAP.md) · [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-03-revision-store/PROOF.md) · [construction contract](../../../../open/document-versioning-foundation/CONSTRUCTION.md). Sequential T01 → T02 → T03; parent owns one writer and all join/lock custody. Each card reads exact sections/anchors, not the whole corpus. Paths in May write and short src/test anchors relative to `packages/foundation/document-versioning`, otherwise root-relative. All source-only, no live or provider permissions.

## T01 | Implement exact origin and verified reconstruction | PLANNER-PREPARED

Type: CODE; DEPTH=PATCH.
Requires: verified Change prerequisites and actual branch/HEAD.
May write: src/origin.ts; src/revision-reader.ts.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: packages/object-storage/src/object-storage.ts::ObjectStorage,ObjectStorageError; packages/object-storage/src/index.ts; src/physical.ts; src/logical-record.ts; src/delta.ts. Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) §3 origin/reader; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-03-revision-store/PROOF.md).
Ordered edit: Implement fixed validated keys and sanitized mapping; one target GET and optional same doc/private namespace snapshot anchor only. No recursive read. Verify exact logical record and anchor kind/schema/gen/digest; create winner route accepts actual valid genesis only. Copy origin bytes.
Proof: Source-only gate; T03 owns storage fixtures. Negative wrong digest/tuple, delta anchor, missing anchor or oversize never succeeds or gets third object.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.

## T02 | Implement public service and four permits | PLANNER-PREPARED

Type: CODE; DEPTH=PATCH.
Requires: T01 accepted source/check receipt.
May write: src/document-versioning.ts; src/index.ts.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: src/model.ts; src/revision-reader.ts; src/adaptive.ts; src/origin.ts; packages/foundation/document-versioning/CONTRACT.md §4.3. Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) §3 service; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-03-revision-store/PROOF.md).
Ordered edit: Implement constructor and exact four methods, acquire before capture, synchronous defensive input, no hidden mutable state/head, conditional write with single verified origin winner and uncertainty mapping. Use verified parent anchor, no-op reuse, same logical alternate encoding converges; compare sequentially; return defensive output. Add class export, no private subpaths.
Proof: Source-only gate; T03 builds/runs. Negative fifth busy before copy/IO, no new key/rebase/overwrite, missing after possible dispatch unavailable.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.

## T03 | Race, failure and admission oracle | PLANNER-PREPARED

Type: CODE; DEPTH=PATCH.
Requires: T02 accepted source/check receipt.
May write: test/fixtures/memory-origin.mjs; test/revision-store.test.mjs; test/revision-races.test.mjs.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: src/document-versioning.ts; src/origin.ts; src/revision-reader.ts; src/physical.ts; packages/object-storage/src/object-storage.ts. Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) §3 + PROOF §§1–3; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-03-revision-store/PROOF.md).
Ordered edit: Implement independent in-memory conditional origin with copied bytes, per-operation trace, controlled barriers before atomic map insert and before GET completion, fault injection after/before writes; no fake service success. Implement exact positive and negative matrix in PROOF. Assert competing alternate representation both orders by injecting valid independently encoded persisted winner at same key and verifying its actual anchor.
Proof: pnpm run build && node --test test/revision-store.test.mjs test/revision-races.test.mjs. Negative all bounds, identity/uncertainty/refusal, actual winner not proposed bytes, no partial admission release.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.
