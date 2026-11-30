# IF-E1-11 | Explicit fenced abandoned closure and reconciliation

**Status:** Done (source scope). Joint SQL race and native terminal proof is NOT RUN and is not passed. Source commit `f246677c4` on `change/if-e1-11-custody-recovery`. Operator factory stays with IF-E1-15. Prior readiness: READY (dependency-gated) per [readiness-02](../../../../open/inference-foundation/committee/readiness-02.md) at `0501353425e163d59eb8ccdb72a12ced68870c49`. **Baseline:** `e4d5f24bf6ad45602f053cf72a20d4af676d3efc` (`main`), source snapshot f0f842241e17 verified no affected executable drift. **Authority:** [owner ratification](../../../../../designs/open/inference-foundation/OWNER-ACCEPTANCE.md) at `54718c9bf7fd12dec1b4ce768d927915d4f03d19` and [DEFENDED pass 02](../../../../../designs/open/inference-foundation/committee/pass-02.md). **Target:** `implementation/inference-foundation` only on explicit commission; own `change/if-e1-11-custody-recovery` worktree. [Group register](../../../../open/inference-foundation/README.md).

**Outcome:** Bounded recovery of proven-unused envelope without releasing ambiguous spend.

**Prerequisites:** 10 joined (exclusive claim + settlement); 09 permit state; protected authority contract in 15 before use. Verify actual joined source receipts and postconditions; material drift returns to planner. **Shared ownership:** No live recovery, no scheduler; role mapping must be established before protected operator use.

**Write ownership:** `packages/commerce/usage-custody/src/recovery.ts`, `src/index.ts`, `test/recovery.test.ts`. No unrelated changes.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Serial cards T01 → T02 → T03; one bounded worker at a time, parent owns integration and exact proof. No provider credential, real network, DB mutation, deployment, native runtime, production activation, queue edits or successor Change commission. Only assigned source checks; do not run broad suites. No paid call even if tests fail. Parent verifies diff and proof, joins isolated branch under current serialized join lock, archives on lifecycle. No readiness or implementation acceptance inferred from this packet.
