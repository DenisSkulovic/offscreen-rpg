# DER-E1-04 | Immutable union tag custody and startup cache diagnostics

**Status:** READY; H04 closed in [independent pass 02](../committee/readiness-02.md); not commissioned. **Baseline:** `eb38918dbb42dca0033b8e2a09db34c83188fdcb` (`main`). **Target:** `implementation/developer-environment-reliability` (create only on commission); individual Change branch/worktree. [Group register](../README.md).

**Outcome:** no overwrite of an existing conflicting canonical union tag, no stale fingerprint hit after waiting for lock, clear independent ordinary/agent build vs distribution vs alias timings and counts. Independent of 01–03 source. This is deliberately not yet physical context isolation: preserves current Dockerfile, graph, tags and file hash semantics. Fixes two existing shell fixture failures if caused by stale fake contract; never waive actual behavior. No change to Kind loader, agent receipt schema or shared lifecycle. Evidence from 04 supports subsequent latency optimization without delaying Worker recovery.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md) · [EXECUTION](EXECUTION.md).

Coordinator owns bounded task receipts, exact scoped diff, assigned checks, serialized join and normal retirement. No live Docker/Kind/SQL/Temporal/provider operation, registry migration, tenant deletion, release edits, or changes outside write ownership. Injected fixtures only. Canonical documentation and evidence reconciliation belong to acceptance lead at joined tip; do not race the concurrent technical-knowledge renewal. Report any material source drift, unsafe intermediate state or failed required check to planner. No new queue selection.
