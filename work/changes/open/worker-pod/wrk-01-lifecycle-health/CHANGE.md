# WRK-01 | Native Worker lifecycle and health

**Status:** PROPOSED. No independent Ready verdict, selection, ratification or commission.  
**Repository:** `DenisSkulovic/offscreen-rpg` · inspected remote `main` `3cd49f2709648de54cf5f08e2f424d910be7080b` · local dirty/worktree state unobserved.  
**Proposed target:** `implementation/worker-pod` · **Change branch:** `change/wrk-01-lifecycle-health` (create only under commission).  
**Batch:** [register](../README.md). Construction is conditional on reconciled owner acceptance and independent packet readiness. No live operations, deployments, paid provider calls, migrations, foreign resource mutation or changes to QUEUE. Use current branch guard and standard locked join/retirement. Claude Code Sonnet coordinator; bounded direct edits or one named implementer at a time; no speculative design or research delegation.

## Goal

Use one-shot foundation handle in existing bootstrap, remove duplicated probe-host cleanup, settle health and signal behavior. This is a transitional source-only slice on isolated implementation branch: current probe workload and admission remain unchanged until WRK-03 atomic cutover. No new production role, transport abstraction, lifecycle framework or dependencies. Keep existing diagnostics temporarily; OBS owns replacement. [Tasks](TASKS.md) and [source map/proof](SOURCE-MAP.md). Requires accepted TMP E1 on main. Existing 90s/35s budgets and release/dev grace preserved; use native 17.5/28s settings at default shutdown budget. Startup signal abort on intentional shutdown does not count as failure if exact owned abort reason and no independent failure; all independent create/run/cleanup failures remain nonzero. Readiness false from first drain intent; startup latch means initialization completed (not remote connectivity). Liveness local. Health route migration atomic with worker chart and tests. No change to release admission or dev readiness ownership.
