# DV-E1-02 | Adaptive physical representation

**State:** Done — source construction and assigned focused proof PASS (source commit `52d37bead`; DV-A7 codec/adaptive focused PASS 65/65 on Node v24.19.0 (delta 10, physical 20, adaptive 9, logical 26), H02 mutation check observed failing). DV-A7 long-history/resource and joint A5 transferred to DV-E1-04, not passed. DV-A6 NOT RUN and planner-held. Independently READY in [pass 02](../../../../../designs/archive/document-versioning-foundation/implementation-record/committee/readiness-02.md) at `c60bda03ee87c5ad208dfdf6a519f77f71e53171`; owner-commissioned 2026-11-30. **Kind:** implementation. **Planning baseline:** `6f0bca8dc70c32e8d223758c53a680573491463f` (`main`); **authority:** owner ratification `47fed995d1675d039b637aa99e9c4f26d63b614c`, [DEFENDED pass 01](../../../../../designs/archive/document-versioning-foundation/committee/pass-01.md). **Target:** `implementation/document-versioning-foundation`, branch `change/dv-e1-02-physical-codec` in separate linked worktree only on explicit commission. [Group register](../../../../../designs/archive/document-versioning-foundation/implementation-record/README.md).

**Outcome:** Exact ODV1 snapshot/delta codec and verified bounded adaptive choice.

**Prerequisites:** 01 joined: package builds, canonical record/hash/ref and error ABI exported privately. Verify exact predecessor receipt and postcondition on current implementation target before dispatch; material drift returns to planner. **Task count:** 3. **Write scope:** delta.ts, physical.ts, adaptive.ts, representation fixtures. [TASKS](TASKS.md) sequential one card at a time; [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md) · [construction decisions](../../../../../designs/archive/document-versioning-foundation/implementation-record/CONSTRUCTION.md). Parent uses task-specific anchors, not dossier or research corpus preload. Parent owns branch guard, assigned checks, integration receipts and serialized join. Source/fixture gate: DV-A7 codec/adaptive negatives; long history and resource proof in 04; native separately authorized and planner-held, no native claim. No provider, paid, DB, Docker/Kind, cluster, registry, protected data, legacy edits, application wiring or production resource mutation. No shared branch takeover. Only exact card write scope; no redesign.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Selected authority and exact change/no-op | Related documents/maps to inspect | Evidence/decision |
| --- | --- | --- | --- |
| Product | unchanged because Library/Workbench permissions, game behavior and publication stay domain-owned | docs/product/storyteller/library-and-workbench.md | No gameplay adoption or new grant |
| Technical | selected E1 package contract unchanged; record actual realized scope and evidence only at closure | packages/foundation/document-versioning/README.md, docs/technical/storyteller/canonical-documents-and-packages.md | owner ratification and assigned proof; no premature implemented/native claim |
| Code | changed: delta.ts, physical.ts, adaptive.ts, representation fixtures; negative: assigned [PROOF](PROOF.md) or downstream joint gate | [source map](SOURCE-MAP.md) | DV-A7 codec/adaptive negatives; long history and resource proof in 04; NOT RUN |
| Related | unchanged because current group owns dispatch and no production app consumer; normal lifecycle archive/index reconciliation after assigned gate | [group](../../../../../designs/archive/document-versioning-foundation/implementation-record/README.md) | inspect actual diff and links |

## Handoff and closure

Only after independent readiness, explicit commission and prerequisite joins: dispatch first eligible T-ID. Stop affected task on material source/contract/ownership drift or failed indispensable assigned check; ordinary local debugging allowed within scope. No automatic next Change. Before Done record reconciliation ledger for product unchanged, selected technical guarantee vs actual evidence and affected links/source SHA, actual commands and negative result; preserve all deferred M/L obligations. Archive under repository lifecycle on implementation branch. A source join does not certify native acceptance or release. No fabricated PASS.

## Reconciliation ledger

| Affected claim | Authority | Target delta | Source delta | Status / evidence tier | Negative proof | Map |
| --- | --- | --- | --- | --- | --- | --- |
| Library/Workbench permissions and game behavior | Product authority | Unchanged: no gameplay adoption or grant | None | Source-observed | No app edge added | Product map unchanged |
| Bounded delta, ODV1 physical envelope and adaptive selection | Technical authority (`packages/foundation/document-versioning/CONTRACT.md`, [owner](../../../../../../docs/technical/storyteller/canonical-documents-and-packages.md#document-versioning-foundation-e1)) | Selected contract unchanged; realized for this Change's scope only; no implemented-whole claim | `52d37bead`: src/delta.ts, physical.ts, adaptive.ts and their tests | DV-A7 codec/adaptive focused PASS 65/65 on Node v24.19.0 (delta 10, physical 20, adaptive 9, logical 26), H02 mutation check observed failing | See [PROOF](./PROOF.md) negatives | [SOURCE-MAP](./SOURCE-MAP.md) |
| Dependency graph | Code authority | No manifest or lock change | None | Source-observed | No legacy/app change | n/a |
| Joint closure and native proof | Design obligations | DV-A7 long-history/resource and joint A5 transferred to DV-E1-04, not passed. | None | NOT RUN | n/a | Design README |
