# WRK-CONF-02 | Every Worker unit is identified, measured and traced

**Type:** Fix
**State:** Done
**Standing:** Closed 2026-12-11.
**Blocked:** no
**Parent:** [Component requirements](../EPIC.md), following [WRK-CONF-01](../wrk-conf-01-worker-lifecycle/ISSUE.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 ("close them one by one")

## Outcome

WRK-38, WRK-39 and WRK-42 of the [Worker requirements](../../../../../../apps/worker/REQUIREMENTS.md) are built, and their specification tests pass. WRK-13 and WRK-40 are built except for the gaps below, so they stay marked not built.

## Requirements

- **Kind of change:** corrective maintenance against the baseline. Those statements are unchanged; their tests judge the result.
- **Built to:** WRK-13, WRK-38, WRK-39, WRK-40 and WRK-42, with [OBS-8](../../../../../../packages/foundation/observability/REQUIREMENTS.md#required-behavior) (records written inside an active span carry its ids), and OBG-4, whose interface specification is the Collector's admission configuration.

## Changes

- **One observer per unit, whatever its source.** `UnitObservationService` (`apps/worker/src/host/queue/observation/`) runs each unit in one span, counts and times it, and keeps its identity in scope for the role's records. It is told the unit's identity, the trace it carries and how to classify its failure. Nothing in it is specific to Temporal.
- **Temporal Activities as units.** `TaskQueueService` (`host/queue/`) installs an Activity interceptor. It reads trace context from `_tracer-data`, the header of Temporal's own OpenTelemetry interceptors, so a Workflow that propagates with them is continued unchanged. The unit identity is the Workflow ID, run ID and Activity ID. A failure ends as `dead_lettered` when it is non-retryable, its type is one the retry policy lists, or its attempt is the last the policy allows; otherwise it ends as `retried`. Only a requested cancellation that the Activity honoured ends as `cancelled`. A drain, a reset or a pause is classified like any other failure, because the SDK reports it as a retryable failure of type `WorkerShutdown`, `ActivityReset` or `ActivityPause`; a unit a drain stopped is also counted as stopped. Duration histograms use explicit buckets from 5 ms to 10 min.
- **Records.** The host adds `role`, `system`, `source`, `unitId` and `attempt` to the role's unit records. The role's `activity` field remains the unit kind, so the Overview dashboard's queries are unchanged.
- **Source metrics.** The Temporal host reports its Activity slots as the cap and the Temporal Worker's state as a gauge, both for the life of the process, so the last export shows how the source ended. It also records the drain duration from the signal.
- **Traces on.** `main.ts` starts telemetry with traces and admits only spans of scope `offscreen.worker`. No other library's span leaves the process.
- **Collector.** `game-worker` now declares the new record keys, the seven metric names with their attribute keys, and its span scope with its attribute keys. The Collector image (the pinned digest) validates the changed configuration offline, and rejects a broken statement.
- **Dependencies.** `@opentelemetry/api` and `@temporalio/common` are now direct dependencies; the OpenTelemetry SDK packages that the tests collect with are development dependencies.

## Review

The independent review found no Critical or High issue. Its findings, and what was done with each:

- **Cancellation (Medium):** any aborted unit counted as cancelled, and a drain on the last attempt went uncounted as a dead letter. Fixed to follow the SDK's own reporting, and tested.
- **Buckets (Medium):** the SDK's default histogram buckets start at 5 s, so short durations could not be read. Fixed with explicit buckets.
- **"failed" in WRK-39 (Medium):** the statement listed failed beside retried and dead-lettered. Its wording now says a failure ends as retried or dead-lettered. Behavior is unchanged; the owner can reverse this.
- **Trace context in practice:** no production Workflow yet propagates trace context, so in practice every unit starts a new trace. Propagating from the API through the Workflow belongs to API-69.

## Not built

- **WRK-13:** an Activity whose input cannot be decoded fails inside the SDK before any interceptor runs, so it is never counted. An Activity whose retries end at its schedule-to-close timeout is counted as `retried`.
- **WRK-40:** a lost connection to the Temporal frontend does not change the reported source state; readiness shows it, metrics do not.
- **OBG-32**, the dashboard for these metrics, is its own change.

## Verification

- `node --test test/*.test.mjs` in `apps/worker`: 50 pass, 0 fail, 0 todo. New: `test/units.test.mjs` (WRK-13, 38, 39, 40, 42, including the SDK's cancellation and drain reporting, with in-memory SDK providers and a stand-in Activity context), and the source metrics test in `test/temporal-source.test.mjs` (WRK-39, 40).
- `pnpm check:structure` passes against the target. ESLint reports no finding in any new file and no increase in any changed file.
- `otelcol-contrib validate` of the changed `collector.yaml` with the pinned image: PASS.
- Delivery of the new records, metrics and spans from a running Worker through the Collector: NOT RUN. The unit path on a real Temporal server: NOT RUN (no `TEMPORAL_CLI`).
