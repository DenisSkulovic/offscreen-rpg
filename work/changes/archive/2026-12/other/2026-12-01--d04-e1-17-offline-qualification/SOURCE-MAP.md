# D04-E1-17 | source map

Baseline `63b593469dcb47fbbb4962308df94767f7e1c618`. [Inspected source and ownership](../../../../open/campaign-scene-authority/SOURCE-MAP.md) establishes actual platform anchors. [Construction](../../../../open/campaign-scene-authority/CONSTRUCTION.md) names planned D04 files and selected algorithms. D04 runtime source is absent at baseline; predecessors D04-E1-05, D04-E1-15 supply their declared postconditions. This Change owns only:

<!-- commands/receipts/scene tests are 02-owned read/run inputs, not 17 writes. -->
- `packages/domain/campaign-authority/test/codec.test.mjs`
- `packages/domain/campaign-authority/test/fixture-contract.test.mjs`
- `packages/domain/campaign-authority/test/isolation.test.mjs`

Task-specific exact read route (read/run the 02-owned commands.test.mjs, receipts.test.mjs and scene.test.mjs; verify portable isolation predicates in existing isolation.test.mjs before extending it):

- `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §6`
- `packages/domain/campaign-authority/PHYSICAL.md §§2,5`
- `packages/domain/campaign-authority/PLAYER-SEAM.md §§2–3`
- `work/designs/open/campaign-scene-authority/specimens/request-codec.mjs`
- `work/designs/open/campaign-scene-authority/specimens/player-seam.mjs`
- `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §§1,6`
- `packages/domain/campaign-authority/FIXTURE.md §§2–3`
- `packages/domain/campaign-authority/CUSTODY.md §4.2–4.4`
- `tools/db-migrations/test/schema-registry-identity.test.ts`
- `packages/story-interface/src/narrative-campaign/index.ts` (01/02 joined compiled export); `packages/story-interface/package.json`; `apps/web/package.json` (existing Vite and story-interface)
- `scripts/repo-tools/module-graph.mjs::buildModuleGraph,validateSqlFreeRuntimeClosures`; `module-graph.test.mjs` (existing negative pattern); group PROOF §1

Do not treat planned file names as existing source at planning revision. Verify joined predecessor symbols before dispatch; preserve unrelated current registry/migration work. Material mismatch returns to planner.
