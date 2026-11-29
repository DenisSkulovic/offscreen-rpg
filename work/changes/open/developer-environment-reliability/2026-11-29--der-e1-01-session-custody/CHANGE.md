# DER-E1-01 | V2 process authority and lifecycle transaction

**Status:** READY; H01 closed in [independent pass 02](../committee/readiness-02.md); not commissioned. **Baseline:** `eb38918dbb42dca0033b8e2a09db34c83188fdcb` (`main`). **Target:** `implementation/developer-environment-reliability` (create only on commission); individual Change branch/worktree. [Group register](../README.md).

**Outcome:** a genuine v2 launch with null registry lease/processIdentity can be observed, used and parked; competing/stale launchers cannot resurrect or overwrite a session or signal a foreign process. Correct A1/A2 and ephemeral rollback finding. Reuse accepted developer environment ownership/tenant contract, not a registry redesign. No new persistent lease, process schema or optional record format; legacy v1 route remains compatible. Source gate only; downstream native process observation in 03. The four tasks are sequential because the authority and its writers form an atomic correctness boundary; splitting into independently exposed Changes would leave incompatible callers.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md) · [EXECUTION](EXECUTION.md).

Coordinator owns bounded task receipts, exact scoped diff, assigned checks, serialized join and normal retirement. No live Docker/Kind/SQL/Temporal/provider operation, registry migration, tenant deletion, release edits, or changes outside write ownership. Injected fixtures only. Canonical documentation and evidence reconciliation belong to acceptance lead at joined tip; do not race the concurrent technical-knowledge renewal. Report any material source drift, unsafe intermediate state or failed required check to planner. No new queue selection.
