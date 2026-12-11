# GAME-OBS-06A | HTTP and gameplay Grafana views

**State: DONE AT SOURCE SCOPE.** Compact direct Change, squash-joined to `main` at `724ec4319`. Independent review ACCEPT of `7248589ca2de2cc72236b05621c72f4158d5fa09`.

## Authority

Owner commission 2026-12-09, compact direct Change. Base: `main` `009a4b7d8a4cb6b62b72cda2b0c65c595b70767c`. Branch `change/game-obs-06a-gameplay-dashboard`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-06a`. Owner commission to join after review, same date. No paid call.

## Outcome

The Overview dashboard gains HTTP and gameplay panels computed from Loki records. The [runbook](../../../../../docs/runbooks/development-observability.md#http-and-gameplay-panels) owns the panel list and how to read it.

**Exclusions:** Collector, application source, launcher, credentials, mounts, services, dependencies, instrumentation, the running development stack.

## Proof

| Check                                                                                                        | Result       |
| ------------------------------------------------------------------------------------------------------------ | ------------ |
| `infra/platform/observability/tests/d1-*.test.mjs`                                                           | PASS (87/87) |
| `infra/development/*observability*.test.mjs`                                                                 | PASS (45/45) |
| Every Loki query of the dashboard against a throwaway pinned Loki with `dev/loki.yaml` and synthetic records | PASS, below  |
| The dashboard loaded and drawn in Grafana                                                                    | NOT RUN      |
| Records from running applications                                                                            | NOT RUN      |

**Loki specimen (2026-12-09).** Records were pushed over Loki's OTLP endpoint, not through the Collector, then each panel query was read with `query_range` and a 5 minute window. The container was removed.

- 600 + 5 requests with distinct request ids, three with missing or invalid `responseTime`, five `request exception`: 608 completions, 5 of them 5xx, p50 and p95 of 100 ms.
- Activity records: durations by activity from completed records only; failures by activity without cancellations; four activity and outcome pairs; failed-row sum 4 from passes reporting 0, 2 and 2; the logs panel's four queries returned the held, refused, blocked and reconciliation records.
- A window with no records: no series and no lines from any query.
- A window with only invalid durations, no 5xx and one pass with `failed=0`: no latency, duration or 5xx series, and a measured 0 for failed rows.

## Review

**ACCEPT** at source scope, candidate `7248589ca2de2cc72236b05621c72f4158d5fa09` (2026-12-09, independent review, relayed by the owner). No blocking findings.

**Recorded with the acceptance (query performance consideration, not a confirmed defect).** Records carry high-cardinality structured metadata (`requestId`, durations, `responseTime`). Loki queries over them can cost more as traffic grows. The specimen's 605 distinct request ids returned correct results; nothing slower or failing was observed. Measure before changing a query.

## Limits

- Synthetic volume only; query cost and Loki's series limits over hours of real traffic are unmeasured.
- Percentiles are per time bucket (at least one minute) and unstable when a bucket holds few records.
- The logs panel returns at most 100 records for each of its four queries.
