# D04-E1-16 | source map

Baseline `63b593469dcb47fbbb4962308df94767f7e1c618`. [Inspected source and ownership](../../../../open/campaign-scene-authority/SOURCE-MAP.md) establishes actual platform anchors. [Construction](../../../../open/campaign-scene-authority/CONSTRUCTION.md) names planned D04 files and selected algorithms. D04 runtime source is absent at baseline; predecessors D04-E1-05, D04-E1-15 supply their declared postconditions. This Change owns only:

- `packages/domain/campaign-authority/test/native/target.mjs`
- `packages/domain/campaign-authority/test/native/database.mjs`
- `packages/domain/campaign-authority/test/native/run.mjs`
- `packages/domain/campaign-authority/test/native/faults.mjs`
- `packages/domain/campaign-authority/test/native/child.mjs`
- `packages/domain/campaign-authority/test/native/faults.test.mjs`

Task-specific exact read route:

- `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §6`
- `packages/db/src/config.ts`
- `packages/db/package.json`
- `packages/domain/campaign-authority/QUALIFICATION.md §5`
- `packages/db/src/migrate.ts`
- `packages/domain/campaign-authority/FIXTURE.md §3`
- `packages/domain/campaign-authority/test/native/target.mjs`
- `packages/db/test/database.integration.ts`
- `packages/db/src/transaction/attempt.ts`
- `packages/domain/campaign-authority/test/fixture/origin.ts`

- CONSTRUCTION §§6.1–6.3; actual `packages/db/src/migrations/{journal,applied-ledger,runner}.ts`, `packages/story-persistence/src/stories.ts`, `packages/db/test/wr05s-scene-checkpoint-schema.integration.ts`, `packages/db/src/connection/admission.ts`; `test/native/faults.test.mjs` (new offline test owner).

Do not treat planned file names as existing source at planning revision. Verify joined predecessor symbols before dispatch; preserve unrelated current registry/migration work. Material mismatch returns to planner.
