# GAME-OBS-09B | PostgreSQL query duration metrics

**State: DONE at source scope (2026-12-09).** Compact direct Change. Accepted candidate `eb79b04d0`; squash-joined to `main` at `252531711`.

## Authority

Owner approval 2026-12-09: query durations only, built on the [compatibility specimen](../../../../../designs/open/grafana-observability/specimens/d2-pg/README.md) `26f46782e`; "Defer comprehensive failure metrics; do not abandon the requirement." Baseline `f49b9945307e40bd90b37f65beae39d9acbba660`. Branch `change/game-obs-09b-pg-duration`; `main` through `396ed9dc4` merged in before the join. No OpenTelemetry upgrade, query wrapper, driver patch, paid call or change to the primary checkout or running stack.

## Outcome

The API and Worker record how long their database queries take in `development`. The [platform contract](../../../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) owns the signal and what it leaves out; the [runbook](../../../../../../docs/runbooks/development-observability.md#postgresql-query-panels) the three Runtime panels.

- `packages/foundation/observability/src/postgres-metrics.ts` configures the maintained instrumentation; `startTelemetry({ postgres: true })` adds it to the one NodeSDK. The global tracer provider and the Phoenix tracer are untouched.
- Collector: three rules for meter `@opentelemetry/instrumentation-pg`.
- Dependency: `@opentelemetry/instrumentation-pg` 0.76.0. The lockfile only gains lines: it, `sql-common` 0.42.0, `@types/pg-pool` 2.0.7 and a types-only `@types/pg` 8.15.6. No override, nothing else moved.

## Rollout

Follow the [steps for mounted files](../../../../../../docs/runbooks/development-observability.md#pulling-changes-to-mounted-files), and run `pnpm install` after pulling.

## Limits

- No failure signal; recorded as [still required](../../../../open/grafana-observability/README.md).
- Below 1 ms p50 and p95 are estimates inside the first bucket.
- A series appears at a process's first query, so `rate()` misses what that first export held.
- Overhead and load were not measured.
- Not verified: Grafana rendering, the running development stack, the local Admin process.

## Proof

On the candidate, then repeated on the joined tree with `main` `396ed9dc4`: build, typecheck, API 123/123, Worker 25/25, observability package 31/31 and 2/2 on PostgreSQL, infrastructure 280/280, ESLint and Prettier on changed files, all PASS. The probe below ran on the candidate only.

| Check                                                                                                                    | Result         |
| ------------------------------------------------------------------------------------------------------------------------ | -------------- |
| Build, typecheck                                                                                                         | PASS           |
| `@offscreen/observability` tests                                                                                         | PASS (31/31)   |
| Disposable PostgreSQL 18.7: pool test and new query test (one histogram, one attribute, failed statements counted alike) | PASS (2/2)     |
| API tests                                                                                                                | PASS (119/119) |
| Worker tests                                                                                                             | PASS (23/23)   |
| Observability infrastructure tests                                                                                       | PASS (280/280) |
| Built API and Worker, pinned Collector 0.165.0 and Prometheus 3.16.0                                                     | PASS, below    |
| Grafana, running stack                                                                                                   | NOT RUN        |

**Probe (2026-12-09).** Disposable PostgreSQL 18.7, Redis 8.2, Temporal dev server, Collector and Prometheus, all removed afterwards. The Collector had the repository's admission and sanitize rules, plain receivers, and a second path that recorded what the applications sent before any rule.

- Both applications sent one `db.client.operation.duration` series with only `db.system.name`; 09A's pool metrics were unchanged and the instrumentation's pool metrics absent.
- No `pg` span was sent: only the API's request and operation spans. All six API request records carried their request span.
- No planted value (query string, session token, callback, SQL comment, parameter, password, database, role, port, table) appeared in anything sent or stored.
- PostgreSQL received the same statements with export off and on: the API's 12 requests' statements in the same order, the Worker reconcile's same five per run, and 14 in the same order for commit, rollback and a constraint failure through the built `@offscreen/db`, with the same results.
- Query counts matched the statements PostgreSQL received (API 12, Worker 15, transaction run 14).
- The three panels' queries returned 1.0 query/s, p50 0.5 ms, p95 1.0 ms and mean 0.6 ms for one readiness call a second.
- Of 13 hand-built points the 2 valid ones arrived and the 11 others did not (service, version, name, unit, type, temporality, attributes).
