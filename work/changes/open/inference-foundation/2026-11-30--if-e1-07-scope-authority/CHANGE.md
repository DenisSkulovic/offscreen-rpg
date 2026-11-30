# IF-E1-07 | Resolve and publish independent scope policies

**Status:** Proposed; independent readiness pending, not commissioned. **Baseline:** `e4d5f24bf6ad45602f053cf72a20d4af676d3efc` (`main`), source snapshot f0f842241e17 verified no affected executable drift. **Authority:** [owner ratification](../../../../designs/open/inference-foundation/OWNER-ACCEPTANCE.md) at `54718c9bf7fd12dec1b4ce768d927915d4f03d19` and [DEFENDED pass 02](../../../../designs/open/inference-foundation/committee/pass-02.md). **Target:** `implementation/inference-foundation` only on explicit commission; own `change/if-e1-07-scope-authority` worktree. [Group register](../README.md).

**Outcome:** Locked exact grant/route/scope vector and deterministic history projection; protected publication only, no paid activation.

**Prerequisites:** 01/02/06 joined; 03 route descriptor contract frozen (no dependency on inference package). Verify actual joined source receipts and postconditions; material drift returns to planner. **Shared ownership:** usage-policy manifest serialized; scope/authority code consumed by 08–12.

**Write ownership:** `packages/usage-policy/src/dispatch-authority-policy.ts`, manifest, `packages/story-engine/src/storyteller/dispatch-authority-policy.ts`, `packages/commerce/usage-custody/src/contracts.ts`, `encoding.ts`, `storage.ts`, `authority.ts`, `scope-policies.ts`, `history.ts`, `test/authority.test.ts`, `test/history.test.ts`. No unrelated changes.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Serial cards T01 → T02 → T03 → T04 → T05; one bounded worker at a time, parent owns integration and exact proof. No provider credential, real network, DB mutation, deployment, native runtime, production activation, queue edits or successor Change commission. Only assigned source checks; do not run broad suites. No paid call even if tests fail. Parent verifies diff and proof, joins isolated branch under current serialized join lock, archives on lifecycle. No readiness or implementation acceptance inferred from this packet.

IR-H01 exact ownership: 07 T02 owns full transaction-entry target/OID/role/privilege and method validation in contracts.ts/storage.ts, T03 owns issued grant tuple verification in authority.ts. 15 consumes those exact interfaces and composes authenticated operator methods; no second role checker or grant-issuing authority. [Contract §§1.1–1.2](../OPERATOR-QUALIFICATION-CONSTRUCTION.md#12-transaction-entry-target-and-role-enforcement-ir-h01-if-e1-07t02-owns).
