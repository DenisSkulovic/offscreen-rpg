# Change: local Docker authority and immutable node identity (MON-ID-01)

**State:** Done at source scope (2026-12-10). Independent built-result review of `c2f08ac01` (against main `67a1ae6d5`): REVISE on H01 (malformed endpoint path crashed composition), H02 (daemon replacement behind the same socket undetected) and H03 (stats response identity unchecked); the architecture, local endpoint binding, cleaned environment, Docker-based Kind inventory, node-ID addressing, boot identity ownership and sampler-state removal were accepted for continuation. Focused confirmation of `b144b6eb7` (against main `67a1ae6d5`): **ACCEPTED**; H01–H03 closed, including the socket ctime addition, staged restart observations, Docker and cgroup endpoint revalidation, exact stats response identity, v1 `idResolved` compatibility and the `NetworkSettings.Ports` projection; no Critical or High finding remains in scope. Squash join `1de3d24b3`. No live monitoring operation.
**Kind:** `implementation` (defect correction against unchanged requirements; the technical owner's local Docker identity contract written before production code).
**Approval and owner:** commissioned by the ChatGPT coordinator, 2026-12-10 (T01–T04, planner-observed HEAD `57ca5759e`); compact direct route.
**Planner admission:** compact direct work; this file alone carries impact and reconciliation.

> **Governing headings:** [Requirements](../../../../../docs/technical/platform/workstation-observability.md#requirements) (independent continuous recording; attribution with exact scope; explicit coverage; private; least privilege, local only, "never the ambient context"), the v1 [clock and schema semantics](../../../../../docs/technical/platform/workstation-observability.md#clock-schema-and-measurement-semantics-v1) ("container key=(Docker daemon ID or verified local context identity, full container ID)", "never join on reused PID/name alone") and [Persistence and limits](../../../../../docs/technical/platform/workstation-observability.md#persistence-and-limits) (the runtime command contract), now with the **Local Docker identity contract** written beneath that contract before production code.

## Baseline

Built on `origin/main` `81972e460`; merged `origin/main` `67a1ae6d5` (two unrelated Usage documentation commits) before publication. MON-CMD-01's bounded runner and both cleanup fences are unchanged.

## Outcome and motivation

The requirements already demanded local-only, exact-scope runtime evidence. The implementation did not deliver it (negative controls below, against `81972e460`):

- a configured Docker context name was trusted as a local target and passed as `--context` to every command; nothing checked that it resolved to a local endpoint;
- ambient `DOCKER_HOST` and `DOCKER_CONTEXT` reached every runtime command;
- the Kind inventory came from the ambient `kind` CLI, and the cgroup `docker exec` addressed the mutable node name;
- a short ps ID whose inspect returned a different container was recorded as an attributed sample of that other container, and stats were fetched for it;
- every daemon behind one context name shared one scope and one restart-detection map;
- an injected clock could carry a second boot identity (MON-RUN-01 L01).

## Design (as built)

**Contract first.** The technical owner now has a "Local Docker identity contract" (endpoint, environment, binding, daemon identity, Kind inventory, node execution, what is not established, never persisted). The runtime boundary, kubelet and cgroup sentences name the verified endpoint and node IDs, and the known gaps are reconciled (below).

**T01: one verified local endpoint per cycle.**

- `resolve_docker_endpoint(context, run)`:
  - refuses a context name outside `[A-Za-z0-9][A-Za-z0-9_.+-]*` without running anything;
  - runs `docker context inspect CONTEXT --format '{{json .Endpoints.docker.Host}}'`;
  - accepts only a JSON string `unix://` followed by an absolute, normalized, printable path (no NUL, control character or lone surrogate, so nothing unrepresentable reaches `os.stat` or a subprocess) that `os.stat` shows to be a socket; an `OSError` or `ValueError` from that stat is a missing socket, never an exception out of the sampler;
  - captures the socket's `(device, inode, ctime)` as `socket_id`;
  - then reads `docker --host ENDPOINT info --format '{{json .ID}}'`, accepting 1–128 characters of `[A-Za-z0-9:_.-]`.
  - Any failure becomes coverage. A missing CLI, a missing socket or a daemon that cannot be connected to is `daemon_absent`; permission denied is `denied`; malformed or remote input is `unreadable`. No daemon command runs and there is no fallback.
- `DockerEndpoint(host, daemon_id, socket_id).args(...)` prefixes `--host ENDPOINT`. The Docker sampler resolves once per 5 s cycle and every `ps`, `inspect` and `stats` of that cycle uses that object. The context is not resolved again within the cycle.
- **Replacement detection (H02).** `confirm_docker_endpoint(endpoint, run)` re-reads `docker --host ENDPOINT info` and then stats the socket again. The daemon ID must be unchanged and the socket must still have the captured `socket_id`. The Docker sampler calls it after the cycle's last command, and before accepting a successful empty listing as well. On failure the cycle's snapshots are discarded and one coverage record is written instead (`stale` for a changed identity or socket, or the `info` failure class), scoped `docker:CONTEXT` because no daemon is verified. Restart observations are staged in a per-cycle map and committed to `_started_at` only after confirmation. There is no retry. The ctime is part of `socket_id` because on ext4 a socket recreated at the same path got the same inode number immediately (observed on this workstation), so `(device, inode)` alone missed the replacement. A `chmod` or `chown` of the socket mid-cycle therefore also discards that cycle, which is the conservative direction. The checks run over separate CLI connections, so a swap and restore between two checks, or a forwarder behind an unchanged socket, is not detected; the technical doc states this residual race.
- **Environment.** `runtime_command_environment()` is the operator environment minus `DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_TLS`, `DOCKER_TLS_VERIFY` and `DOCKER_CERT_PATH`; `DOCKER_CONFIG` and `PATH` are kept. `run_bounded_command` gained one `env` parameter passed to `Popen`; both adapters (`default_command_runner`, `kube.default_cgroup_stdin_runner`) pass the sanitized environment. Containment is unchanged.
- **Scope.** Docker evidence is scoped `docker:CONTEXT:DAEMON_ID`. Coverage recorded before a daemon is verified keeps `docker:CONTEXT`. The record still carries `docker.context` for display.

**T02: Kind inventory from Docker, exec by immutable ID.**

- `discover_kind_nodes(profile, endpoint, run)` runs two commands on the verified endpoint:
  - `ps --all --no-trunc --filter label=io.x-k8s.kind.cluster=offscreen-release --format '{{.ID}}'`;
  - one `inspect --format KIND_NODE_INSPECT_FORMAT ID…` (ID, name, cluster and role labels, running state, and the effective publication `json (index .NetworkSettings.Ports "6443/tcp")`, not the configured `HostConfig.PortBindings`).
- It returns `KindInventory(daemon_id, nodes=(KindNode(name, container_id), …))` only when all of these hold:
  - exactly two unique 64-hex IDs;
  - each inspected ID equals the requested one;
  - the names are exactly `offscreen-release-control-plane` and `offscreen-release-worker`;
  - the cluster label is right, and the role label matches the name;
  - every node is running;
  - the control-plane publication is exactly `[{"HostIp": "127.0.0.1", "HostPort": "6443"}]` and the worker has none (`null`).
- `verify_local_runtime` runs it after the kubeconfig identity check. `RuntimeState.kind` replaces the name list. Kubelet summaries and pod mapping use `node.name`. The cgroup sampler uses the inventory.
- **Admission at the cgroup boundary.** `CgroupCollector._admit_nodes` resolves the endpoint once for the cycle. It refuses (`skipped` coverage) when that fails, when the daemon ID differs from the verified one, when the inventory read fails, when the inventory is not equal to the verified one (same daemon, names and IDs), or when `confirm_docker_endpoint` fails after the inventory read, so no `docker exec` runs. The cycle then probes every due node, keeps the raw output, and confirms the endpoint again before any output becomes records. A failed confirmation returns `skipped` coverage and leaves the probe schedule, lifetime state and sequence unchanged; nothing is retried in the cycle. `cgroup_docker_exec_argv(endpoint, node)` is `--host ENDPOINT exec -i NODE_ID probe`; the name is never an argument. A node replaced after admission is therefore not reached; the exec fails on the vanished ID and is recorded as `unreadable`.
- Kubernetes API identity is not claimed. The kubeconfig check is unchanged and its gap stays open.

**T03: exact container identities.**

- `_parse_ps_rows` admits only rows of three fields whose first field is a lowercase 64-hex ID. Every other row is counted and makes the cycle partial. A listing of only malformed rows is partial coverage, not "no containers".
- `_safe_inspect` requires exactly one line whose first field equals the requested ID. It returns only start, state and image.
- Stats (H03) are fetched for that verified ID only, with `--no-trunc`, and accepted only as exactly one line holding one JSON object whose `ID` equals the full requested ID. A different, short or missing ID, several rows, a non-object or malformed JSON leaves `stats` null with `coverage.statsUnreadable` and the existing partial-coverage record.
- Restart detection is keyed by `(daemon ID, container ID)` inside `DockerSnapshotCollector`.

**T04: one boot identity.** `InjectableClock` now supplies time only; its `boot_id` field is removed, so an injected clock cannot carry a second identity. `collect_process_cycle_records` takes `boot_id`, and the collector passes its captured `state.boot_id`. `build_collector_from_config` no longer rebuilds the clock: the captured reading scopes the store, host, process and runtime records. An unreadable kernel identity stays `unknown-boot`.

**Removed:**

- `discover_kind_inventory`, with its `kind get clusters` / `kind get nodes` calls and per-name label inspects;
- `--context` on Docker commands; the name-addressed cgroup exec;
- short-ID admission: `_normalize_container_id`, `_DOCKER_SHORT_ID_RE` and the inspect-ID fallback (`inspect.get("id") or short_id`). The `docker.idResolved` field stays in valid snapshots as the constant `true`, for v1 compatibility;
- `_stats_in_flight` and `_last_stats_mono_ns`. Consumer inspection: the collector runs its workers sequentially in one thread, the flag was always reset within the same call, and the timestamp was written but never read;
- the collector-held `prior_container_started_at` map and its loop that scraped records to update it;
- `InjectableClock.boot_id` and the clock-rebuilding branch;
- the `kindNodes` and duplicate `kubeVerified` keys of the verification result (now `kind` and `kubeProbesPermitted`);
- `count_kubectl_probes`, a test-only helper in production code whose last caller this Change retired;
- the test fixtures' `kind` CLI answers, ad hoc Docker responders and `CgroupProbeRunner`, replaced by one fake Docker CLI (`tests/docker_fixtures.py`).

**Record shape (schemaVersion 1 unchanged):** `docker_snapshot` keeps `docker.idResolved: true`. `stats` is always present (`null` with `coverage.statsUnreadable` when unreadable). The Docker evidence scope gains the daemon ID. Report and export treat `scopeId` as an opaque string (checked).

**Line delta (`git diff --numstat` against `origin/main` `67a1ae6d5`):**

|                                                                                    | Added | Removed | Net  |
| ---------------------------------------------------------------------------------- | ----- | ------- | ---- |
| Production (`runtime.py`, `kube.py`, `collector.py`, `processes.py`, `records.py`) | 458   | 381     | +77  |
| Tests (including the new `docker_fixtures.py`, 251)                                | 1098  | 440     | +658 |
| Technical doc                                                                      | 15    | 5       | +10  |

The H01–H03 revision alone (against `c2f08ac01`): production +133/−79 (+54: `runtime.py` +86/−33, `kube.py` +47/−46); tests +225/−5 (+220); technical doc +6/−5.

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                                                                                                                                                                          | Related documents/maps to inspect                                                                         | Evidence/decision |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------- |
| Product   | unchanged: workstation monitoring has no product page                                                                                                                                                                                                                                                                                              | none                                                                                                      | n/a               |
| Technical | clarified (requirement unchanged): Local Docker identity contract under Persistence and limits; runtime boundary, kubelet and cgroup sentences name the verified endpoint and node IDs. Known gaps: Kind node ownership gap and injected-clock gap removed; target identity gap narrowed to the Kubernetes side; latched-verification gap reworded | runbook (unchanged: it names no Docker command), `infra/monitoring/README.md` (unchanged, still accurate) | review            |
| Code      | changed: `runtime.py`, `kube.py`, `collector.py`, `processes.py`, `records.py`. Negative: no `cgroup_probe.sh`, probe argument, report, export, installer, Kind infrastructure, schemaVersion or dependency change                                                                                                                                 | —                                                                                                         | `git diff --stat` |
| Tests     | new `docker_fixtures.py`; changed `test_runtime.py` (endpoint, snapshot, inventory), `test_cgroup.py` (node identity), `test_runtime_collector.py` (fake Docker, refused identity, boot identity); mechanical clock-argument removal in seven suites                                                                                               | —                                                                                                         | below             |

## Verification

The fake Docker CLI answers daemon commands only for a `--host` naming one of its daemons. It resolves `inspect`, `stats` and `exec` targets by full ID, then name, then unique prefix, as the real CLI does. Endpoints are real listening Unix sockets in a temporary directory.

| Required proof                                                                                                                                                                                                                                                                                                             | Test                                                                                                                                                                                                                                                           | Result |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1. Local Unix socket context accepted; `info`, `ps`, `inspect`, `stats` all name it with `--host`; no `--context`; the endpoint is not persisted                                                                                                                                                                           | `DockerEndpointTest.test_local_unix_socket_context_binds_every_daemon_command`                                                                                                                                                                                 | PASS   |
| 2. TCP, SSH, named pipe, relative, non-normalized, embedded NUL, lone surrogate, newline, missing socket, regular file, non-JSON, non-string and empty endpoints: coverage, no daemon command; invalid context names run nothing; the inventory and cgroup admission refuse the same way                                   | `test_non_local_or_malformed_endpoints_refuse_without_daemon_commands`, `test_invalid_context_name_runs_nothing`, `KindInventoryTest.test_unresolved_endpoint_refuses_without_listing_nodes`, `CgroupNodeIdentityTest.test_unresolvable_endpoint_refuses_exec` | PASS   |
| 3. Ambient `DOCKER_HOST`, `DOCKER_CONTEXT`, `DOCKER_TLS`, `DOCKER_TLS_VERIFY` and `DOCKER_CERT_PATH` never reach a real child through either production adapter; `DOCKER_CONFIG` and argv are kept                                                                                                                         | `test_ambient_connection_overrides_never_reach_runtime_commands` (real executable on `PATH`)                                                                                                                                                                   | PASS   |
| 4. Context repointed to another daemon mid-cycle: every remaining command names the first endpoint; only its container is sampled                                                                                                                                                                                          | `test_context_mutation_after_resolution_cannot_redirect_the_cycle`                                                                                                                                                                                             | PASS   |
| 5. The same container ID on two daemons: distinct scopes, no shared restart state; a real restart on one daemon is still detected. A changed daemon refuses the cgroup exec                                                                                                                                                | `DockerSnapshotTest.test_restart_detection_and_daemon_identities_never_share_state`, `CgroupNodeIdentityTest.test_changed_daemon_identity_refuses_exec`                                                                                                        | PASS   |
| 6. Exact inventory verified with IDs; foreign label, wrong role, extra, missing, foreign name, duplicate name, stopped, API on `0.0.0.0`, on another port, unpublished, or on the worker; short, duplicate or mismatched IDs: no inventory, Kubernetes and cgroup probes refused                                           | `KindInventoryTest` (4 tests, 13 subcases)                                                                                                                                                                                                                     | PASS   |
| 7. Node replaced before the cycle: skipped, no exec. Replaced after admission: the exec names only the verified ID, the replacement is never reached, `unreadable`                                                                                                                                                         | `CgroupNodeIdentityTest.test_node_replaced_before_the_cycle_is_never_executed`, `test_node_replaced_after_admission_is_not_reached_by_name`, `test_verified_node_is_probed_by_full_id`                                                                         | PASS   |
| 8. Short, upper-case, `sha256:`-prefixed, malformed and inspect-mismatched IDs: no attributed sample, partial coverage, inspect only of full IDs, stats only for the verified ID; multi-line inspect refused; only malformed rows is partial                                                                               | `test_short_malformed_or_mismatched_ids_are_never_attributed`, `test_multiline_inspect_is_not_attributed`, `test_listing_of_only_malformed_rows_is_partial_not_empty`                                                                                          | PASS   |
| 9. A clock cannot carry a boot identity; the composed collector scopes fast, process, health and event records by the captured boot only; unreadable kernel identity stays `unknown-boot`                                                                                                                                  | `CapturedBootIdentityTest` (2), `InjectableClockTest.test_clock_carries_no_boot_identity_and_scope_uses_the_given_boot`                                                                                                                                        | PASS   |
| 10. Missing Docker CLI and a refused daemon identity: Docker, Kind and cgroup evidence refused, host windows continue                                                                                                                                                                                                      | `test_missing_commands_keep_host_collection`, `test_refused_daemon_identity_keeps_host_collection`, `test_missing_or_refused_daemon_identity_refuses_container_commands`                                                                                       | PASS   |
| 11. Bounded command, cleanup fences, low memory, report/export and installed composition                                                                                                                                                                                                                                   | existing suites                                                                                                                                                                                                                                                | PASS   |
| H01. Context answers an absolute `unix://` path with an embedded NUL, through the composed collector: no `os.stat` of it, no daemon command, no exec, `unreadable` coverage, no worker gap, host windows continue                                                                                                          | `RuntimeCollectorFixtureTest.test_endpoint_path_with_embedded_nul_is_unreadable_coverage`                                                                                                                                                                      | PASS   |
| H02. Daemon swapped behind the same socket after `info`, with an overlapping container ID: no snapshot, `stale` coverage in the unverified scope, and the next genuine cycle shows no false restart. Socket replaced or removed mid-cycle; confirmation `info` refused; empty listing from a swapped daemon: all discarded | `DaemonReplacementTest` (4 tests)                                                                                                                                                                                                                              | PASS   |
| H02 (cgroup). Daemon or socket replaced while the probe runs: output discarded, state untouched; daemon replaced after the inventory read: no exec; a stable daemon resolves the context once and runs `info, ps, inspect, info, exec, info` on the same endpoint                                                          | `CgroupNodeIdentityTest` (4 new tests)                                                                                                                                                                                                                         | PASS   |
| H02 (unchanged behaviour). Context repointing mid-cycle and stable-daemon sampling                                                                                                                                                                                                                                         | proofs 1, 4, 5                                                                                                                                                                                                                                                 | PASS   |
| H03. Stats naming another full ID, a 12-character ID, no ID, two rows, the same row twice, a JSON array, malformed JSON: `stats` null, `statsUnreadable`, partial coverage; the matching full ID is accepted and the call carries `--no-trunc`                                                                             | `DockerSnapshotTest.test_stats_must_name_exactly_the_requested_full_id`                                                                                                                                                                                        | PASS   |

**Negative evidence** (an uncommitted control script run against `git archive` of `81972e460` and against this candidate):

| Control                                                          | Base `81972e460`                                                                  | This candidate                             |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------ |
| Context `remote-tcp`, never resolved                             | every command `--context remote-tcp`                                              | only `context inspect`; refused            |
| ps lists short `aaaaaaaaaaaa`; inspect answers container `eeee…` | **snapshot attributed to `eeee…`**, `idResolved: true`, stats fetched for `eeee…` | no snapshot, no stats                      |
| Kind inventory                                                   | **`kind get clusters`, `kind get nodes`**, then Docker                            | Docker on the verified endpoint only       |
| Cgroup exec argv                                                 | **`--context remote-tcp exec -i offscreen-release-control-plane …`**              | `--host unix://… exec -i <full node ID> …` |
| Child environment with ambient overrides                         | **`DOCKER_HOST=tcp://remote:2376`, `DOCKER_CONTEXT=remote`**                      | none                                       |
| Injected clock `boot-conflicting`, kernel `boot-kernel`          | **process scope `i:boot-conflicting:host`, host scope `i:boot-kernel:host`**      | the clock refuses a boot identity          |

**H01–H03 negative controls against `c2f08ac01`** (the new tests and fake run in a temporary detached worktree of that commit, removed afterwards; and a control script for the swap):

- H01: the endpoint unit case and the composed collector both raise `ValueError: embedded null byte`; the lone-surrogate case raises `UnicodeEncodeError`; the newline path is accepted as a missing socket.
- H02: a daemon swapped after `info` behind the same socket produced **a `docker_snapshot` scoped to daemon-a carrying daemon-b's start time**, and the next real daemon-a cycle reported **`staleIdentity: true`**. With the revision: one `stale` coverage record, and `staleIdentity: false`. The socket replacement, removal, failed confirmation and empty-listing cases were all accepted. The cgroup probe output after a daemon or socket replacement became evidence (`gap`, not `skipped`), and a stable cycle ran no confirmation (`info, ps, inspect, exec`).
- H03: all five identity cases attributed the foreign measurements (`pids: 9`); the stats call had no `--no-trunc`.
- Local reconciliation: `idResolved` was absent from snapshots.

**Suites (`infra/monitoring`, each `tests/test_*.py` run with `python3 -m unittest`, counts summed from the actual results):** all 11 PASS, 246 tests:

| Suite                    | Tests |
| ------------------------ | ----- |
| `test_cgroup`            | 29    |
| `test_collector`         | 26    |
| `test_export`            | 16    |
| `test_host`              | 14    |
| `test_install`           | 16    |
| `test_kube`              | 13    |
| `test_processes`         | 12    |
| `test_report`            | 36    |
| `test_runtime_collector` | 13    |
| `test_runtime`           | 54    |
| `test_storage`           | 17    |

**Other checks:**

- `pnpm check:structure`: PASS against `origin/main`.

**Proof limits:**

- **Not run:** Docker, Docker Desktop, Kind, kubectl, the cgroup probe; no live collector or installation. The Docker and Kind projections (`{{json .Endpoints.docker.Host}}`, `{{json .ID}}`, the Kind label and `NetworkSettings.Ports` projection, and the `stats --no-trunc` `ID` field) are written from Docker and Kind documentation and are exercised only against the fake CLI. In particular, an unpublished worker port is assumed to render as `null`.
- **Socket check is a stat, not a connection.** A verified Unix socket does not show that the daemon behind it is not a forwarder to another host. Replacement detection is observable, not atomic: each command is its own CLI connection, so a swap and restore between two checks is not seen. Socket ownership is not checked.
- **Daemon identity is the daemon's self-report** (`docker info .ID`), not cryptographic authentication.
- **Kind labels are daemon-reported.** Anyone able to create containers on that daemon can create matching labels; Docker access is already root-equivalent on the host.

## Reconciliation

- **Removed from Known gaps:**
  - "Kind node ownership is not rechecked": each cgroup cycle re-establishes the inventory on the verified endpoint and executes by full ID;
  - "An injected clock can carry a different boot identity" (MON-RUN-01 L01): T04.
- **Narrowed:** "The runtime target identity is not frozen" is now "The Kubernetes target identity is not frozen". The Docker endpoint, daemon identity, ambient `kind` CLI and node name parts are resolved; the frozen kubeconfig and exact cluster CA binding stay open.
- **Kept open, reworded where the mechanism changed:**
  - startup-latched Kubernetes verification;
  - stale pod mapping;
  - remote probe execution (daemon-side exec lifetime);
  - historical empty fast windows.
- **Retained limits (accepted as documented):** the separate-connection race in replacement detection, the Unix-socket forwarding limitation, and the self-reported daemon identity and Kind labels.
- **Follow-up direction (from the confirmation):** the Kubernetes identity correction must establish a fresh, coherent Docker inventory and Kubernetes authority before admitting nested observations. The current startup verification is not a qualified cluster identity.
