# GAME-OBS-09A | database connection pool metrics

**State: DONE at source scope (2026-12-09).** Compact direct Change. Accepted candidate `f485c353a`, zero blocking findings; squash-joined to `main` at `0d31151a2`. Grafana rendering and a real local Admin process are NOT RUN.

## Authority

Owner commission 2026-12-09. Baseline `0d2e17ecbe1781b794ad5996a78df655d634c57c`; built from `a2fbaaeed`, then `main` through `5f5b90a11` merged in. Branch `change/game-obs-09a-pool-metrics`, worktree `/home/dskul/projects/offscreen-rpg-game-obs-09a`. No grants, migrations, new service, query instrumentation, paid call, or change to the primary checkout or running stack.

## Outcome

The API and Worker report how full their own database pools are and how many callers wait. The [platform contract](../../../../../docs/technical/platform/observability-native-infrastructure.md#ratified-graf-d01-d1-native-host-development-2026-12-07) owns the signal and the [runbook](../../../../../docs/runbooks/development-observability.md#database-pool-panels) the four Runtime panels.

- `withPoolMetrics(database, name)` in `@offscreen/observability` is the one new function. It reads `database.db.$client` (the `pg` Pool itself at Drizzle 0.45.2) and removes its callback in `close`. `@offscreen/db` is unchanged apart from its README.
- Composed in `apps/api/src/server.ts` (`runtime`), `apps/api/src/bootstrap/local-admin.ts` (`admin`, only once the login is accepted) and `apps/worker/src/roles/story-play.ts` (`runtime`). Shutdown order and database settings are unchanged.
- Collector: ten rules for meter `offscreen.db.pool`. Grafana: a section on the existing Runtime dashboard.

## Dependencies

`@opentelemetry/api` 1.9.1 was already added to the package by OBS-02, merged here. This Change adds `pg` 8.23.0 as a development dependency of `@offscreen/observability` for its tests. Lockfile: three lines; one `better-auth` instance; no overrides.

## Rollout

Follow the [steps for mounted files](../../../../../docs/runbooks/development-observability.md#pulling-changes-to-mounted-files): the Collector configuration and a dashboard change. An older Collector drops every pool point and the new panels show no data.

## Limits

- The metrics SDK repeats the last value of a series for as long as its process lives, also after its pool closed or a count stopped being readable. A pool that closes while its process keeps running would still appear. Today every pool closes with its process. Accepted without a workaround; **correct it when a pool is replaced or closed in a process that lives on.**
- Readings are 15 seconds apart; a shorter wait is not seen.
- Each process adds at most four series per pool.
- Not verified: Grafana rendering of the panels and the Admin pool inside a real local Admin process.
- The one request-trace test failure is recorded with [GRAF-D01](../../../../open/grafana-observability/implementation/EPIC.md).

## Proof

| Check                                                                                                                                                         | Result                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/observability` tests on real `pg` pools: lazy pool, two pools, removal on close, invalid counts, telemetry off and failing, no connection details | PASS (31/31)                                                                                                                                                                                       |
| Connection test on a disposable PostgreSQL 18.7: opening, acquired, saturated with a waiting caller, released                                                 | PASS (1/1)                                                                                                                                                                                         |
| API tests, including Admin absent, refused and accepted, and the runtime pool across a failed startup                                                         | PASS (119/119) in three consecutive runs. One earlier run failed once in `request-trace.test.mjs`, which does not load the pool module; it passed alone and in the three runs. Cause not captured. |
| Worker tests                                                                                                                                                  | PASS (23/23)                                                                                                                                                                                       |
| Observability and development observability tests                                                                                                             | PASS (512, 1 skipped)                                                                                                                                                                              |
| Build, typecheck, frozen install                                                                                                                              | PASS                                                                                                                                                                                               |
| ESLint on changed files                                                                                                                                       | PASS                                                                                                                                                                                               |
| Pinned Collector and Prometheus probe                                                                                                                         | PASS, below                                                                                                                                                                                        |
| Grafana rendering, the running development stack, Admin pool in a real local Admin process                                                                    | NOT RUN                                                                                                                                                                                            |

**Probe (2026-12-09), before `main` was merged in.** Disposable Collector 0.165.0 and Prometheus 3.16.0 with the repository's configuration (plain receivers, no scrape targets), PostgreSQL 18.7 and a Temporal dev server, all removed afterwards. `main` then added `agent-tracing.ts` and braces elsewhere; no probed source or configuration changed.

- The built API and the built Worker exported their `runtime` pools; the API answered readiness with one idle connection afterwards. A fixture process supplied a saturated `runtime` pool with one waiting caller and an `admin` pool with one connection in use.
- Prometheus names: `db_client_connection_count`, `db_client_connection_limit`, `db_client_connection_pending_requests`; labels `db_client_connection_pool_name` and `db_client_connection_state`. No connection address, password or query text in any series.
- All four panel queries returned the expected values (saturated pool 100% with 1 waiting, `admin` 50%), and nothing once the processes had been stopped for 60 seconds.
- Admission: of 34 hand-built points the 6 valid ones arrived and the 28 others did not (names, units, types, temporality, attributes, `admin` outside the API, negative, non-finite and oversized values).
