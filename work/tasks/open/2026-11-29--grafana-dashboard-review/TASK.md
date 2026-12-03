# TASK-OBS01 | Grafana dashboard usability and correctness review

**State:** Proposed / unselected; NOT RUN.
**Kind:** operational
**Requested by:** repository owner, 2026-11-29; execution not selected.
**Source SHA / fixture:** capture baseline `cd5935855a097721ed1410d1339bfd8141a0f846`; actual execution SHA, environment and exact bounded recipe to be frozen at selection. No fixture reserved.
**Evidence destination:** future runs under `evidence/runs/` when restored, or owner-designated store; historical rules at `git show 8e337b2:evidence/README.md`.

## Outcome and boundary

Audit the eight existing dashboards as operator interfaces and produce a prioritized improvement list, not a new architecture by default. No intended lasting source or normative-document diff. Measurements inform subsequent independently selected Changes; do not tune during this Task.

## Environment / preconditions / permission

- Existing dev E2 Grafana at the runbook-owned loopback endpoint; read-only browser/query review. No UI saves, provisioning edits, credential export, deployment or induced failures. Can run independently of the resource baseline; use its evidence if available.

## Procedure (proposed; freeze exact commands and deadlines before selection)

1. Read the [observability contract](../../../../docs/technical/platform/observability-native-infrastructure.md), [runbook](../../../../docs/runbooks/kubernetes-observability.md) and Git-owned dashboard JSON in `infra/platform/observability/dashboards/`. Inventory overview, nodes, Kubernetes, PostgreSQL, Temporal, storage, messaging/cache and observability dashboards.
2. Walk practical operator journeys: host memory pressure → service → Pod/container; PostgreSQL connection saturation/locks; Temporal activity/errors; storage/cache/messaging health; monitoring self-health. Check units, labels, defaults, time ranges, panel density, visual hierarchy, filters/drill-downs, duplicate panels and actionability. Cross-check representative panels against authoritative read-only Prometheus/native observations, including no-data/stale/unsupported distinctions; do not induce outages for this review.
3. Produce a prioritized panel-level list with dashboard UID/panel ID, observed issue, expected improvement, source/query evidence and acceptance criterion. Separate presentation issues from missing metrics or architectural limitations.

## Acceptance and diagnostic negative

- Positive: all eight dashboards reviewed or individually marked NOT RUN; specific operator journeys assessed, correct-versus-misleading panels identified and proposed improvements ranked.
- Negative/stop: missing credentials or telemetry, unsupported query, uncertain result, unapproved mutation. Missing data must not become healthy zero. Preserve existing coverage, privacy, stable navigation and exact artifact history; use small Changes for settled dashboard improvements, a compact Design only for material architecture changes.

## Receipt and closure

Record exact source SHA/dirty state, commands, actor, timestamps, profile/cluster/resource identities, workload and sampling conditions, measurements/units, gaps, failures, stop and cleanup results, evidence path and recommended follow-ups. No credentials or private payloads in evidence. Done requires an executed and reconciled result; otherwise preserve NOT RUN/Blocked and next action. Archive through the existing Task lifecycle.
