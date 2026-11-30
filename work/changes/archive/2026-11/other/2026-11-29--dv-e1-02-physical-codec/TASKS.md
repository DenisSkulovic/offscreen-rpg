# DV-E1-02 | task queue

Baseline `6f0bca8dc70c32e8d223758c53a680573491463f`, latest target recheck. 3 tasks, parent Change READY (dependency-gated); no selected task/commission. [CHANGE](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-02-physical-codec/CHANGE.md) · [SOURCE-MAP](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-02-physical-codec/SOURCE-MAP.md) · [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-02-physical-codec/PROOF.md) · [construction contract](../../../../open/document-versioning-foundation/CONSTRUCTION.md). Sequential T01 → T02 → T03; parent owns one writer and all join/lock custody. Each card reads exact sections/anchors, not the whole corpus. Paths in May write and short src/test anchors relative to `packages/foundation/document-versioning`, otherwise root-relative. All source-only, no live or provider permissions.

## T01 | Implement bounded binary delta | PLANNER-PREPARED

Type: CODE; DEPTH=PATCH.
Requires: verified Change prerequisites and actual branch/HEAD.
May write: src/delta.ts; test/delta.test.mjs.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: src/model.ts error class; packages/foundation/document-versioning/CONTRACT.md §4.2; work/designs/open/document-versioning-foundation/representation-lab.mjs::patch/apply. Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) §2 delta.ts; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-02-physical-codec/PROOF.md).
Ordered edit: Implement exact first-key greedy block search and strict COPY/ADD decode, caps, bounded work/yield. Use independent fixed byte vectors and malformed fixtures in PROOF; no previous-version recursion or general diff.
Proof: pnpm run build && node --test test/delta.test.mjs. Negative cap, truncated/range/zero/opcode/overflow/collision; yield sentinel.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.

## T02 | Frame and inflate physical records | PLANNER-PREPARED

Type: CODE; DEPTH=PATCH.
Requires: T01 accepted source/check receipt.
May write: src/physical.ts; test/physical.test.mjs.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: src/model.ts; src/delta.ts (cap); packages/foundation/document-versioning/CONTRACT.md §4.1; package.json. Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) §2 physical.ts; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-02-physical-codec/PROOF.md).
Ordered edit: Implement exact endian/length/tag/header and asynchronous zlib functions, safe u64 conversion before Number, strict runtime option intersection, bounds. Test manually constructed headers and payloads, pinned runtime garbage/concat refusal.
Proof: pnpm run build && node --test test/physical.test.mjs. Negative magic/tag, lengths, oversize, unsafe gen, truncated/dictionary/concat/trailing/bomb.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.

## T03 | Select adaptive encoding | PLANNER-PREPARED

Type: CODE; DEPTH=PATCH.
Requires: T02 accepted source/check receipt.
May write: src/adaptive.ts; test/adaptive.test.mjs.
Must not write: other task owners, legacy packages/app dependencies, shared catalog/lockfile except 01 T01 parent's exact lock importer, protected/live resources.
Read: src/delta.ts; src/physical.ts; src/logical-record.ts; packages/foundation/document-versioning/CONTRACT.md §4.2. Contract: [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) §2 adaptive.ts; assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-02-physical-codec/PROOF.md).
Ordered edit: Implement the single private selection body and unchanged production wrapper exactly as CONSTRUCTION §2 H02; inject only encodeCandidate through private compiled import in tests. Verify non-null candidate before size decision with real applyDelta and complete byte equality; malformed or mismatching candidate rejects corrupt, never snapshot. Exercise threshold helper and fixed large increment/rewrite, parent anchors and boundary gen 31/32; execute independent eligible wrong-byte fixture in PROOF.
Proof: pnpm run build && node --test test/adaptive.test.mjs. Negative no delta when cap/distance fail, well-formed same-length wrong candidate independently size-eligible and called once, actual shared selector rejects corrupt; correct production encoder selects delta, injected null selects snapshot; immutable logical SHA.
Stop: actual material drift, unsafe ownership/authority or required check failure; return exact evidence to planner, no architectural improvisation.
Receipt: actual diff/paths, exact SHA, assigned command + result or source-only gate, negative evidence where assigned, NOT RUN if applicable, unexpected drift; parent inspects before join. Permanent owner remains selected contract; update observed status only after accepted evidence.
