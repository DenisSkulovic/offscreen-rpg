# TASK-RES01 | Local WSL and Kubernetes resource baseline

**State:** Proposed / unselected; NOT RUN.
**Kind:** operational
**Requested by:** repository owner, 2026-11-29; execution not selected.
**Source SHA / fixture:** capture baseline `cd5935855a097721ed1410d1339bfd8141a0f846`; actual execution SHA, environment and exact bounded recipe to be frozen at selection. No fixture reserved.
**Evidence destination:** future runs under `evidence/runs/` when restored, or owner-designated store; historical rules at `git show 8e337b2:evidence/README.md`.

## Outcome and boundary

Rank actual RAM/CPU consumers across the whole local environment; identify the first useful tuning targets. No intended lasting source or normative-document diff. Measurements inform subsequent independently selected Changes; do not tune during this Task.

## Environment / preconditions / permission

- Both existing Kind profiles (`kind-offscreen-dev`, `kind-offscreen-release`) and the shared WSL host, read-only; record actual deployed/parked slot and service inventory. Owner-stated WSL allocation is 20 GiB; verify actual capacity and available memory at execution. No start/stop, new workload, upgrade or port conflict repair.
- Dev E2 has node/Pod/container metrics; release E1 is not assumed to offer equivalent series. Use a supported native read-only alternative where available, otherwise mark that coverage NOT RUN.

## Procedure (proposed; freeze exact commands and deadlines before selection)

1. Record clean source SHA, exact contexts/cluster identities, node/Pod/container identity, image, requests/limits, readiness, restarts and workload state. Measure WSL memory/swap/available memory and Docker/Kind/host overhead without double counting nested cgroups.
2. Use existing [observability runbook](../../../../docs/runbooks/kubernetes-observability.md) (`pnpm obs:connect --queries`) and verified node/Pod/container working-set and CPU series from the [Nodes](https://github.com/DenisSkulovic/offscreen-rpg/blob/cf06088f5cc434188686e40cf66eed79c130570d/infra/platform/observability/dashboards/nodes.json) and [Kubernetes](https://github.com/DenisSkulovic/offscreen-rpg/blob/cf06088f5cc434188686e40cf66eed79c130570d/infra/platform/observability/dashboards/kubernetes.json) dashboards. At selection freeze a bounded sampling window and cadence; capture idle and ordinary-use windows where available, min/median/p95/peak and missing coverage. Use `kubectl --context <verified-context> get pods -A` for native inventory, not as memory evidence.
3. Rank consumers by actual working set and contribution to host pressure. Separate steady state, startup peaks (if naturally observed), requests, limits and cache. Record host available memory separately from Pod totals; no summing host + nested metrics.

## Acceptance and diagnostic negative

- Positive: reproducible ranked inventory by namespace/service/container, both cluster dispositions, host headroom and justified next targets; unknown/stale/absent explicitly identified.
- Negative/stop: wrong cluster, stale or missing metric, mixed workload windows, unsupported release coverage, ambiguous aggregation or unapproved mutation. Report partial results rather than invent zero.
- Re-run this same measurement after each selected tuning Change under comparable conditions; create further targeted profiling Tasks only where the census warrants them.

## Receipt and closure

Record exact source SHA/dirty state, commands, actor, timestamps, profile/cluster/resource identities, workload and sampling conditions, measurements/units, gaps, failures, stop and cleanup results, evidence path and recommended follow-ups. No credentials or private payloads in evidence. Done requires an executed and reconciled result; otherwise preserve NOT RUN/Blocked and next action. Archive through the existing Task lifecycle.
