# Open standalone Tasks

DXK-FINAL cancelled and archived 2026-11-27; legacy gameplay proof retired.

**No standalone Tasks selected.** [Selection](../../QUEUE.md) · [Task standard](../README.md) · [template](../TEMPLATE.md).

## Worker Runtime E1 and DER-E1 native qualification (2026-11-29, updated 2026-11-30)

| Task | Outcome | State |
| --- | --- | --- |
| [TASK-WR-NATIVE](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/tasks/open/2026-11-29--wr-e1-native-qualification-matrix/TASK.md) | Full original WR-E1-06 native matrix on one owned `dev-N` slot | Proposed / unselected; not started; source prerequisites corrected by DER-E1, remaining watcher, orchestration, duration and proof issues recorded; fresh owner authorization required |

## Local resource efficiency and observability (2026-11-29)

Owner requests durable capture for later work, not immediate execution. Proposed Tasks remain unselected; select and freeze exact run inputs, evidence and authority before dispatch. No new Design needed for measurement or settled configuration/presentation improvements. A lasting tuning or dashboard edit is a separate Change; repeat comparable measurement after it. The 20 GiB WSL allocation is shared across both Kind profiles and host overhead.

| Task | Outcome | State |
| --- | --- | --- |
| [TASK-RES01](2026-11-29--local-resource-baseline/TASK.md) | Local WSL and Kubernetes resource baseline | Proposed / unselected |
| [TASK-RES02](2026-11-29--postgres-connection-capacity/TASK.md) | PostgreSQL connection and resource measurement | Proposed / unselected |
| [TASK-RES03](2026-11-29--temporal-resource-profile/TASK.md) | Temporal per-service resource profile | Proposed / unselected |
| [TASK-RES04](2026-11-29--observability-resource-profile/TASK.md) | Observability stack resource profile | Proposed / unselected |
| [TASK-OBS01](2026-11-29--grafana-dashboard-review/TASK.md) | Grafana dashboard usability and correctness review | Proposed / unselected |

Start with RES01 for broad memory ranking; RES02 is independent and may be scheduled later. RES03 and RES04 use the comparable baseline to focus investigation. OBS01 can proceed independently. Profile application or other platform services in separately selected follow-up Tasks if the baseline identifies them as useful targets. Do not manufacture tuning packets before measuring.

This index does **not** select anything. Proposed, Ready, In-progress and Blocked can all stay open. Mark Done only with actual execution result and durable evidence; owner cancellation records reason without execution credit.
