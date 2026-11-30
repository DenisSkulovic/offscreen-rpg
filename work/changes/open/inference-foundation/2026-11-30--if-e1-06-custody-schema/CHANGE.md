# IF-E1-06 | Add generic custody schema and migration registry

**Status:** Proposed draft; shared integration freeze and planner simulation pending, not commissioned. **Baseline:** `e4d5f24bf6ad45602f053cf72a20d4af676d3efc` (`main`), source snapshot f0f842241e17 verified no affected executable drift. **Authority:** [owner ratification](../../../../designs/open/inference-foundation/OWNER-ACCEPTANCE.md) at `54718c9bf7fd12dec1b4ce768d927915d4f03d19` and [DEFENDED pass 02](../../../../designs/open/inference-foundation/committee/pass-02.md). **Target:** `implementation/inference-foundation` only on explicit commission; own `change/if-e1-06-custody-schema` worktree. [Group register](../README.md).

**Outcome:** Nine exact new tables and disabled singleton with additive migration; no runtime dispatch or activation.

**Prerequisites:** 02 joined; serialized migration/lockfile ownership, verify actual current journal. Verify actual joined source receipts and postconditions; material drift returns to planner. **Shared ownership:** One migration/lockfile writer, reconcile D01/D04 and actual journal; no shared legacy schema writes.

**Write ownership:** `packages/commerce/usage-custody/package.json`, `tsconfig.json`, `src/index.ts`, `src/schema/{authority,operations,allocations,index}.ts`, `test/schema.test.ts`, `tools/db-migrations/src/registry/inference.ts`, `tools/db-migrations/src/registry/index.ts`, migration manifest, next new migration and snapshot/journal entry, `pnpm-lock.yaml`. No unrelated changes.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Serial cards T01 → T02 → T03 → T04; one bounded worker at a time, parent owns integration and exact proof. No provider credential, real network, DB mutation, deployment, native runtime, production activation, queue edits or successor Change commission. Only assigned source checks; do not run broad suites. No paid call even if tests fail. Parent verifies diff and proof, joins isolated branch under current serialized join lock, archives on lifecycle. No readiness or implementation acceptance inferred from this packet.
