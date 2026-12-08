# TASK-RES03 | Temporal per-service resource profile

**State:** Proposed / unselected; NOT RUN.
**Kind:** operational
**Requested by:** repository owner, 2026-11-29; execution not selected.
**Source SHA / fixture:** capture baseline `cd5935855a097721ed1410d1339bfd8141a0f846`; actual execution SHA, environment and exact bounded recipe to be frozen at selection. No fixture reserved.
**Evidence destination:** future runs under `evidence/runs/` when restored, or owner-designated store; historical rules at `git show 8e337b2:evidence/README.md`.

## Outcome and boundary

Identify which Temporal services and auxiliaries consume memory, and whether configuration tuning is justified. No intended lasting source or normative-document diff. Measurements inform subsequent independently selected Changes; do not tune during this Task.

## Environment / preconditions / permission

- Prefer dev E2 read-only observations; record release observation separately only with supported metric coverage. Start after, or reuse a comparable receipt from, [RES01](../2026-11-29--local-resource-baseline/TASK.md). No restart, shard-count modification, schema change or synthetic workflow without separate permission.

## Procedure (proposed; freeze exact commands and deadlines before selection)

1. Inspect actual deployed roles, replica counts, versions, resources and current pins against [Temporal values](../../../../infra/platform/temporal/values.yaml) and [Temporal dashboard](https://github.com/DenisSkulovic/offscreen-rpg/blob/cf06088f5cc434188686e40cf66eed79c130570d/infra/platform/observability/dashboards/temporal.json).
2. Capture per-container working set, CPU, restarts, readiness and SQL session counts where authorized; separate frontend, history, matching, worker and Web/admin auxiliaries. Compare idle with naturally observed ordinary workflow activity or a separately approved provider-free disposable workload. Freeze exact sampling recipe at selection.
3. Record activity/throughput/latency and distinguish configured resource requests from actual use. Identify bounded candidate optimizations only if measurements support them.

## Acceptance and diagnostic negative

- Positive: role-by-role resource profile and prioritized tuning candidates with functional invariants and proposed before/after comparisons.
- Negative/stop: unavailable/stale metrics, differing load/role topology, provider invocation or unapproved mutation; record NOT RUN rather than estimate. Preserve Temporal persistence/namespace/history guarantees; any lasting settings edit is a Change.

## Receipt and closure

Record exact source SHA/dirty state, commands, actor, timestamps, profile/cluster/resource identities, workload and sampling conditions, measurements/units, gaps, failures, stop and cleanup results, evidence path and recommended follow-ups. No credentials or private payloads in evidence. Done requires an executed and reconciled result; otherwise preserve NOT RUN/Blocked and next action. Archive through the existing Task lifecycle.
