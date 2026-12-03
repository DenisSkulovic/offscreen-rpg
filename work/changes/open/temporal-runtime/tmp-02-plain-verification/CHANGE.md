# TMP-02 | Migrate plain Temporal verification

**Status:** PLANNER-BLOCKED (borrower settlement / late acknowledgment). No independent Ready verdict, selection, ratification or commission.  
**Repository:** `DenisSkulovic/offscreen-rpg` · inspected remote `main` `3cd49f2709648de54cf5f08e2f424d910be7080b` · local dirty/worktree state unobserved.  
**Proposed target:** `implementation/temporal-runtime` · **Change branch:** `change/tmp-02-plain-verification` (create only under commission).  
**Batch:** [register](../README.md). Construction is conditional on reconciled owner acceptance and independent packet readiness. No live operations, deployments, paid provider calls, migrations, foreign resource mutation or changes to QUEUE. Use current branch guard and standard locked join/retirement. Claude Code Sonnet coordinator; bounded direct edits or one named implementer at a time; no speculative design or research delegation.

## Goal

Remove combined host usage from the plain qualification consumer, not the Agents consumer yet. Keep one independent Client for exact handles across fresh native Workers. The runner's admission, trace, journal and scenario semantics are unchanged. [Tasks](TASKS.md) and [source map/proof](SOURCE-MAP.md). TMP-01 must have joined with `/worker` and `/client` available. No package production edits; no Agents changes or live qualification. Preserve `target: host` journal vocabulary as suite-owned aggregate cleanup intent/result for compatibility, not a production host class.

## Specific planner stop

The inspected `guard()` races already-started RPC promises against deadlines/Worker failure; `startRun` and `duplicateNative` can acknowledge after guard rejects; `settleOwned()` can return from a timeout while its underlying `poll` is still awaiting describe/cancel. The current final cleanup iterates known handles then closes the combined host. The new Client owner explicitly requires borrower settlement before close. A mechanical substitution would violate that contract and might miss a late acknowledged owned run. Before readiness, ChatGPT must freeze a bounded settlement/late-ack disposition with the runner owner, including exact custody journal and process-exit behavior for unresolved calls, then revise these candidate cards. No additional application-wide tracker or weakened namespace/admission policy. This is a genuine existing test-harness concern, not justification to retain a restartable production host. TMP-01 E1 can be integrated without this migration.
