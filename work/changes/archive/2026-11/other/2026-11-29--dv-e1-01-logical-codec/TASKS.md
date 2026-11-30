# DV-E1-01 | task queue

Baseline `6f0bca8dc70c32e8d223758c53a680573491463f`, latest target recheck. 4 tasks, parent Change READY; no selected task/commission. [CHANGE](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-01-logical-codec/CHANGE.md) · [SOURCE-MAP](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-01-logical-codec/SOURCE-MAP.md) · [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-01-logical-codec/PROOF.md) · [construction contract](../../../../open/document-versioning-foundation/CONSTRUCTION.md). Sequential T01 → T02 → T03 → T04; parent owns one writer and all join/lock custody. Each card reads exact sections/anchors, not the whole corpus. Paths in May write and short src/test anchors relative to `packages/foundation/document-versioning`, otherwise root-relative. All source-only, no live or provider permissions.

## T01 | Activate grouped workspace | PLANNER-PREPARED

Type: CODE; DEPTH=PATCH.
Requires: verified Change prerequisites and actual branch/HEAD.
May write: package.json; tsconfig.json; root pnpm-lock.yaml.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: packages/object-storage/package.json; packages/object-storage/tsconfig.json; pnpm-workspace.yaml; packages/config/typescript/base.json. Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) §1 package activation; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-01-logical-codec/PROOF.md).
Ordered edit: Create exact manifest/config from frozen contract. Parent exclusively updates lock importer offline, no new SDK or app references; do not build until src exists. Check lock diff preserves every old pin/override, only new importer and existing links.
Proof: Source-only gate; T04 builds; 04 proves closure. Negative: no app manifest/workspace glob/old resolution change.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.

## T02 | Capture exact typed data | PLANNER-PREPARED

Type: CODE; DEPTH=PATCH.
Requires: T01 accepted source/check receipt.
May write: src/model.ts.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: packages/foundation/document-versioning/CONTRACT.md §§2–3; packages/config/typescript/base.json; packages/documents/src/schema.ts (legacy envelope only; do not copy domain fields). Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) §1 model.ts; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-01-logical-codec/PROOF.md).
Ordered edit: Implement type/error/capture functions exactly. Proxy rejection then exact intrinsic brand exclusion (CONSTRUCTION §1 H01) on every object before reflection, separate normal dense array classification, descriptor-only snapshot, null prototype-safe keys, exact own fields/array shape, cycle path and bounds, ref/gen/schema/Unicode/finite checks; copy before any await. No public store API.
Proof: Source-only gate; T04 owns full fixture proof. Negative: no getters/proxy/tag traps invoked; prototype-laundered branded objects and invalid or oversized inputs refuse.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.

## T03 | Encode and verify logical identity | PLANNER-PREPARED

Type: CODE; DEPTH=PATCH.
Requires: T02 accepted source/check receipt.
May write: src/canonical.ts; src/logical-record.ts.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: src/model.ts from T02; packages/documents/src/canonical-json.ts (counterexample only); packages/foundation/document-versioning/CONTRACT.md §§2–3. Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) §1 canonical.ts/logical-record.ts; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-01-logical-codec/PROOF.md).
Ordered edit: Explicit ordinal key emission and capped incremental bytes, native primitive spelling, no locale or object traversal ordering; encode logical record, SHA raw bytes, decode bounded fatal UTF8/no BOM, parse/capture/re-encode equality and expected tuple. Map malformed stored bytes corrupt. SameContent canonical equality.
Proof: Source-only; T04 builds/tests. Negative numeric-like order 10 before 2, duplicate keys/BOM/noncanonical data rejected.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.

## T04 | Publish codec type boundary and focused fixtures | PLANNER-PREPARED

Type: CODE; DEPTH=PATCH.
Requires: T03 accepted source/check receipt.
May write: src/index.ts; test/logical-codec.test.mjs.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: src/model.ts; src/canonical.ts; src/logical-record.ts; package.json. Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) §1 public export; PROOF §1; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-01-logical-codec/PROOF.md).
Ordered edit: Export public types/error only. Add manual expected bytes/digests, ref/identity, canonical order, CRLF, JSON edge and adversarial fixtures as PROOF, including H01 prototype-laundered native brands in content and exact-field wrapper. Link offline if required. Run pinned build then focused tests.
Proof: From package: pnpm run build && node --test test/logical-codec.test.mjs. Negative all malformed input and byte bounds; no raw storage calls in this Change.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.
