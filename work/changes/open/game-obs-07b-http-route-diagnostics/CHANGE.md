# GAME-OBS-07B | Route-level HTTP diagnostics and recent API errors

**State: SOURCE CANDIDATE, awaiting focused review.** Compact direct Change. Not joined to `main`.

## Authority

Owner commission 2026-12-09, compact direct Change, with the exact route inventory. Baseline `52a129bc19a509771340ab6b5ff3b38724ce43fa`. Branch `change/game-obs-07b-http-route-diagnostics`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-07b`. No paid call, no `main` merge, no change to the running development stack.

## Outcome

Request metrics and terminal request logs name the matched route template; the Collector admits only listed method and route pairs; the Overview dashboard adds rate and p95 by route and a list of recent API 5xx records. The [platform contract](../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) owns the signal and the [runbook](../../../../docs/runbooks/development-observability.md#http-and-gameplay-panels) the panels.

The list exists twice on purpose, in `apps/api/src/bootstrap/request-outcome.ts` and in the Collector, which validates independently; a Collector admission test fails if the two differ. It names routes and registers none.

**Exclusions:** route registration, controllers, authentication, tracing, instrumentation dependencies, Worker and runtime signals, dashboards other than Overview, mounts, services.

## Rollout

Restart the Collector (`pnpm dev:service observability restart`) before the new API. An older Collector drops every request metric that has a route.

## Proof

| Check                                                                                                                                                                                                                                                                                               | Result                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| API tests. Built Nest and Express composition with every optional module: all 39 pairs reported by template with two different IDs and no ID in telemetry; auth, health, stream, parser refusals, unmatched and slash or case variants, `HEAD`, origin refusal, disconnect before and after headers | PASS (103/103)                                                                                               |
| Observability and development observability tests                                                                                                                                                                                                                                                   | PASS (319/319). Two certificate and file permission tests failed in the first run and passed in the next two |
| Pinned Collector, Prometheus and Loki, real producer and hand-built OTLP                                                                                                                                                                                                                            | PASS, below                                                                                                  |
| The dashboard drawn in Grafana; the running development API and stack                                                                                                                                                                                                                               | NOT RUN                                                                                                      |

**Native fixture (2026-12-09).** Throwaway pinned Collector (the repository's processors and exporters; plain receivers), Prometheus and Loki with the repository's configuration, removed afterwards. The producer used the real `startTelemetry`, logger and built API composition over six waves, with one forced 500 on `/api/me` in the last.

- Observations by route: `/healthz/live` 6, `/api/collections` 6, the document list 12 over twelve different IDs, no route 6, `/api/me` 1. No canary string in series or logs; runtime families still arrived.
- The one 500 read as 0 on the 5xx rate panel. The record queries showed both `request failed: 500 GET /api/me` and `request exception: 500 internal_error`, with one request ID.
- Hand-built metric points: arrived with no route, a listed route, and aborted without status with and without a route. Dropped: unknown template, raw path, catch-all, wrong method, joined pairs, integer or empty route, extra attributes, completed without status.
- Hand-built log records: the listed pair kept its route; unknown, raw, wrong or missing or bad method and integer routes lost it, and the record remained. The Collector logged no warning or error on the producer run.

## Limits

- A route's p95 is blank until it has two exported observations in the window.
- A new route is reported without a name until both lists have it.
- A route's own parser refusal is reported under the route although no controller ran.
