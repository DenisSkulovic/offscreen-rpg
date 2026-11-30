# IF-E1-09 | Commit exact one-use dispatch permission

**Status:** Done (source scope). Joint SQL race and funded proof is NOT RUN and is not passed. Source commit `2eebe65f6` on `change/if-e1-09-dispatch-permit`. Readiness remains [readiness-02](../../../../open/inference-foundation/committee/readiness-02.md) at `0501353425e163d59eb8ccdb72a12ced68870c49`. **Baseline:** `e4d5f24bf6ad45602f053cf72a20d4af676d3efc` (`main`), source snapshot f0f842241e17 verified no affected executable drift. **Authority:** [owner ratification](../../../../../designs/open/inference-foundation/OWNER-ACCEPTANCE.md) at `54718c9bf7fd12dec1b4ce768d927915d4f03d19` and [DEFENDED pass 02](../../../../../designs/open/inference-foundation/committee/pass-02.md). **Target:** `implementation/inference-foundation` only on explicit commission; own `change/if-e1-09-dispatch-permit` worktree. [Group register](../../../../open/inference-foundation/README.md).

**Outcome:** Durable dispatch CAS and nonserializable one-use permission only on confirmed commit.

**Prerequisites:** 08 joined (branded reservation and immutable phase/attempt identity). Verify actual joined source receipts and postconditions; material drift returns to planner. **Shared ownership:** No shared file collision except dependency-owned reservation helpers; 08 and 09 exact private ABI must agree.

**Write ownership:** `packages/commerce/usage-custody/src/dispatch.ts`, `permits.ts`, `test/dispatch.test.ts`. No unrelated changes.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Serial cards T01 → T02 → T03; one bounded worker at a time, parent owns integration and exact proof. No provider credential, real network, DB mutation, deployment, native runtime, production activation, queue edits or successor Change commission. Only assigned source checks; do not run broad suites. No paid call even if tests fail. Parent verifies diff and proof, joins isolated branch under current serialized join lock, archives on lifecycle. No readiness or implementation acceptance inferred from this packet.
