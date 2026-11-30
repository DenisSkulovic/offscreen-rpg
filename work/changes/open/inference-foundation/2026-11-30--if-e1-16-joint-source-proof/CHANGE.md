# IF-E1-16 | Joint source closure and maintained provider-free proof fixtures

**Status:** Proposed; independent readiness pending, not commissioned. **Baseline:** `91735187cc082f2e5a52965d0f813fa6bd6aff33` (`main`); source snapshot f0f842241e17 verified no executable drift. **Authority:** [owner ratification](../../../../designs/open/inference-foundation/OWNER-ACCEPTANCE.md) and [DEFENDED pass 02](../../../../designs/open/inference-foundation/committee/pass-02.md) at `54718c9bf7fd12dec1b4ce768d927915d4f03d19`. **Target:** `implementation/inference-foundation` only on explicit commission, own `change/if-e1-16-joint-source-proof` worktree.

**Outcome:** Joined source proof and executable disposable SQL/native fixtures; live proof separately authorized.

**Prerequisites:** 01–15 joined; disposable runner and seed contract §4. Verify actual joined postconditions, source and resource custody before any future dispatch. No planner-blocked card is eligible. Shared manifest/lockfile, migration and finance owners serialize; no parallel children.

**Proposed write ownership:** `packages/ai/inference/test/contract-closure.test.mjs`; `tools/verification/suites/packages/inference/fixture-db.mjs`; `tools/verification/suites/packages/inference/sql-cases.mjs`; `packages/ai/inference/test/native/typed-inference.workflow.ts`; `tools/verification/suites/packages/inference/native-cases.mjs`; `packages/ai/inference/package.json`; `tools/verification/package.json`; `pnpm-lock.yaml`; `tools/verification/suites/packages/inference/qualify.mjs`; `tools/verification/suites/packages/inference/qualify.test.mjs`; `work/changes/open/inference-foundation/2026-11-30--if-e1-16-joint-source-proof/PROOF.md`. No unassigned paths. See [SOURCE-MAP](SOURCE-MAP.md), [TASKS](TASKS.md), [PROOF](PROOF.md) and [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../OPERATOR-QUALIFICATION-CONSTRUCTION.md).

**Dispatch:** T01 → T02 → T03 → T04; selected task none. No implementation/live mutation/provider credential/deployment/queue/paid call or successor authorization. Parent owns branch, joins, focused proof and exact receipts; return material contradiction to planner.
