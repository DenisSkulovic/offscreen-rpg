# IF-E1-10 | Exclusive generation claim and atomic settlement

**Status:** In construction on `change/if-e1-10-settlement-claims`. Predecessor IF-E1-09 is joined at `bf3eaee9910aff0cdf3cc3056e0caa7e9c726b73`. T01 and T02 source exist. T03 fixture suite is not green, so this Change is not accepted and not joined. Prior readiness: READY (dependency-gated) per [readiness-02](../committee/readiness-02.md) at `0501353425e163d59eb8ccdb72a12ced68870c49`. **Baseline:** `e4d5f24bf6ad45602f053cf72a20d4af676d3efc` (`main`), source snapshot f0f842241e17 verified no affected executable drift. **Authority:** [owner ratification](../../../../designs/open/inference-foundation/OWNER-ACCEPTANCE.md) at `54718c9bf7fd12dec1b4ce768d927915d4f03d19` and [DEFENDED pass 02](../../../../designs/open/inference-foundation/committee/pass-02.md). **Target:** `implementation/inference-foundation` only on explicit commission; own `change/if-e1-10-settlement-claims` worktree. [Group register](../README.md).

**Outcome:** First durable receipt ownership, one actual expense, known-invalid and unknown outcomes protected.

**Prerequisites:** 09 joined; 05 normalized receipt ABI fixed (no dependency on provider implementation in custody). Verify actual joined source receipts and postconditions; material drift returns to planner. **Shared ownership:** Same transaction/lock; no split money/window writes.

**Write ownership:** `packages/commerce/usage-custody/src/generation-claims.ts`, `settlement.ts`, `test/settlement.test.ts`, `test/generation-claims.test.ts`. No unrelated changes.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Serial cards T01 → T02 → T03; one bounded worker at a time, parent owns integration and exact proof. No provider credential, real network, DB mutation, deployment, native runtime, production activation, queue edits or successor Change commission. Only assigned source checks; do not run broad suites. No paid call even if tests fail. Parent verifies diff and proof, joins isolated branch under current serialized join lock, archives on lifecycle. No readiness or implementation acceptance inferred from this packet.
