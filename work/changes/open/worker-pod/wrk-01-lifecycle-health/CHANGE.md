# WRK-01 | Native Worker lifecycle and health

**Status:** PROPOSED. No independent Ready verdict, selection, ratification or commission.  
**Repository:** `DenisSkulovic/offscreen-rpg` · inspected remote `main` `3cd49f2709648de54cf5f08e2f424d910be7080b` · local dirty/worktree state unobserved.  
**Proposed target:** `implementation/worker-pod` · **Change branch:** `change/wrk-01-lifecycle-health` (create only under commission).  
**Batch:** [register](../README.md). Construction is conditional on reconciled owner acceptance and independent packet readiness. No live operations, deployments, paid provider calls, migrations, foreign resource mutation or changes to QUEUE. Use current branch guard and standard locked join/retirement. Claude Code Sonnet coordinator; bounded direct edits or one named implementer at a time; no speculative design or research delegation.

## Goal

One coherent direct-native host and test-only execution fixture. No TMP-01 dependency or intermediate probe migration. [Selected contract](../../../../designs/open/worker-pod/FIRST-WORKER.md#3-native-app-contract-and-implementation-sequence-wrk-01), [tasks](TASKS.md), [source map/proof](SOURCE-MAP.md). App directly uses NativeConnection.connect, Worker.create, await Worker.run with native signals, native state and guarded connection cleanup. Delete legacy bootstrap framework, fake roles and production probe; retain native health, small signal observation flag and concrete native registrations for fixture only. No app timers, callbacks, public runtime owner or custom diagnostics catalog; shared OBS comes in WRK-02. Source/fixture proof independent of real workload. Production `main` refuses before resource acquisition. Exact SDK and independent readiness required; INFRA and DEV own chart, release build assertion and disabled expected workload set, with actual compatible render/build integration required before source joins main. No source/deployment authority here.
