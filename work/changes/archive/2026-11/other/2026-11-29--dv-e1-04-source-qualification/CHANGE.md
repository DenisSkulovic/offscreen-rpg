# DV-E1-04 | Joint offline qualification

**State:** Done — source construction and assigned focused proof PASS (source commit `2a6fc916c`; DV-A1–A5/A7 joint offline PASS, package 142/142 on Node v24.19.0, legacy regressions PASS). Design-level obligations remaining: DV-A6 native proof only (NOT RUN, planner-held); final E1 acceptance and D02 adoption stay with owner/acceptance lead. DV-A6 NOT RUN and planner-held. Independently READY in [pass 02](../../../../open/document-versioning-foundation/committee/readiness-02.md) at `c60bda03ee87c5ad208dfdf6a519f77f71e53171`; owner-commissioned 2026-11-30. **Kind:** implementation. **Planning baseline:** `6f0bca8dc70c32e8d223758c53a680573491463f` (`main`); **authority:** owner ratification `47fed995d1675d039b637aa99e9c4f26d63b614c`, [DEFENDED pass 01](../../../../../designs/open/document-versioning-foundation/committee/pass-01.md). **Target:** `implementation/document-versioning-foundation`, branch `change/dv-e1-04-source-qualification` in separate linked worktree only on explicit commission. [Group register](../../../../open/document-versioning-foundation/README.md).

**Outcome:** Pinned long-history/storage/CPU/portability/workspace and legacy source qualification.

**Prerequisites:** 01–03 joined: root service exports and all focused receipts. Verify exact predecessor receipt and postcondition on current implementation target before dispatch; material drift returns to planner. **Task count:** 3. **Write scope:** history/workload, portability and isolation fixtures; no source redesign. [TASKS](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-04-source-qualification/TASKS.md) sequential one card at a time; [SOURCE-MAP](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-04-source-qualification/SOURCE-MAP.md) · [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-04-source-qualification/PROOF.md) · [construction decisions](../../../../open/document-versioning-foundation/CONSTRUCTION.md). Parent uses task-specific anchors, not dossier or research corpus preload. Parent owns branch guard, assigned checks, integration receipts and serialized join. Source/fixture gate: DV-A1–A5 and A7 joint source; A6 separately held; native separately authorized and planner-held, no native claim. No provider, paid, DB, Docker/Kind, cluster, registry, protected data, legacy edits, application wiring or production resource mutation. No shared branch takeover. Only exact card write scope; no redesign.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Selected authority and exact change/no-op | Related documents/maps to inspect | Evidence/decision |
| --- | --- | --- | --- |
| Product | unchanged because Library/Workbench permissions, game behavior and publication stay domain-owned | docs/product/storyteller/library-and-workbench.md | No gameplay adoption or new grant |
| Technical | selected E1 package contract unchanged; record actual realized scope and evidence only at closure | packages/foundation/document-versioning/README.md, docs/technical/storyteller/canonical-documents-and-packages.md | owner ratification and assigned proof; no premature implemented/native claim |
| Code | changed: history/workload, portability and isolation fixtures; no source redesign; negative: assigned [PROOF](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-04-source-qualification/PROOF.md) or downstream joint gate | [source map](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-04-source-qualification/SOURCE-MAP.md) | DV-A1–A5 and A7 joint source; A6 separately held; NOT RUN |
| Related | unchanged because current group owns dispatch and no production app consumer; normal lifecycle archive/index reconciliation after assigned gate | [group](../../../../open/document-versioning-foundation/README.md) | inspect actual diff and links |

## Handoff and closure

Only after independent readiness, explicit commission and prerequisite joins: dispatch first eligible T-ID. Stop affected task on material source/contract/ownership drift or failed indispensable assigned check; ordinary local debugging allowed within scope. No automatic next Change. Before Done record reconciliation ledger for product unchanged, selected technical guarantee vs actual evidence and affected links/source SHA, actual commands and negative result; preserve all deferred M/L obligations. Archive under repository lifecycle on implementation branch. A source join does not certify native acceptance or release. No fabricated PASS.

## Reconciliation ledger

| Affected claim | Authority | Target delta | Source delta | Status / evidence tier | Negative proof | Map |
| --- | --- | --- | --- | --- | --- | --- |
| Library/Workbench permissions and game behavior | Product authority | Unchanged: no gameplay adoption or grant | None | Source-observed | No app edge added | Product map unchanged |
| Joint offline qualification (history economy, portability, isolation, regression) | Technical authority (`packages/foundation/document-versioning/CONTRACT.md`, [owner](../../../../../../docs/technical/storyteller/canonical-documents-and-packages.md#document-versioning-foundation-e1)) | Selected contract unchanged; realized for this Change's scope only; no implemented-whole claim | `2a6fc916c`: test/fixtures/history.mjs, test/history.test.mjs, test/portability.test.mjs, test/isolation.test.mjs | DV-A1–A5/A7 joint offline PASS, package 142/142 on Node v24.19.0, legacy regressions PASS | See [PROOF](./PROOF.md) negatives | [SOURCE-MAP](./SOURCE-MAP.md) |
| Dependency graph | Code authority | No manifest or lock change | None | Source-observed | No legacy/app change | n/a |
| Joint closure and native proof | Design obligations | Design-level obligations remaining: DV-A6 native proof only (NOT RUN, planner-held); final E1 acceptance and D02 adoption stay with owner/acceptance lead. | None | NOT RUN | n/a | Design README |

## Joint offline source receipt (parent, source `2a6fc916cacd03b1f694b6f390208e335460b405`)

Runtime Node v24.19.0, pnpm 11.19.0, WSL2 Ubuntu 24.04, offline frozen lockfile, no Docker/Kubernetes/provider. Fresh worktree: `@offscreen/object-storage` built first, then dependents.

| Command (repo root) | Exit | Counts |
| --- | --- | --- |
| `pnpm --filter @offscreen/object-storage build` | 0 | n/a |
| `pnpm --filter @offscreen/document-versioning build` / `typecheck` | 0 / 0 | n/a |
| `pnpm --filter @offscreen/document-versioning test` (47.3 s, maxRSS 1.53 GB) | 0 | 142 pass, 0 fail, 0 skipped (logical 26, delta 10, physical 20, adaptive 9, store 24, races 29, history 11, portability 4, isolation 9) |
| `pnpm --filter @offscreen/object-storage exec node --test test/object-storage.test.mjs test/proof-matrix.test.mjs` | 0 | 10 pass |
| `pnpm --filter "@offscreen/documents..." build` (scoped dependency build per PROOF §3; first plain `documents build` failed only because `@offscreen/cache` was unbuilt in the fresh worktree) | 0 | n/a |
| `pnpm --filter @offscreen/documents exec node --test test/documents.test.mjs test/library-v2-store.test.mjs test/library-v2-schema.test.mjs` | 0 | 17 pass |
| `node --test infra/images/common/workspace-graph.test.mjs infra/images/development/sync-plan.test.mjs infra/images/release/production-workspace-closure.test.mjs` | 0 | 26 pass, 1 skipped (existing prepared API runtime closure fixture absent dist; leaf exclusion proven by `isolation.test.mjs` instead) |

`s3-store.live.test.mjs` not run (excluded). Diff scope against the main baseline `a868245cd`: only `packages/foundation/document-versioning/**`, the `pnpm-lock.yaml` importer addition and `work/**` packet/ledger text; no app manifest, legacy source or infra file changed.

Per gate: **A1** PASS (01, 26 tests). **A2–A4** PASS (03 injected, 53 tests). **A5** PASS (portability 4 + isolation 9). **A7** PASS (codec/adaptive 65 incl. H02; history 11). **A6** NOT RUN, planner-held ([NATIVE-PROOF](../../../../../../work/changes/open/document-versioning-foundation/NATIVE-PROOF.md)).

Economy (ratio = actual physical bytes / independent `13 + deflate6` snapshot baseline): small 0.2171 (313 snapshots/9,687 deltas), append 0.1194, scattered 0.4138, JSON 0.1976, rewrite 1.0 (all snapshots); gates small/append ≤0.65 PASS. Every delta anchor is a snapshot at distance ≤31 (max 31). Cold reads ≤2 GETs in every sample (713 small samples). Resources, 10,000-version history in one process: write CPU ≈49.6 s, cold-read CPU ≈0.75 s, peak RSS ≈1.5 GiB, average 3.94 GETs per `revise` (within the 4-GET revise budget), no latency SLA asserted.

Deferred observations (Medium/Low, no gate failed): (1) the 10,000-version fixture retains per-version expected bytes and deflate copies, so test-process RSS (~1.5 GiB) is a fixture property, not a measured service footprint; a streaming oracle would lower it. (2) A mechanical update of two 01/02 root-export assertions was made in DV-E1-03 when the `DocumentVersioning` class was exported. (3) The 4-GET revise path and 25 s-class write CPU for long histories are known E1 costs for E2/E3 (lifecycle, scale) to revisit with real workload evidence.
