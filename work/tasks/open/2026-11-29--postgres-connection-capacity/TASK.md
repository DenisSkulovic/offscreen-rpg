# TASK-RES02 | PostgreSQL connection and resource measurement

**State:** Proposed / unselected; NOT RUN.
**Kind:** experiment-run
**Requested by:** repository owner, 2026-11-29; execution not selected.
**Source SHA / fixture:** capture baseline `cd5935855a097721ed1410d1339bfd8141a0f846`; actual execution SHA, environment and exact bounded recipe to be frozen at selection. No fixture reserved.
**Evidence destination:** future runs under `evidence/runs/` when restored, or owner-designated store; historical rules at `git show 8e337b2:evidence/README.md`.

## Outcome and boundary

Measure connection overhead and active-query saturation at the selected 100-connection baseline; distinguish idle connections from active SQL. No intended lasting source or normative-document diff. Measurements inform subsequent independently selected Changes; do not tune during this Task.

## Environment / preconditions / permission

- Use an explicitly authorized disposable PostgreSQL specimen matching the current PG 18.7 pin and relevant dev/release resource profile. No production or shared `dev-pg`/`lab-pg` stress, migration or password change. Existing release 20→100 reconciliation is still a separate maintenance gate, not authorized here.
- Reverify actual settings, resource limits, reserve slots, host admission, fixture identity and exact cleanup route. Freeze bounded load recipe before execution; no new test harness authored by the Task.

## Procedure (proposed; freeze exact commands and deadlines before selection)

1. Review [database infrastructure](../../../../docs/technical/platform/database-infrastructure.md), [release profile](../../../../infra/platform/postgres/chart/profiles/release.yaml), [development profile](https://github.com/DenisSkulovic/offscreen-rpg/blob/cf06088f5cc434188686e40cf66eed79c130570d/infra/platform/postgres/chart/profiles/development.yaml) and [PostgreSQL dashboard](https://github.com/DenisSkulovic/offscreen-rpg/blob/cf06088f5cc434188686e40cf66eed79c130570d/infra/platform/observability/dashboards/postgres.json). Reuse an existing approved disposable runner when it matches the selected specimen; otherwise propose a Change for the missing harness.
2. Capture no-client baseline, then staged idle connection counts (candidate 1/20/50/up to safe ordinary-slot budget) with fixed observation windows; test representative SQL separately at increasing active concurrency, not 100 expensive queries by default. Establish actual reserved/operator headroom before admission; predefine stop thresholds and timeouts.
3. Record actual server settings, ordinary vs reserved slots, backend counts, memory/CPU, throughput, latency, errors, locks, queue saturation and cleanup. Compare identical workload and resource conditions before/after any later tuning.

## Acceptance and diagnostic negative

- Positive: separate idle-connection overhead and active-work curves, measured latency/throughput and memory pressure, retained operator access, owned fixture cleanup; no arbitrary recommendation without evidence.
- Negative/stop: unexpected identity, unavailable operator reserve, host pressure, OOM/restarts, error/latency stop threshold or unowned resource. Report unsuccessful/partial runs honestly; no automatic larger trial.
- Durable follow-up: measured recommendations inform [DBOPS02](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/changes/backlog/platform-operations/2026-11-22--dbops02-postgres-operational-health-and-performance/CHANGE.md); DBF G2 credential authority and VER04 correctness remain separate.

## Receipt and closure

Record exact source SHA/dirty state, commands, actor, timestamps, profile/cluster/resource identities, workload and sampling conditions, measurements/units, gaps, failures, stop and cleanup results, evidence path and recommended follow-ups. No credentials or private payloads in evidence. Done requires an executed and reconciled result; otherwise preserve NOT RUN/Blocked and next action. Archive through the existing Task lifecycle.
