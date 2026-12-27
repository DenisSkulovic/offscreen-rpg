# WRK-CONF-03 | Every failed or unstarted unit and every lost connection is reported

**Type:** Fix
**State:** Done
**Standing:** Closed 2026-12-11.
**Blocked:** no
**Parent:** [Component requirements](../EPIC.md), following [WRK-CONF-02](../wrk-conf-02-worker-observability/ISSUE.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 ("proceed", after the WRK-CONF-02 gaps were reported)

## Outcome

WRK-40 of the [Worker requirements](../../../../../../apps/worker/REQUIREMENTS.md) is built, and WRK-13 is built for Activities; their specification tests pass. WRK-13 stays marked not built, because Workflow tasks are not covered.

## Requirements

- **Kind of change:** corrective maintenance against the baseline. Those statements are unchanged; their tests judge the result.
- **Built to:** WRK-13 and WRK-40, with OBG-4, whose interface specification is the Collector's admission configuration.

## Changes

- **Activities the SDK could not start.** When an Activity's input does not decode, or its handler is not registered, the SDK fails it as retryable before any interceptor runs. Its only report is an error through the SDK's Runtime logger, which carries the Activity's type. The host now installs that logger: it behaves as the SDK's default, and also counts such an Activity in `offscreen.worker.unit.unstarted` by source, role and unit kind. A test checks that the installed SDK still logs that message, so an SDK upgrade that changes it fails the test rather than the count.
- **Retries that end at the deadline.** A failure is also dead-lettered when the next attempt could not start before the schedule-to-close deadline. The backoff is computed as the server does: the initial interval grows by the coefficient, up to the maximum interval.
- **Connection state.** `offscreen.worker.source.connected` asks the Temporal frontend's health service at each metric export, within the readiness bound, and reports 1 while it serves and 0 otherwise. The observable callback is asynchronous, so no timer of its own is needed. Readiness and this gauge share one check.
- **Structure.** What the Temporal source reports about itself moved to `transports/temporal-telemetry.ts`, because `temporal.ts` would otherwise exceed the file length limit. `UnitOutcome` is no longer exported (a Knip lead from WRK-CONF-02).
- **Collector.** `game-worker` declares the two new metric names with their attribute keys.

## Review

The independent review found no Critical issue and no High issue in the code. Its findings, and what was done with each:

- **WRK-13 marked built while Workflow tasks are not covered (High, status):** a Workflow task whose input cannot be decoded is neither counted nor ended, and Temporal retries it without limit. WRK-13 keeps its not-built mark, and the README records the gap. Ending such a task means choosing when a Story Play Workflow execution fails, which is its own design.
- **Unstarted counts include retries (Medium):** recorded as a known gap.
- **The connection gauge is sampled per export (Medium):** a disconnection shorter than the export interval is not seen. Accepted: readiness reports it at its own cadence.
- **The final export after the connection closes (Medium, unverified):** it reports 0 through the same catch. Accepted, not tested.
- **The SDK's stderr record carries error text and encrypted payloads (Medium, already there before this change):** recorded as a known gap; stderr is not exported.
- **Low:** a duplicate start is also counted as unstarted; the worker's clock decides the deadline.

## Verification

- `node --test test/*.test.mjs` in `apps/worker`: 52 pass, 0 fail, 0 todo.
- `pnpm check:structure` passes against the target. ESLint reports no finding in the new and changed source and test files.
- `otelcol-contrib validate` of the changed `collector.yaml` with the pinned image: PASS.
- An undecodable Activity, a schedule-to-close exhaustion and a lost frontend, on a real Temporal server, and delivery through the Collector: NOT RUN. They are proven against the SDK's documented behavior, its pinned source and a fake SDK.
