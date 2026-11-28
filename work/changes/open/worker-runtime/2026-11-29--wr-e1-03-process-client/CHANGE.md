# WR-E1-03 | Process lifecycle and exact-run client

**Standing:** READY (dependency-gated) per [review 02](../READINESS-REVIEW-02.md) at `98f3c841388e7211df179980d1b7fb16a10147c7`; original [review 01](../READINESS-REVIEW-01.md) at `2ffe95eb03f166eb3c5502bab7d501f169f25cab` retained; not commissioned. **Base:** main `38b4a2da9d0a47f8569a687c596c25f5e05bb1d1`; target `implementation/worker-runtime`. [Group](../README.md), [source map](../SOURCE-MAP.md#03-process-and-client), [canonical application contract](../../../../../docs/technical/platform/agent-worker.md).

**Outcome:** Compose existing host + 02 workload as executable daemon; trusted client, config, signal ownership and readiness without live deployment.

**Dispatch requires:** 01/02 archived/joined and accepted DE synchronized and independent READY verdict, owner commission, branch guard, exact affected source drift reconciliation. No live authority implied.

**Scope:** `apps/agent-worker` runtime/client/config, tests/README, manifest and root lock importer only. No change to 01 host or 02 model/Workflow contract except narrow reviewed correction if planner authorizes.

Read [tasks](TASKS.md) and [proof](PROOF.md). Tasks serial unless explicitly stated. Parent owns focused source checks, receipt, archive and serialized join to Design target only; see group. No shared main merge, default coding agent, broad research or unassigned suites. Source-only gate, all native obligations transfer to WR-E1-06.
