# Workstation monitoring install tree

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

`offscreen-monitor-managed: v1`

Python companion modules under this directory install to `/usr/local/lib/offscreen-monitor` via `install.sh`.

| Module | Role |
| --- | --- |
| `host.py`, `processes.py`, `storage.py`, `collector.py`, `records.py` | INF44 host windows, safe processes, JSONL retention |
| `runtime.py` | Explicit Docker context / Kind identity and docker snapshots |
| `kube.py` | Read-only kubelet summary, pod identity/events, cgroup collector |
| `cgroup_probe.sh` | Read-only cgroup v2 peak/events probe (stdin 64-hex CRI IDs) |
| `install.sh`, `config/`, `systemd/` | Guarded plan/apply install assets |

Source acceptance runs the full Python suite under `infra/monitoring/tests/` plus staged `install.sh --apply --confirm` in `OFFSCREEN_MONITOR_FIXTURE=1` temp roots. Composition proof invokes the real installed `collector.py --config` entrypoint (fixture mode only), asserts timestamped `host_window` records, process snapshots, health coverage, SIGTERM flush, and restart session rollover in the same state root.

Supplemental records use `schemaVersion=1`. The schema admits nine kinds (`records.py::RECORD_KINDS`): the collector modules emit `host_window`, `host_rollup`, `process_snapshot`, `docker_snapshot`, `pod_snapshot`, `cgroup_snapshot`, `coverage` and `health`, and `operation-event.mjs` emits `operation` records for instrumented entrypoints ([v1 contract](../../docs/system/platform/workstation-observability.md#clock-schema-and-measurement-semantics-v1)); [INF47](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/changes/archive/2026-11/platform-operations/2026-11-24--inf47-historical-observability-queries/CHANGE.md) landed historical `pnpm infra:monitor:status|report|export` on top of these streams without changing the v1 field contract (live query separately authorized).

Live native Netdata package install, systemd activation, nested daemon visibility, and live dbengine tier counts are **not** established by source-only proof and remain separately operator-authorized.
