# D04-E1-13 | source map

Baseline `63b593469dcb47fbbb4962308df94767f7e1c618`. [Inspected source and ownership](../../../../open/campaign-scene-authority/SOURCE-MAP.md) establishes actual platform anchors. [Construction](../../../../open/campaign-scene-authority/CONSTRUCTION.md) names planned D04 files and selected algorithms. D04 runtime source is absent at baseline; predecessors D04-E1-09, D04-E1-10, D04-E1-12 supply their declared postconditions. This Change owns only:

- `packages/domain/campaign-authority/test/fixture/recovery.ts`
- `packages/domain/campaign-authority/src/server/recovery.ts`
- `packages/domain/campaign-authority/src/server/opening-driver.ts`
- `packages/domain/campaign-authority/src/server/publication.ts`

Task-specific exact read route:

- `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §4`
- `packages/domain/campaign-authority/CUSTODY.md §4.4`
- `packages/domain/campaign-authority/test/fixture/origin.ts`
- `packages/domain/campaign-authority/test/fixture/schema.ts`
- `packages/domain/campaign-authority/test/fixture/recovery.ts`
- `packages/domain/campaign-authority/src/server/transactions.ts`
- `packages/domain/campaign-authority/CUSTODY.md §4.1–4.4`
- `packages/domain/campaign-authority/PHYSICAL.md §§3–4`
- `packages/domain/campaign-authority/test/fixture/adoption.ts`

- CONSTRUCTION §4.1; `server/result.ts::preparePublicationLocked` (read/import only, joined 12), CUSTODY §4.1/4.4, `server/recovery.ts::prepareRecoveryPublication`, `server/opening-driver.ts::admitOpeningRecovery`; explicit private wrapper and capability state; no result.ts edits.

Do not treat planned file names as existing source at planning revision. Verify joined predecessor symbols before dispatch; preserve unrelated current registry/migration work. Material mismatch returns to planner.
