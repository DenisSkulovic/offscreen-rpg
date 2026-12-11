# OBS-02 | readiness review 2026-12-09

**Current verdict: READY** (OBS02-H1 closed by the focused confirmation below). Not a commission for the remaining tasks.

## Focused confirmation 2026-12-09

A fresh reviewer checked only OBS02-H1, at `af9ba3e8e`, and found it **CLOSED** with no new Critical or High. Its own offline fixture (5/5, no network): with the middleware all three markers were in the model's stream and on no span surface, while answer text, tool call and input/output token counts remained; without it the reasoning text was exported; `prepareWire` recorded 3 spans unwrapped and 0 wrapped with the same hash and size. NOT RUN: Change source, repository build and tests, pnpm peer resolution.

Its Low points on markers, comparison target and which invoker each check uses are now in T03.

## Original review

**Verdict: PLANNER-BLOCKED** (OBS02-H1, T03 only). T01 → T02 are separately eligible. Not a commission. Reviewed packet at `b14adaf63` on main `340b10e3ab932e94dba4aca1bef8eb4c26576991`; reviewer did not author it (reviewer also wrote design pass 03). Evidence: [SOURCE-MAP](SOURCE-MAP.md#bound-pins). Source build and tests of the Change: NOT RUN.

| Gate              | Result                 | Evidence                                                                                                                                              |
| ----------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| G0 authority      | PASS                   | Boundary A ratified; no commission                                                                                                                    |
| G1 source         | PASS                   | `startup.ts` exports, package manifests, `step-invoker.ts::prepareWire`, its caller, `step-invoker.test.ts::requireOffline`/`v4`, installed SDK types |
| G2 decisions      | T01–T02 PASS; T03 FAIL | OBS02-H1                                                                                                                                              |
| G3 task dry-run   | T01–T02 PASS; T03 FAIL | T03's own stop condition fires                                                                                                                        |
| G4 first dispatch | T01                    |                                                                                                                                                       |
| G5 isolation      | PASS                   | no file shared with OBS-01; one lockfile writer; DEV-05A tsconfig change is on main                                                                   |
| G6 proof          | PASS                   | unit tests T02; native UI readback owned by OBS-06                                                                                                    |
| G7 cost, closure  | PASS                   | three cards, no new package                                                                                                                           |

## High

**OBS02-H1 | T03 cannot meet its reasoning requirement with the controls it names.** T03 requires no hidden-reasoning sentinel, using native capture flags, and stops if capture is unsafe. The pinned producer has no such flag. `recordOutputs: false` would also drop outputs and tool calls.

Correction (planner): state that the fixture wraps its synthetic model in a `wrapLanguageModel` middleware that drops `reasoning-*` parts before the SDK records them (tested offline), and assert the sentinel absent. §8.2 allows only exclusion or omitting the producer, so confirm that this middleware counts as exclusion. Product invocation source does not change.

## Deferred

| ID       | Severity | Finding                                                                                                                  | Owner, trigger                                  |
| -------- | -------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| OBS02-M1 | Medium   | The OTLP exporter still reads `OTEL_EXPORTER_OTLP_*` header and certificate variables, despite "no environment fallback" | Observability README; OBS-03 binding            |
| OBS02-M2 | Medium   | T01 names no reader for the rejected-span count and no sink for the configuration diagnostic; T02 needs to observe both  | OBS-02 T01 implementer, recorded in the receipt |
| OBS02-M3 | Medium   | `registerTelemetry` is process-global; a separate fixture file is outside T03's write list and `test:step-invoker`       | planner, with the OBS02-H1 correction           |
| OBS02-M4 | Medium   | Suppression is a no-op in a host with no context manager (general telemetry off)                                         | OBS-03 planning                                 |
| OBS02-L1 | Low      | Batch `scheduledDelayMillis` is unspecified (default 5 s)                                                                | T01                                             |
