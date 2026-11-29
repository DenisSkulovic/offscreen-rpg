# WR-E1-01 | Native host observation

**Standing:** DONE (source gate; archived on `implementation/worker-runtime`). Implementation `3f6f2f4a04ade61763ee714e956670321e59daa5`. Focused PASS: temporal-runtime build, typecheck, `node --test test/host.test.mjs` 26/26 (20 existing + 6 new, fake Worker). Native health/dispatch NOT RUN, transferred to WR-E1-06. Prior standing: READY (dependency-gated) per [review 02](../../../../../designs/archive/worker-runtime/implementation-record/READINESS-REVIEW-02.md) at `98f3c841388e7211df179980d1b7fb16a10147c7`; original [review 01](../../../../../designs/archive/worker-runtime/implementation-record/READINESS-REVIEW-01.md) at `2ffe95eb03f166eb3c5502bab7d501f169f25cab` retained; not commissioned. **Base:** main `38b4a2da9d0a47f8569a687c596c25f5e05bb1d1`; target `implementation/worker-runtime`. [Group](../../../../../designs/archive/worker-runtime/implementation-record/README.md), [source map](../../../../../designs/archive/worker-runtime/implementation-record/SOURCE-MAP.md#01-host-observation), [canonical application contract](../../../../../../docs/technical/platform/agent-worker.md).

**Outcome:** Expose only read-only status of the active native generation; preserve all host custody, failure and release behavior.

**Dispatch requires:** Accepted DE main integration synchronized and actual host matches c991cc74a postcondition and independent READY verdict, owner commission, branch guard, exact affected source drift reconciliation. No live authority implied.

**Scope:** Only `packages/platform/temporal-runtime/src/{host,index}.ts` and its host test. No manifest/lockfile, DE redesign, app source or new native experiment.

Read [tasks](TASKS.md) and [proof](PROOF.md). Tasks serial unless explicitly stated. Parent owns focused source checks, receipt, archive and serialized join to Design target only; see group. No shared main merge, default coding agent, broad research or unassigned suites. Source-only gate, all native obligations transfer to WR-E1-06.
