# API-CONF-03 | A durable execution carries the trace of the request that started it

**Type:** Feature (conformance)
**State:** Done, 2026-12-11. Squash-merged to `main`.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): "proceed", after [API-CONF-02](../2026-12-11--api-conf-02-shared-rate-limits/ISSUE.md).

## Outcome

[API-69](../../../../../apps/api/REQUIREMENTS.md#required-behavior) is met on the API side: every workflow start the API makes while it records a request's span carries that span's `traceparent`, in Temporal's `_tracer-data` header, which the Worker already reads (WRK-42).

## Built

- `traceIntoExecutions`, a Temporal client interceptor on the story runtime's client: it injects only `traceparent` (never `tracestate` or `baggage`, as API-51), only while the active span is recording (development), and makes no span for the start.
- API-69 states those limits.

## Found and written to its owner

The Worker registers no Workflow interceptor, so a Workflow schedules its Activities without the header and the Activity's unit starts a new trace. Passing the start's context on to each Activity is a Worker obligation that its set did not state. It is now [WRK-59](../../../../../apps/worker/REQUIREMENTS.md#required-behavior) (not built), with an expected-failure test. Until it is built, an API request and the Worker units of the execution it started are not one trace.

## Evidence

See the merge commit's Evidence trailer. Proved through a real request with development telemetry: the header names the request's own span, in the caller's trace. A real Temporal start was not run (NOT RUN).
