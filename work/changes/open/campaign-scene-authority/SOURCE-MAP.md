# D04 E1 | actual source baseline and planned ownership

Inspected main `63b593469dcb47fbbb4962308df94767f7e1c618`; ratified `d393d956244753659401d019780fb7005a36d4c4`; Pass 03 persisted. No D04 runtime package/Change group at this baseline. These paths and symbols were inspected for the stated constraints; the D04 runtime names in CONSTRUCTION and task cards are selected additions, not existing implementations. At dispatch verify exact predecessor postconditions, actual target HEAD and current governing rules; stop on incompatible semantics, preserve additive unrelated registry/lockfile work. D06 implementation branch is a pattern reference only, never a dependency.

| Actual source / symbol | Constraint and selected use |
| --- | --- |
| `pnpm-workspace.yaml` packages glob; `packages/foundation/document-versioning/package.json` and `tsconfig.json`; `packages/config/typescript/base.json` | Existing domain glob, strict NodeNext/declarations pattern, noUncheckedIndexedAccess/exactOptionalPropertyTypes; D04 private package, exact subpath exports, no host wiring. |
| `packages/story-interface/src/story-launch.ts` | Existing full 24000 JS code-unit contract and distinct legacy root hash/sorted-key LF codec; preserve input capacity, do not alias legacy identity. |
| `packages/storyteller/src/narrative-v1/contracts.ts` | Actual D05 title/paragraph/offer bounds and separate 16KiB premise limitation; component checks the selected intersection, no D05 dependency or lower player cap. |
| `packages/identity-persistence/src/auth.ts::user` | Text PK, name/email required, no disabled flag; synthetic real users and independent fixture permission rows, FK restrict. |
| `packages/db/src/database.ts::createDatabase`; `transaction/types.ts::Transaction` | Existing managed DB callback, exact Drizzle tx. No new raw application pool or nested transaction. |
| `packages/db/src/transaction/policy.ts`; `validate-policy.ts`; `execute.ts`; `attempt.ts`; `errors.ts` | RC/RR/no retry, positive bounded deadlines, final pre-COMMIT budget and classification/discard; no generic constraint replay or inferred failed COMMIT. |
| `packages/db/src/index.ts`; `transaction/concurrency.ts::expectOneAffected` | Existing typed public DB exports and affected row count. |
| `packages/outbox/src/enqueue.ts::enqueue`; `schema.ts`; `apps/worker/src/outbox/relay.ts` | Exact same transaction notice; relay filters claimed topics, no D04 mounted consumer. |
| `tools/db-migrations/src/registry/index.ts`, `story.ts`; `package.json`; `drizzle.config.ts` | Existing partition registry and generator. Add three permanent tables, no fixture. |
| `tools/db-migrations/test/schema-registry-identity.test.ts` | Explicit root/partition arrays including negative arrays; preserve frozen baseline hash, add partition expectations. |
| `packages/db/migrations/meta/_journal.json`; `tools/db-migrations/scripts/check-history.mjs`, `check-schema.mjs`, `review-change.mjs` | Terminal index 24 at inspected baseline only. Next actual migration at serialized generation, preserve prefix and unrelated partitions. |
| `packages/db/src/config.ts`, `migrate.ts`; `packages/db/package.json` | Explicit config, managed connection limits, actual applyMigrations, pg 8.23.0. Test-only guard uses dedicated disposable target; no live migration now. |
| `packages/db/test/database.integration.ts::createSettlementRuntime`; `managed-transaction.test.ts`; `transaction-concurrency.test.ts` | Existing real PG PoolClient Proxy and managed error evidence; test-local one-shot COMMIT interception, actual barriers, no production injection switch. |
| `packages/db/src/telemetry/types.ts` | Fixed registered operation normalization; use existing safe classification, no payload logging or telemetry taxonomy expansion. |
| `docs/technical/engine/authority-and-transitions.md`; `docs/product/experience/play-and-decisions.md` | Promote selected narrative profile without weakening broader simulation, legacy routes, player privacy or history. |

D06 precedent inspected separately at `1e742050dc2afe564280194bf3244c038425f91c`: package manifest subpath structure and `packages/domain/story-execution/src/persistence/columns.ts` C-collation type. Not main runtime dependency. No imports from D01/D02/D03/D05/D06 or host packages in selected D04. Actual join contracts remain held; future drift may require targeted re-review.
