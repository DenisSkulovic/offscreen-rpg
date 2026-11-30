# IF-E1-15 | Protected operator authority and recovery composition

**Status:** Proposed; independent readiness pending, not commissioned. **Baseline:** `91735187cc082f2e5a52965d0f813fa6bd6aff33` (`main`); source snapshot f0f842241e17 verified no executable drift. **Authority:** [owner ratification](../../../../designs/open/inference-foundation/OWNER-ACCEPTANCE.md) and [DEFENDED pass 02](../../../../designs/open/inference-foundation/committee/pass-02.md) at `54718c9bf7fd12dec1b4ce768d927915d4f03d19`. **Target:** `implementation/inference-foundation` only on explicit commission, own `change/if-e1-15-operator-custody` worktree.

**Outcome:** Private operator CLI with role-bound custody operations, no activation or public API.

**Prerequisites:** 07/11/12/14 joined; protected target/role/approval contract §1.1. Verify actual joined postconditions, source and resource custody before any future dispatch. No planner-blocked card is eligible. Shared manifest/lockfile, migration and finance owners serialize; no parallel children.

**Proposed write ownership:** `tools/inference-custody/package.json`; `tools/inference-custody/tsconfig.json`; `tools/inference-custody/src/target.ts`; `pnpm-lock.yaml`; `packages/commerce/usage-custody/src/operator.ts`; `packages/commerce/usage-custody/src/index.ts`; `tools/inference-custody/src/cli.ts`; `tools/inference-custody/src/native-evidence.ts`; `packages/ai/inference/src/operator-lookup.ts`; `packages/ai/inference/package.json`; `tools/inference-custody/test/operator.test.mjs`; `packages/commerce/usage-custody/test/operator.test.ts`. No unassigned paths. See [SOURCE-MAP](SOURCE-MAP.md), [TASKS](TASKS.md), [PROOF](PROOF.md) and [OPERATOR-QUALIFICATION-CONSTRUCTION.md](../OPERATOR-QUALIFICATION-CONSTRUCTION.md).

**Dispatch:** T01 → T02 → T03 → T04; selected task none. No implementation/live mutation/provider credential/deployment/queue/paid call or successor authorization. Parent owns branch, joins, focused proof and exact receipts; return material contradiction to planner.

IR-H01 exact ownership: 07 T02 owns full transaction-entry target/OID/role/privilege and method validation in contracts.ts/storage.ts, T03 owns issued grant tuple verification in authority.ts. 15 consumes those exact interfaces and composes authenticated operator methods; no second role checker or grant-issuing authority. [Contract §§1.1–1.2](../OPERATOR-QUALIFICATION-CONSTRUCTION.md#12-transaction-entry-target-and-role-enforcement-ir-h01-if-e1-07t02-owns).
