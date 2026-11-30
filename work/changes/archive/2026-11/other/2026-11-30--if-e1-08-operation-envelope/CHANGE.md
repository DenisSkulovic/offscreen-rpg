# IF-E1-08 | Atomic operation admission and child reservation

**Status:** Done (source scope). Joint concurrent-open and lost-commit proof is NOT RUN and is not passed. Source commit `3d25bba43` on `change/if-e1-08-operation-envelope`. Readiness remains [readiness-02](../../../../open/inference-foundation/committee/readiness-02.md) at `0501353425e163d59eb8ccdb72a12ced68870c49`. **Baseline:** `e4d5f24bf6ad45602f053cf72a20d4af676d3efc` (`main`), source snapshot f0f842241e17 verified no affected executable drift. **Authority:** [owner ratification](../../../../../designs/open/inference-foundation/OWNER-ACCEPTANCE.md) at `54718c9bf7fd12dec1b4ce768d927915d4f03d19` and [DEFENDED pass 02](../../../../../designs/open/inference-foundation/committee/pass-02.md). **Target:** `implementation/inference-foundation` only on explicit commission; own `change/if-e1-08-operation-envelope` worktree. [Group register](../../../../open/inference-foundation/README.md).

**Outcome:** Single operation envelope and safe per-attempt reservation, no send authority.

**Prerequisites:** 06/07 joined; 03 frozen descriptor, 12 legacy verifier before exposure; no actual paid profile. Verify actual joined source receipts and postconditions; material drift returns to planner. **Shared ownership:** No legacy shared write paths; same financial lock for all new transitions.

**Write ownership:** `packages/commerce/usage-custody/src/accounting.ts`, `admission.ts`, `attempts.ts`, `test/accounting.test.ts`, `test/admission.test.ts`. No unrelated changes.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Serial cards T01 → T02 → T03 → T04; one bounded worker at a time, parent owns integration and exact proof. No provider credential, real network, DB mutation, deployment, native runtime, production activation, queue edits or successor Change commission. Only assigned source checks; do not run broad suites. No paid call even if tests fail. Parent verifies diff and proof, joins isolated branch under current serialized join lock, archives on lifecycle. No readiness or implementation acceptance inferred from this packet.
