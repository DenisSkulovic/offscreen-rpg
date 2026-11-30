# IF-E1-13 | Versioned typed Workflow-safe recipe

**Status:** Done (source scope). Joint native Temporal, SDK equality and funded proof is NOT RUN and is not passed. Source commit `92868bca5` on `change/if-e1-13-typed-core`. Readiness remains [readiness-02](../../../../open/inference-foundation/committee/readiness-02.md) at `0501353425e163d59eb8ccdb72a12ced68870c49`. **Baseline:** `5d2e36946ad2e9237a445d86e64c5d41bd7d001c` (`main`), source snapshot f0f842241e17 verified no affected executable drift. **Authority:** [owner ratification](../../../../../designs/open/inference-foundation/OWNER-ACCEPTANCE.md) at `54718c9bf7fd12dec1b4ce768d927915d4f03d19` and [DEFENDED pass 02](../../../../../designs/open/inference-foundation/committee/pass-02.md). **Target:** `implementation/inference-foundation` only on explicit commission; own `change/if-e1-13-typed-core` worktree. [Group register](../../../../open/inference-foundation/README.md).

**Outcome:** New bounded typed recipe path beside unchanged MissionV1; no Node imports.

**Prerequisites:** none (shared fixture equality with 04 checked in 16). Verify actual joined source receipts and postconditions; material drift returns to planner. **Shared ownership:** Core root/workflow export writes; independent of Node packages; preserve existing closure.

**Write ownership:** `packages/ai/agent-core/src/missions/typed-contracts.ts`, `src/index.ts`, `src/workflow.ts`, `src/tools/typed-read.ts`, `src/runtime/execute-typed.ts`, `src/loop/generate-typed.ts`, `test/typed-contracts.test.mjs`. No unrelated changes.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Serial cards T01 → T02 → T03; one bounded worker at a time, parent owns integration and exact proof. No provider credential, real network, DB mutation, deployment, native runtime, production activation, queue edits or successor Change commission. Only assigned source checks; do not run broad suites. No paid call even if tests fail. Parent verifies diff and proof, joins isolated branch under current serialized join lock, archives on lifecycle. No readiness or implementation acceptance inferred from this packet.
