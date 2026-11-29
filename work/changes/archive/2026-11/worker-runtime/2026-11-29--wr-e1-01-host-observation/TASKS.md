# WR-E1-01 | task queue

Base SHA: `38b4a2da9d0a47f8569a687c596c25f5e05bb1d1`; recheck target before dispatch. Change state: READY (dependency-gated), not commissioned; selected task: none. Contract: [application](../../../../../../docs/technical/platform/agent-worker.md), [group](../../../../../designs/archive/worker-runtime/implementation-record/README.md). Shared path lock: parent; serial T01–T02; separate worktrees for parallel Changes.

## T01 | Add one status projection | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: DE joined and current source matches

May write: `packages/platform/temporal-runtime/src/host.ts`, `src/index.ts`

Must not write: existing native acquire/stop/close algorithm, manifest

Read: `src/host.ts::TemporalHost/HostDependencies/Generation/Host`; SDK WorkerStatus fields per [source map](../../../../../designs/archive/worker-runtime/implementation-record/SOURCE-MAP.md#01-host-observation)

Algorithm: Export `WorkerStatusSnapshot = Readonly<Pick<WorkerStatus,"runState"|"workflowPollerState"|"activityPollerState">>` type and `getWorkerStatus(): WorkerStatusSnapshot|null` on TemporalHost. Extend private worker pick to include getStatus. If host state !== running or no generation, null; otherwise read once, construct new three-field copy; thrown read returns null. No cache, await, signals, lifecycle transition or raw handle. Type export via index. Existing state is authoritative; do not change termination outcome.

Test: typecheck after T02 injection migrated

Negative: no observation while starting/stopping/failed, no raw reference

Stop: changed native host API or status fields; report exact difference

Receipt: diff, exact exported signature

## T02 | Preserve lifecycle fixtures | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01

May write: `packages/platform/temporal-runtime/test/host.test.mjs`

Must not write: qualification runner and unrelated suites

Read: host test fake worker/dependencies, T01 status implementation

Algorithm: Extend existing fake Worker getStatus, add deferred create and lifecycle fixture with status changes, mutate copy, thrown status, second generation after stop, failure. Preserve all existing assertions and failure precedence.

Test: run commands in PROOF

Negative: test pending/closed/failed and no mutation of existing state; regress unsafe release

Stop: fixture requires changing lifecycle semantics

Receipt: focused test/build/typecheck receipt
