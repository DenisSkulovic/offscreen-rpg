# GAME-OBS-07A | Native HTTP request metrics

**State: DONE AT SOURCE SCOPE.** Compact direct Change, squash-joined to `main` at `95814d67f`. Independent review ACCEPT of `9a1b3b1d3d0725f4f27d755492a65d9a5eb27d2e`.

## Authority

Owner commission 2026-12-09, compact direct Change. Inspected baseline `55a3a3fe9f6cb9247ca133a38e00469b1587c9ac`; branch base `main` `530c87e60`, which holds the joined predecessor GAME-OBS-06B. Branch `change/game-obs-07a-http-request-metrics`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-07a`. Owner commission to join after review, same date. No paid call.

## Outcome

The API records one request duration per request, the Collector admits it and the Overview HTTP panels read it from Prometheus. The [platform contract](../../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) owns the signal and the [runbook](../../../../../docs/runbooks/development-observability.md#http-and-gameplay-panels) the panels. The request log and the metric share one classification (`apps/api/src/bootstrap/request-outcome.ts`).

**Exclusions:** routes, tracing and its startup, HTTP instrumentation, Temporal, business behavior, mounts, services, the running development stack.

## Dependency effect

`@opentelemetry/api` `1.9.1` is a direct API dependency, and `@opentelemetry/sdk-metrics` `2.12.1` (already used by the workspace) a development one for the tests.

The first pin alone made pnpm give the API its own copy of `better-auth` (its optional peer is this package), apart from the copy in `@offscreen/authn`; two API tests failed because `resolveSession` did not recognize an `APIError` of the other copy. Pinning `authn` too moved the split to `drizzle-orm`. Instead `@offscreen/authn` now exports `APIError`, `parseCookies` and `toNodeHandler`, and the API no longer depends on `better-auth`. No override or upgrade.

Resolution also moved in the lockfile: `@opentelemetry/api-logs` now uses API `1.9.1` (was `1.10.0`), and the `zod` peer inside Better Auth's own packages is `4.6.5` (was `4.6.7` in one variant).

## Proof

| Check                                                                                                                                           | Result         |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| API tests, with real HTTP: success, 500, stream, disconnect before and after headers, unknown method, no logger, silenced logger, failing meter | PASS (98/98)   |
| `@offscreen/authn` tests                                                                                                                        | PASS (12/12)   |
| Observability and development observability tests                                                                                               | PASS (135/135) |
| Pinned Collector and Prometheus, real producer                                                                                                  | PASS, below    |
| The dashboard drawn in Grafana; the running development API                                                                                     | NOT RUN        |

**Native fixture (2026-12-09).** A throwaway pinned Collector (the repository's processors; plain receivers and no Loki) and pinned Prometheus with the repository's configuration, removed afterwards. The producer used the real `startTelemetry`, the built API composition without a logger, and the built middleware, over six waves of seven requests.

- Series `http_server_request_duration_seconds_{count,sum,bucket}` with labels `job`, `instance`, `service_name`, `deployment_environment_name`, `http_request_method`, `http_response_status_code`, `offscreen_http_outcome`, `le` (0.005 to 10 and `+Inf`).
- 42 requests, 42 observations: completed 200 x 18, 500 x 6, 404 x 6; aborted without status x 6; aborted after a 200 x 6. Sums in seconds.
- Hand-built OTLP points: only the valid control and the aborted point without status arrived. Dropped: another service or scope, wrong name, unit, temporality or type, bad or wrongly typed values, completed without status, an extra attribute, a missing outcome.
- No canary string in any series. Runtime metrics were still admitted. The Collector logged no warning or error.
- The five dashboard queries returned values, and no series for a window without data.

## Review

**ACCEPT** at source scope, candidate `9a1b3b1d3d0725f4f27d755492a65d9a5eb27d2e` (2026-12-09, independent review, relayed by the owner). No blocking findings. The Better Auth re-export correction and the dependency resolution changes are accepted; the single-copy rule is in the [authn README](../../../../../packages/platform/authn/README.md).

## Limits

- `rate()` does not count the first sample of a new series, so a single rare event after a restart may not show on a panel.
- No route dimension: probes, streams and ordinary requests share each series.
- Percentiles are bucket estimates, capped at 10 s.
- A response `error` event, load and overhead were not tested.
