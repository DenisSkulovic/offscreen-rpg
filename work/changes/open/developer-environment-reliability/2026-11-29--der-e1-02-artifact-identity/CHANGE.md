# DER-E1-02 | Admitted immutable Worker artifact and exec identity

**Status:** COMMISSIONED 2026-11-29 on `change/der-e1-02-artifact-identity`; READY (dependency-gated on 01, satisfied at `ed6333a1a`); retained in [independent pass 02](../committee/readiness-02.md). **Baseline:** `eb38918dbb42dca0033b8e2a09db34c83188fdcb` (`main`). **Target:** `implementation/developer-environment-reliability` (create only on commission); individual Change branch/worktree. [Group register](../README.md).

**Outcome:** prove the image that is actually admitted and executed, not a separately compiled host bundle. Close A4/A5 at artifact/readiness/exec boundaries. Depends on 01's exact session incarnation contract; 03 owns subsequent evidence measurement. Preserve existing record/binding schema, strict all-node loader and optional rollout lifecycle. No new bundle build in receipt verification. Existing ordinary/release image behavior unchanged. Receipt composition validation uses actual image bytes and installed dependency graph; no provider call.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md) · [EXECUTION](EXECUTION.md).

Coordinator owns bounded task receipts, exact scoped diff, assigned checks, serialized join and normal retirement. No live Docker/Kind/SQL/Temporal/provider operation, registry migration, tenant deletion, release edits, or changes outside write ownership. Injected fixtures only. Canonical documentation and evidence reconciliation belong to acceptance lead at joined tip; do not race the concurrent technical-knowledge renewal. Report any material source drift, unsafe intermediate state or failed required check to planner. No new queue selection.
