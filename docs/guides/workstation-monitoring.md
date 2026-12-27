# Find what used your workstation's resources

**Type:** guide. **Task:** Read what the workstation monitor recorded over a time range: memory, processes, and containers or Pods. **Reader:** a contributor investigating slowness, memory pressure or a crash on their own workstation.

What the monitor records, and how it measures, is in its [requirements](../../infra/monitoring/REQUIREMENTS.md).

## Prerequisites

- The monitor is installed and active on your workstation. Its [operating section](../../infra/monitoring/README.md#operating) covers installing and activating it.
- `<start>` and `<end>` are absolute UTC times in ISO 8601, for example `2026-11-24T18:00:00Z`. The window is at most 90 days.
- `<export-dir>` is a directory outside the repository, or a git-ignored path.

## Steps

1. **Check coverage.**

   ```sh
   pnpm infra:monitor:status
   ```

   Expected: the heartbeat age and any empty streams. `companion: gap` means that the recorder has been silent.

2. **Report a time range.**

   ```sh
   pnpm infra:monitor:report --last 30m
   python3 infra/monitoring/report.py --json report --from <start> --to <end>
   ```

   Expected: a summary of the window. In JSON, read `partialRange`, the segment `gaps`, the source timestamps and `correlationNote`. Use the layers as follows:

   | Layer | Field | Meaning |
   | --- | --- | --- |
   | Host memory | `host.MemAvailable` | Observed mean and retained minimum; peaks shorter than the sample interval can be missing |
   | Top processes | `process.pssTop` | Proportional memory (PSS) of single processes. `rssTop` and `cpuTop` are empty today |
   | Nested runtime | `runtime.docker`, `pods`, `cgroups` | Containers, Pods and control groups. These lists are empty today |

   The native Netdata dashboard is at `http://127.0.0.1:19999`.

3. **Export the range, if you need to share it.**

   ```sh
   pnpm infra:monitor:export --from <start> --to <end> --out <export-dir>
   ```

   Expected: a sanitized bundle with a manifest, the events, the supplemental records and a small CSV summary, capped at 100 MiB. Missing optional streams are listed under `partialSources`. The export redacts what looks like a secret, and refuses kubeconfig contents, raw atop data, and process arguments or environment.

## Result

You have a report for the window with its coverage stated. Overlapping timestamps are evidence that events happened at the same time, not that one caused the other. Do not rank causes from timestamps alone.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| A gap in the window | WSL was shut down. Collection stops with it | None; the data does not exist. The report does not name this gap yet; compare the times of the records |
| `companion: gap` stays with a growing `heartbeatAge`, and the log of the service (`journalctl -u offscreen-monitor@$USER`) repeats `writer already active for stream` | The recorder ended in a crash, and what it left behind refuses every new start | None yet ([REC-7](../../infra/monitoring/REQUIREMENTS.md#defects-to-fix)); nothing is recorded until it is repaired |
| Every runtime cycle reports a `collector.worker` gap with `errorCode` `runtime` | A runtime command was left unconfirmed, and its child processes may still be running | Before restarting the collector, find and end leftover Docker, kind, kubectl or cgroup-probe processes that it started (`ps -eo pid,pgid,etimes,args`) |
| Linux `MemTotal` is smaller than the machine's RAM | WSL has its own memory limit | Read Linux, Docker and Windows host memory as separate figures |
| Retention is shorter than expected | Actual retention depends on disk and settings | Read `oldest` under `storage` from `python3 infra/monitoring/report.py --json status` |
