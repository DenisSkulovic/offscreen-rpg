# WRK-CONF-05 | Count every failed Workflow task

**Type:** Fix
**State:** Done
**Standing:** Closed 2026-12-11.
**Blocked:** no
**Parent:** [Component requirements](../EPIC.md), following [WRK-CONF-04](../wrk-conf-04-worker-workflow-task-ends/ISSUE.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 ("If something is recommended - do it")

## Outcome

WRK-13 of the [Worker requirements](../../../../../../apps/worker/REQUIREMENTS.md) is built: a Workflow task the SDK cannot run, including one whose input it cannot decode, is counted by source, role and Workflow type, and the Workflow's run timeout bounds it.

## Requirements

- **Kind of change:** corrective maintenance against WRK-13, unchanged.
- **Basis.** The TypeScript SDK decodes Workflow arguments, signal input and Activity results inside its sandbox, which turns a failure into a failed Workflow task without logging it. Only Temporal Core reports it, in its `workflow_task_execution_failed` metric. Monitoring that metric is Temporal's own operational guidance; the SDK's buffered metrics exporter is how an application brings Core's metrics into its own OpenTelemetry pipeline.

## Changes

- The SDK runtime is installed with a buffered metrics exporter, without the `temporal_` prefix. The host reads the buffer once a second for the life of the process and adds each `workflow_task_execution_failed` update to `offscreen.worker.unit.unstarted`, by Workflow type.
- **Removed:** counting `Failed to process Workflow Activation` from the SDK logger. Core's metric counts the same failure, by Workflow type, so the logger count would double it. The logger still counts an Activity the SDK could not start, which only it reports.
- `sdkLogger` became `sdkTelemetry`, which returns both runtime options.

## Verification

- `apps/worker`: `node --test test/*.test.mjs`, 53 pass, 0 fail. The new WRK-13 Core-metric test failed first.
- The real SDK runtime installs with these options and reads an empty buffer (offline smoke check).
- `pnpm check:structure` passes; no lint finding added in changed files.
- A failed Workflow task on a real Temporal server counted end to end: NOT RUN (no `TEMPORAL_CLI`).
