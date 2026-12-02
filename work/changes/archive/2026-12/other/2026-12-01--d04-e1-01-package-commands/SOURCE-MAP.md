# D04-E1-01 | source map

Baseline `63b593469dcb47fbbb4962308df94767f7e1c618`. [Inspected source and ownership](../../../../open/campaign-scene-authority/SOURCE-MAP.md) establishes actual platform anchors. [Construction](../../../../open/campaign-scene-authority/CONSTRUCTION.md) names planned D04 files and selected algorithms. D04 runtime source is absent at baseline; predecessors none (root) supply their declared postconditions. This Change owns only:

- `packages/domain/campaign-authority/package.json`
- `packages/domain/campaign-authority/tsconfig.json`
- `packages/story-interface/src/narrative-campaign/index.ts`
- `packages/story-interface/package.json`
- `packages/domain/campaign-authority/src/server/index.ts`
- `packages/domain/campaign-authority/src/persistence/index.ts`
- `pnpm-lock.yaml`
- `packages/story-interface/src/narrative-campaign/identity.ts`
- `packages/story-interface/src/narrative-campaign/commands.ts`

Task-specific exact read route:

- `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §1`
- `pnpm-workspace.yaml`
- `packages/foundation/document-versioning/package.json`
- `packages/foundation/document-versioning/tsconfig.json`
- `packages/story-interface/package.json`, `tsconfig.json` (existing explicit export and compiled path)
- `scripts/repo-tools/module-graph.mjs::validateSqlFreeRuntimeClosures,buildSqlClosureAdjacency`
- `packages/domain/campaign-authority/PHYSICAL.md §2`
- `packages/story-interface/src/story-launch.ts`
- `work/designs/open/campaign-scene-authority/specimens/request-codec.mjs`

Do not treat planned file names as existing source at planning revision. Verify joined predecessor symbols before dispatch; preserve unrelated current registry/migration work. Material mismatch returns to planner.
