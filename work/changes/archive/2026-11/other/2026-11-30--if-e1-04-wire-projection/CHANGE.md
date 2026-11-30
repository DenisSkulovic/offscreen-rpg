# IF-E1-04 | Project exact SDK request to immutable provider bytes

**Status:** Done (source scope). Joint SDK option equality and real HTTP proof is NOT RUN and is not passed. Source commit `0499e12bb` on `change/if-e1-04-wire-projection`. Readiness remains [readiness-02](../../../../open/inference-foundation/committee/readiness-02.md) at `0501353425e163d59eb8ccdb72a12ced68870c49`. **Baseline:** `5d2e36946ad2e9237a445d86e64c5d41bd7d001c` (`main`), source snapshot f0f842241e17 verified no affected executable drift. **Authority:** [owner ratification](../../../../../designs/open/inference-foundation/OWNER-ACCEPTANCE.md) at `54718c9bf7fd12dec1b4ce768d927915d4f03d19` and [DEFENDED pass 02](../../../../../designs/open/inference-foundation/committee/pass-02.md). **Target:** `implementation/inference-foundation` only on explicit commission; own `change/if-e1-04-wire-projection` worktree. [Group register](../../../../open/inference-foundation/README.md).

**Outcome:** Strict phase-aware text/tool/schema projection with immutable body hash; no transport.

**Prerequisites:** 03 joined (route descriptor and bounds). Verify actual joined source receipts and postconditions; material drift returns to planner. **Shared ownership:** No shared writes with 02/13; 03 manifest must already exist.

**Write ownership:** `packages/ai/inference/src/canonical-json.ts`, `recipe-contract.ts`, `wire.ts`, `test/wire.test.mjs`. No unrelated changes.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Serial cards T01 → T02 → T03; one bounded worker at a time, parent owns integration and exact proof. No provider credential, real network, DB mutation, deployment, native runtime, production activation, queue edits or successor Change commission. Only assigned source checks; do not run broad suites. No paid call even if tests fail. Parent verifies diff and proof, joins isolated branch under current serialized join lock, archives on lifecycle. No readiness or implementation acceptance inferred from this packet.
