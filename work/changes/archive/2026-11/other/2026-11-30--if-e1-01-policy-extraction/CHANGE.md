# IF-E1-01 | Move pure policy resolution without behavior change

**Status:** Done (source scope). Joint SQL, native and funded proof is NOT RUN and is not passed. Source commit `d8745ad3745d0e17aac18abc54e0b9ab94506333` on `change/if-e1-01-policy-extraction`, from main `7107171058de7bc4d02c204d2d2631f3ed83a875`. Readiness remains [readiness-02](../../../../open/inference-foundation/committee/readiness-02.md) at `0501353425e163d59eb8ccdb72a12ced68870c49`. **Baseline:** `5d2e36946ad2e9237a445d86e64c5d41bd7d001c` (`main`), source snapshot f0f842241e17 verified no affected executable drift. **Authority:** [owner ratification](../../../../../designs/open/inference-foundation/OWNER-ACCEPTANCE.md) at `54718c9bf7fd12dec1b4ce768d927915d4f03d19` and [DEFENDED pass 02](../../../../../designs/open/inference-foundation/committee/pass-02.md). **Target:** `implementation/inference-foundation` only on explicit commission; own `change/if-e1-01-policy-extraction` worktree. [Group register](../../../../open/inference-foundation/README.md).

**Outcome:** One pure implementation and identical legacy export behavior.

**Prerequisites:** none. Verify actual joined source receipts and postconditions; material drift returns to planner. **Shared ownership:** `packages/usage-policy/package.json` (exports only); serialize manifest edits.

**Write ownership:** `packages/usage-policy/src/usage-policy-resolution.ts`, `packages/usage-policy/package.json`, `packages/usage-policy/test/usage-policy-resolution.test.ts`, `packages/story-engine/src/storyteller/usage-policy-resolution.ts`. No unrelated changes.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Serial cards T01 → T02; one bounded worker at a time, parent owns integration and exact proof. No provider credential, real network, DB mutation, deployment, native runtime, production activation, queue edits or successor Change commission. Only assigned source checks; do not run broad suites. No paid call even if tests fail. Parent verifies diff and proof, joins isolated branch under current serialized join lock, archives on lifecycle. No readiness or implementation acceptance inferred from this packet.
