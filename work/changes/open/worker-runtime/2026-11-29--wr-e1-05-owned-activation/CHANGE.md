# WR-E1-05 | Owned activation, status and parking

**Standing:** PLANNER-BLOCKED H03/H04 per [review 01](../READINESS-REVIEW-01.md); coordinated packet correction delivered for targeted re-review, not independently cleared; not commissioned. **Base:** main `38b4a2da9d0a47f8569a687c596c25f5e05bb1d1`; target `implementation/worker-runtime`. [Group](../README.md), [source map](../SOURCE-MAP.md#05-owned-activation), [canonical application contract](../../../../../docs/technical/platform/agent-worker.md).

**Outcome:** Add explicit agent-worker option to existing v2 slot lifecycle, retaining UID and immutable generation through park, recovery and default reactivation. All active inventory/rollback/readiness callers migrated together.

**Dispatch requires:** 03/04 source joined; actual accepted DE and affected dev environment drift reconciled; no mixed old clients on opted-in slot and independent READY verdict, owner commission, branch guard, exact affected source drift reconciliation. No live authority implied.

**Scope:** Own existing v2 registry/session/CLI and dev lifecycle/startup/project/graph/status, Tiltfile, focused tests, runbook, additive read-only strict observer in `infra/platform/temporal/namespaces.mjs` and its focused tests (ordinary ensure unchanged). No application edits, artifact factory redesign, release changes or actual cluster activation. Atomic safety boundary justifies six tasks in one Change.

Read [tasks](TASKS.md) and [proof](PROOF.md), [execution contract](EXECUTION.md). Tasks serial unless explicitly stated. Parent owns focused source checks, receipt, archive and serialized join to Design target only; see group. No shared main merge, default coding agent, broad research or unassigned suites. Source-only gate, all native obligations transfer to WR-E1-06.
