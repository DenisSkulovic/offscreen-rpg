# TASK-RES04 | Observability stack resource profile

**State:** Proposed / unselected; NOT RUN.
**Kind:** operational
**Requested by:** repository owner, 2026-11-29; execution not selected.
**Source SHA / fixture:** capture baseline `cd5935855a097721ed1410d1339bfd8141a0f846`; actual execution SHA, environment and exact bounded recipe to be frozen at selection. No fixture reserved.
**Evidence destination:** future runs under `evidence/runs/` when restored, or owner-designated store; historical rules at `git show 8e337b2:evidence/README.md`.

## Outcome and boundary

Measure monitoring overhead and identify reductions that preserve the visibility needed for local engineering. No intended lasting source or normative-document diff. Measurements inform subsequent independently selected Changes; do not tune during this Task.

## Environment / preconditions / permission

- Existing dev E2; read-only, using [RES01](../2026-11-29--local-resource-baseline/TASK.md) or comparable evidence. No component disablement, retention alteration, history loss, restart or Helm upgrade. Release E1 is a separate profile, not equivalent by assumption.

## Procedure (proposed; freeze exact commands and deadlines before selection)

1. Inspect the actual Prometheus, Loki, Tempo, Collector, Grafana, KSM and exporter inventory, versions, container limits and coverage using [native observability contract](../../../../docs/technical/platform/observability-native-infrastructure.md) and [Observability dashboard](https://github.com/DenisSkulovic/offscreen-rpg/blob/cf06088f5cc434188686e40cf66eed79c130570d/infra/platform/observability/dashboards/observability.json).
2. Record per-container working set/CPU and available ingestion, series/cardinality, disk/retention and health indicators in a bounded idle and normal-use window. Distinguish persistent storage from RAM, background load and peaks. Use only supported aggregate metrics; no raw payloads, SQL text or secrets.
3. Rank contributors and identify evidence-backed candidates (e.g. scrape/retention/resource settings only if measurement warrants); explain expected trade-offs and comparable remeasurement.

## Acceptance and diagnostic negative

- Positive: monitoring overhead breakdown, documented coverage/health and prioritized candidate changes preserving accepted metrics, privacy and retained history.
- Negative/stop: data absent/stale, different collection scope, credential disclosure or proposed loss of required visibility. No direct edits to immutable `dev-e2` artifacts; later Changes must preserve historical artifact identity and explicit upgrade/recovery contracts.

## Receipt and closure

Record exact source SHA/dirty state, commands, actor, timestamps, profile/cluster/resource identities, workload and sampling conditions, measurements/units, gaps, failures, stop and cleanup results, evidence path and recommended follow-ups. No credentials or private payloads in evidence. Done requires an executed and reconciled result; otherwise preserve NOT RUN/Blocked and next action. Archive through the existing Task lifecycle.
