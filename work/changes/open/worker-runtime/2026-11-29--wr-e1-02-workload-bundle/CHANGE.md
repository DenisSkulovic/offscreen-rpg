# WR-E1-02 | Synthetic workload and immutable bundle

**Standing:** PLANNER-BLOCKED H01 per [review 01](../READINESS-REVIEW-01.md); coordinated packet correction delivered for targeted re-review, not independently cleared; not commissioned. **Base:** main `38b4a2da9d0a47f8569a687c596c25f5e05bb1d1`; target `implementation/worker-runtime`. [Group](../README.md), [source map](../SOURCE-MAP.md#02-application-workload), [canonical application contract](../../../../../docs/technical/platform/agent-worker.md).

**Outcome:** Create pure versioned app workload, strict synthetic provider/plugin and build-time bundle with exact pins; no process startup or deployment.

**Dispatch requires:** Current Agent Core baseline matches source map; no DE import until 03 and independent READY verdict, owner commission, branch guard, exact affected source drift reconciliation. No live authority implied.

**Scope:** `apps/agent-worker` new workspace manifest/config, profile, Workflow, model, bundle and tests; root `pnpm-lock.yaml` importer only. Preserve all existing pins, legacy app graph and tests.

Read [tasks](TASKS.md) and [proof](PROOF.md). Tasks serial unless explicitly stated. Parent owns focused source checks, receipt, archive and serialized join to Design target only; see group. No shared main merge, default coding agent, broad research or unassigned suites. Source-only gate, all native obligations transfer to WR-E1-06.
