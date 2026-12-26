# Workstation monitoring requirements

**Type:** component requirements. **Owns:** what the workstation flight recorder (the native Netdata Agent and the Python companion in this directory) records, how it measures, what it keeps private and how it bounds itself. **Does not own:** application and platform telemetry ([infra/platform/observability](../kubernetes/platform/observability/REQUIREMENTS.md)), operation ([operating](README.md#operating) and the [workstation monitoring guide](../../docs/guides/workstation-monitoring.md)), or the v1 record schema itself, which is the [`records.py`](records.py) source.

## Purpose

Persistent workstation evidence, independent of any development attempt: sub-second memory observations, peaks, attribution, historical queries and explicit blind spots, for the operator diagnosing the local machine. It is workstation infrastructure, not application telemetry.

## Required behavior

- **Continuous recording** from native host collectors, plus only the supplemental evidence native metrics cannot provide: sub-second host memory windows, safe process identity, nested Docker and Kind snapshots, operation correlation and coverage. Recording survives collector and distribution service restarts.
- **Attribution with exact scope.** Process, container and pod observations carry their identity and parent scope, and are never joined on a reused PID or name alone.
- **Historical query and export** over stable installed state, not worktree-specific history, through the status, report and export commands and the local native dashboard. Reports state evidence and coverage per source and time, resource peaks with their exact scope, overlapping operation spans and top consumers per layer, and report unsupported data as unknown. A report correlation is temporal, not causal.
- **Explicit coverage.** WSL shutdown or suspend, clock changes, Docker daemon loss, inaccessible `/proc`, kubeconfig denial, collector crash and storage pressure appear as unknown coverage or gaps.
- **Guarded installation.** Plan is read-only; apply needs explicit confirmation; host installation and service activation are separately authorized.

### Measurement semantics

- **Records.** Every supplemental record follows the versioned v1 contract: kind, collector session, source, scope (installation, boot and runtime boundary), wall time and monotonic time captured together, and a per-stream sequence, with explicit units.
- **Clocks.** Intervals use monotonic time; the cross-process timeline uses wall time with explicit clock-jump detection. A reboot or clock discontinuity separates segments.
- **Identity keys.** A process is keyed by scope, PID and start time; a container by its daemon identity and full container ID; a pod by cluster, namespace and pod UID; a container restart by its full runtime ID and start time.
- **No false sums.** Parent and descendant control groups, a Docker node and its pods, resident and cache memory, and the WSL guest and the Windows VM are never summed. Usage, working set, resident and proportional memory are separate measures.
- **Fast host windows.** Host memory is sampled on a fixed monotonic slot grid within one-second windows. Each slot is decided once: a late visit marks it missed, and no sample is manufactured, caught up or moved to another slot. Wholly skipped windows produce one coverage record naming the missing interval, inferring no cause. Partial windows, including the active one at shutdown, are flushed with a reason.
- **Rollups.** Minute and hour rollups preserve minimum, maximum, sum, count, expected and observed counts and coverage; partial buckets are explicit and empty buckets are not emitted. Means merge by sums and counts, never as an average of means. A historical aggregate counts each sample once, selecting the finest non-overlapping evidence; ambiguous evidence is disclosed as incomplete coverage, never counted twice or dropped silently.
- **Peaks.** A highest observed sample is an observed maximum, not a kernel peak. Kernel high-water marks are labelled with their scope and never reset. Cumulative counters and discrete events are separate evidence; a counter reset or a new identity is reported as a reset, never as a negative rate.
- **Native series.** Native rate charts are interval averages, not instantaneous maxima. Where the native store does not expose sample counts or coverage at a resolution, they are reported unavailable, not inferred.
- **Runtime evidence.** Docker, kubelet, pod and control-group observations are read only through verified identities (below), keep their source timestamps, and report stale or repeated timestamps as such. When control-group mapping is unavailable, summary metrics are kept and the gap is disclosed.

### Runtime commands

Every Docker, Kind, kubectl and control-group probe command:

- runs directly from its argument vector, without a shell, in its own process session, with empty input unless the caller supplies bytes;
- has one absolute monotonic deadline covering input, output and exit; anything observed after the deadline is a timeout;
- retains at most a bounded amount of combined output, enforced while reading, and never spools it to disk;
- succeeds only when exit status 0, end of both streams and the output budget were all observed before the deadline. Failed, timed-out or overflowing output is never parsed and never becomes evidence; the sampler records its coverage classification, and stderr, raw output and inspect bodies are never persisted;
- is cleaned up on every exit path by killing its local process group, closing its pipes and reaping it within a short bound, signalling the group only while the command is unreaped.

If a command cannot be reaped after its group was signalled, no further runtime command starts until it is reaped. If the group signal fails for another reason, the result is discarded, the former group is never signalled again and runtime collection stops for the rest of the session. In both cases host recording continues, each refused runtime cycle is disclosed as a gap, and no retry runs faster than the cadence.

### Local Docker identity

- **Endpoint.** Each Docker cycle resolves the configured context to its endpoint and accepts only a local Unix socket at an absolute normalized path, capturing its device, inode and change time. Any other endpoint or a malformed answer is unreadable coverage; a missing socket is daemon-absent coverage. There is no fallback to another context or endpoint.
- **Environment.** Ambient Docker host, context and TLS settings are removed from every runtime command.
- **Binding.** Every daemon command of a cycle names the resolved endpoint explicitly.
- **Daemon identity.** A validated daemon identifier is required before any container command, and Docker evidence is scoped by context and daemon identity, so evidence from different daemons never shares a scope.
- **Replacement detection.** Before a cycle's evidence is accepted, the endpoint is checked again for the same daemon identity and the same socket identity; a change discards the cycle's staged snapshots and records coverage, without retry.
- **Kind inventory.** The node containers of the monitored Kind cluster (`offscreen-release`) are accepted only as exactly the expected control-plane and worker, each with a unique full ID, that cluster's label, the role its name states, running, and the control-plane's expected loopback API publication. Anything else refuses Kubernetes and control-group probes. A node's full container ID is its identity.
- **Node execution.** Control-group probes run only when the daemon identity and every node ID equal those verified at collector start, and are addressed by full ID, never by name.
- **Never persisted:** endpoints, raw context inspection, the environment, raw daemon information or inspect bodies.

## Invariants

- **Independent.** No dependency on the applications, Kind, Node or pnpm builds, a remote metrics store or Kubernetes monitoring. The collector adds no Grafana, Prometheus or OpenTelemetry stack of its own; separate native cluster observability is not prohibited.
- **Honest.** Missing, unreadable, timed-out, unsupported, stale and absent are distinguished: no missing-to-zero, forward fill across gaps, fabricated precision or fabricated history. An observed maximum is not a kernel peak, a report correlation is temporal and not causal, and Linux `MemTotal` is not Windows physical RAM.
- **Private.** Never persist full command lines, argv, environment, working directories, raw inspect bodies, request logs, credentials or application data. Raw process accounting logs only after explicit acknowledgement, never exported. Exports contain only normalized allowlisted data, no secrets and no raw argv, and are written only to an explicit path outside the tracked tree.
- **Least privilege, local only.** Runs as the operator; no added root or Docker socket permission, container privilege or cluster installation. The native dashboard is loopback-only, with no cloud claim, streaming or anonymous vendor telemetry. Docker and the exact local Kind context are read-only, never the ambient context or production or staging endpoints. No WSL or Docker restart and no `.wslconfig` change. Installed configuration holds paths and identities, never copied credential content.
- **Safe under pressure.** Storage pressure suspends optional samplers and keeps health and coverage; cleanup removes only owned closed segments, never active segments, links, files outside its root, vendor databases or unrelated data. Critical memory pressure suspends optional nested sampling with explicit coverage and changes no admission guard or cluster state.
- **Stable record format.** Supplemental records and exports follow the versioned v1 contract; streams are append-only with one writer each and tolerate a truncated last line, recording the crash-tail uncertainty.

## Bounds

- **Objective:** observer overhead (native agent and companion combined), against a comparable idle baseline: median CPU at most 1% of one logical core, p95 at most 5% of one core, and at most 300 MiB incremental private memory. If exceeded, the measured cost is reported and resolution is reduced openly, keeping fast memory and failure events where feasible.
- **Objective:** total storage stays within its configured target; optional high-cardinality samplers stop on sustained excess or low free disk while health and coverage continue. The storage budgets, cadences, segment sizes and record size are policy in the installed configuration ([`config/`](config/)) and the companion source.
- **Limit:** a single export is capped and refuses incomplete output unless the window is narrowed explicitly.
- Every command and its output are bounded, subprocesses never accumulate, and no retry runs faster than the cadence.

## Best effort

Sampling at the selected cadences: a missed deadline is skipped, never caught up, and an event shorter than the sampling interval can be missed and is disclosed. Vendor retention limits are soft.

## Not required

- Windows host metrics (a separate future boundary), custom eBPF or kernel modules, a replacement time-series database or custom dashboard, causal ranking, and a live rerun as a prerequisite for source acceptance.
- A hard bound on probe execution inside a Kind node: killing the local Docker client does not establish that a process started there has stopped.
- Authentication of the daemon or the Kubernetes API: a verified local socket, self-reported daemon identity and Kind labels do not prove that the daemon is not a forwarder, and a local Docker command does not authenticate the Kubernetes API.
