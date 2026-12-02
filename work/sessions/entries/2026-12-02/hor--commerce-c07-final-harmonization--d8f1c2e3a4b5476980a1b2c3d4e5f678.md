# HOR-C07 | Final Commerce harmonization

**When:** 2026-12-02  
**Baseline:** `4cb1ba251e220c7ea039f61163c319d734fe56d6`  
**Authority:** owner HOR direct-main exception  
**Scope:** advisory-lock deduplication, policy import normalization, README/runLocked and accounting lifecycle restoration, quoted unit-test glob; no SQL, transaction or financial semantic changes.

## Integrated

- `legacy-cutover.ts` imports shared `CUSTODY_ADVISORY_LOCK_KEY` from `persistence/storage.ts` (same `714_092_631` value; acquisition remains inside `planLegacyCutover`).
- `dispatch-authority-policy.ts` relative import normalized to `./usage-policy.js`.
- Constant-false entitlement sentinels **retained** (`fundingBalanceIsNotDispatchEntitlement`, `capturedUsagePolicySnapshotIsNotDispatchEntitlement`): executable consumers in `packages/story-engine/src/storyteller/dispatch-authority-policy.test.ts` and `tools/api-integration/legacy-engine-tests/obs00-b-current-authority-contract.test.mjs`.
- Custody README: `runLocked` sequence corrected (method authorization → read committed → `SET LOCAL search_path` → advisory lock → protected-session verification → callback → commit); accounting lifecycle section restored with current `accounting/` paths.
- Custody `package.json` `test` script quotes recursive glob for consistent Node discovery (15 unit files).
- Commerce README script table notes quoted custody glob.

## Package trees (`src/`)

**Usage custody (34 modules):** `accounting/` (2), `authority/` (3), `execution/` (5), `settlement/` (5), `history/` (5), `persistence/` (3), `schema/` (4), plus `contracts.ts`, `encoding.ts`, `index.ts`, `operator.ts`, `result.ts`, `runtime-factory.ts`.

**Usage policy (7 modules):** `budget/` (3), `budget-policy.ts`, `dispatch-authority-policy.ts`, `usage-policy-resolution.ts`, `usage-policy.ts`.

## Verification

| Gate | Result |
| --- | --- |
| `@offscreen/usage-custody` build + typecheck | PASS |
| `@offscreen/usage-policy` build + typecheck | PASS |
| `@offscreen/usage-policy` unit suite | **37/37** PASS |
| `@offscreen/usage-custody` unit suite (`'dist/test/unit/**/*.test.js'`, 15 files) | **337/337** PASS |
| `@offscreen/usage-custody` `test:integration` | **NOT RUN** (`@offscreen/temporal-runtime` build failure: missing `@temporalio/*` and local `node_modules`) |
| `tools/verification/.../qualify.test.mjs` | **NOT RUN** (`Cannot find module 'drizzle-orm'` at suite load) |
| `git diff --check` | clean |

## Residual obligations

- Restore workspace install / `temporal-runtime` dependency closure before integration and offline inference qualification harness.
- Stale historical path references in `work/changes/open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md` (pre-topology `dist/src/legacy-cutover.js`, flat `authority.js`) unchanged—out of Commerce README / verification-tooling repair scope.

## Publication

Published SHA: pending push (recorded in terminal receipt after `origin/main` equality check).