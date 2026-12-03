# TMP-01 | Add the one-shot native Worker

**Status:** PROPOSED. No independent Ready verdict, selection, ratification or commission.  
**Repository:** `DenisSkulovic/offscreen-rpg` · inspected remote `main` `3cd49f2709648de54cf5f08e2f424d910be7080b` · local dirty/worktree state unobserved.  
**Proposed target:** `implementation/temporal-runtime` · **Change branch:** `change/tmp-01-one-shot-worker` (create only under commission).  
**Batch:** [register](../README.md). Construction is conditional on reconciled owner acceptance and independent packet readiness. No live operations, deployments, paid provider calls, migrations, foreign resource mutation or changes to QUEUE. Use current branch guard and standard locked join/retirement. Claude Code Sonnet coordinator; bounded direct edits or one named implementer at a time; no speculative design or research delegation.

## Goal

One native connection, one Worker, one run, one close. Add `/worker` without changing `/client`, root compatibility or the existing `host.ts`. Copy the concrete reviewed [specimen](../../../../designs/open/temporal-runtime/specimens/worker.ts) (blob `3bab6ef87186223e5616218a4aa335863263c639`, 142 lines at review); [SDK lifecycle](../../../../designs/open/temporal-runtime/SDK-LIFECYCLE.md) owns the exact failure contract. No custom DI seam, state enum, timers, registry, plugin manager or new dependency. No app, infra or lockfile edit.

**Requires:** accepted bounded TMP architecture; installed `@temporalio/worker` and `client` exactly 1.24.0, installed repo compiler, static factory mocking works; if materially different, return to designer. See [source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md). TMP-02 consumes the compiled `/worker` API. No native success claim from mocks.
