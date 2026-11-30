# IF-E1-14 | Integrate exact guarded V4 model and plugin

**Status:** READY (dependency-gated) per [readiness-02](../committee/readiness-02.md) at `0501353425e163d59eb8ccdb72a12ced68870c49`; verify exact predecessor/source postconditions and shared-path serialization before dispatch; not commissioned. **Baseline:** `91735187cc082f2e5a52965d0f813fa6bd6aff33` (`main`); source snapshot f0f842241e17 verified no executable drift. **Authority:** [owner ratification](../../../../designs/open/inference-foundation/OWNER-ACCEPTANCE.md) and [DEFENDED pass 02](../../../../designs/open/inference-foundation/committee/pass-02.md) at `54718c9bf7fd12dec1b4ce768d927915d4f03d19`. **Target:** `implementation/inference-foundation` only on explicit commission, own `change/if-e1-14-guarded-model` worktree.

**Outcome:** Actual guarded SDK model using custody port, no raw provider export or existing Worker changes.

**Prerequisites:** 04/05/09/10/11/13 joined; ABI synchronization and lockfile serialized. Verify actual joined postconditions, source and resource custody before any future dispatch. No planner-blocked card is eligible. Shared manifest/lockfile, migration and finance owners serialize; no parallel children.

**Proposed write ownership:** `packages/ai/inference/package.json`; `packages/ai/inference/src/guard-contract.ts`; `pnpm-lock.yaml`; `packages/ai/inference/src/activity-binding.ts`; `packages/ai/inference/src/guarded-model.ts`; `packages/ai/inference/src/plugin.ts`; `packages/ai/inference/src/index.ts`; `packages/ai/inference/test/guarded-model.test.mjs`; `packages/ai/inference/test/plugin.test.mjs`. No unassigned paths. See [SOURCE-MAP](SOURCE-MAP.md), [TASKS](TASKS.md), [PROOF](PROOF.md) and [GUARD-CONSTRUCTION.md](../GUARD-CONSTRUCTION.md).

**Dispatch:** T01 → T02 → T03 → T04; selected task none. No implementation/live mutation/provider credential/deployment/queue/paid call or successor authorization. Parent owns branch, joins, focused proof and exact receipts; return material contradiction to planner.
