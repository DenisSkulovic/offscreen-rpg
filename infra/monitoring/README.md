# Workstation monitoring install tree

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md). Reading what the monitor recorded is the [workstation monitoring guide](../../docs/guides/workstation-monitoring.md).

`offscreen-monitor-managed: v1`

The Python companion modules in this directory are installed to `/usr/local/lib/offscreen-monitor` by `install.sh`.

| Module | Role |
| --- | --- |
| `host.py`, `processes.py`, `storage.py`, `collector.py`, `records.py` | Host windows, safe process snapshots, JSONL retention |
| `runtime.py` | Explicit Docker context and Kind identity, Docker snapshots |
| `kube.py` | Read-only kubelet summary, Pod identity and events, cgroup collector |
| `cgroup_probe.sh` | Read-only cgroup v2 peak and events probe (64-hex CRI IDs on stdin) |
| `report.py`, `export.py` | `pnpm infra:monitor:status`, `infra:monitor:report` and `infra:monitor:export` |
| `operation-event.ts`, `operation-identity.ts`, `operation-entrypoint.ts` | `operation` records for instrumented entrypoints; not installed |
| `install.sh`, `config/`, `systemd/` | Guarded plan and apply: Netdata configuration (dbengine tiers, loopback bind, telemetry and cloud off) and the companion unit `offscreen-monitor@.service` |

Supplemental records use `schemaVersion=1`. The kinds are listed in `records.py::RECORD_KINDS`, and their meaning is in [what a figure means](REQUIREMENTS.md#what-a-figure-means).

The tests are the Python suite under `tests/`. It includes a staged `install.sh --apply --confirm` under `OFFSCREEN_MONITOR_FIXTURE=1` temporary roots, which runs the installed `collector.py --config`. `pnpm exec turbo run test:integration:infra` and `pnpm infra:verify --suite diagnostic` run it. The operation records have Vitest cases beside it. A Python case names the statements it proves in its first line; [`python.integration.ts`](tests/python.integration.ts) repeats them in its title, where the trace check reads them.

## Operating

Plan as your own workstation user. Applying needs root and names that user, for whom the recorder will run.

**Prerequisites:**

- Linux with systemd as PID 1. On WSL2, systemd must be enabled.
- Netdata Agent v2, installed from a trusted distribution or vendor package. This repository adds no package repository.
- `python3` 3.9 or later.
- `HOME` is an absolute path and not a symlink.

If a prerequisite is missing, `install.sh` reports `BLOCKED` and names it.

1. **Plan.** This step is read-only.

   ```sh
   bash infra/monitoring/install.sh --plan
   ```

   Expected: the destinations are printed (`/usr/local/lib/offscreen-monitor`, `/etc/offscreen-monitor/<user>.json`, `~/.local/state/offscreen-monitor` and the systemd unit). It refuses when it finds a Netdata configuration or unit without the `offscreen-monitor-managed` marker, or another listener on `127.0.0.1:19999`.

2. **Apply.**

   ```sh
   sudo bash infra/monitoring/install.sh --apply --confirm --user "$USER"
   ```

   Expected: the companion tree, the per-user configuration and the unit are installed. An existing Netdata configuration that the installer does not own is not overwritten, unless you have backed it up and pass `--netdata-replace`. The installer does not enable `wsl.conf` or privileged collectors. Docker and the cluster are observed only when `OFFSCREEN_MONITOR_DOCKER_CONTEXT` and `OFFSCREEN_MONITOR_KUBECONFIG_PATH` are set for the command, after `sudo`; set them again on every apply, because an apply without them switches both off.

3. **Activate.**

   ```sh
   sudo bash infra/monitoring/install.sh --apply --confirm --user "$USER" --activate
   ```

   Expected: `offscreen-monitor@$USER.service` is enabled and started. Netdata answers on `http://127.0.0.1:19999` with dbengine tiers, and `~/.local/state/offscreen-monitor/capability-manifest.json` is written. A missing capability reports `BLOCKED`.

Stopping the service does not delete recorded data. Never clear the Netdata database to fix a query.
