# Change: simplify workstation runtime composition (MON-RUN-01)

**State:** Done (2026-12-10). Independent built-result review of `fc088e9d74435ee29891405ceba71072ce1a2b0a` (observed main `edc476c39`): **ACCEPTED**. Requirements integrity, completeness, necessity and transition accepted within the commissioned scope; ordinary module imports, single `RuntimeState`, shared `RuntimeConfig`, single production boot identity read, removal of repeated collector construction and preserved health fields accepted; the stronger behavioral fixtures justify the larger test footprint; no Critical or High. Nonblocking L01 (injected clock with a conflicting known boot ID) recorded under Known gaps. Squash-joined to `main` at `2af626ef5` ([archive ledger](../../README.md)). The four inherited runtime gaps remain open; acceptance does not establish that those requirements are fully realized. No live operation.
**Kind:** `implementation` (simplification; requirements unchanged).
**Approval and owner:** commissioned by the ChatGPT coordinator, 2026-12-10 (T01–T03 selected by the planner, planner-observed HEAD `edc476c39`); compact direct route.
**Planner admission:** compact direct work; this file alone carries impact and reconciliation.

> **Governing headings (unchanged):** [Requirements](../../../../../../docs/technical/platform/workstation-observability.md#requirements) (independent operation, explicit coverage, exact attribution, privacy, least privilege), [Architecture and authorities](../../../../../../docs/technical/platform/workstation-observability.md#architecture-and-authorities), the runtime boundary under [v1 semantics](../../../../../../docs/technical/platform/workstation-observability.md#clock-schema-and-measurement-semantics-v1), and [Persistence and limits](../../../../../../docs/technical/platform/workstation-observability.md#persistence-and-limits).
> **Known trap:** treating `runtime.py`/`kube.py` as optional plugins. The installer copies every companion module together (`install.sh`, `*.py`), so a missing module is a broken installation, not unavailable infrastructure.
> **Scope/permission:** `infra/monitoring/collector.py`, one constant in `runtime.py`, their tests, and the technical owner's Known gaps. No record schema, health field, CLI, installer, storage, export, report, command argument, verification or cadence change; no live collector, installation, Netdata, provider or cluster operation.

## Outcome

The collector imports its sibling modules normally and holds at most one runtime state, for the release target `kind-offscreen-release`, built once per collector session with the session's single boot identity.

Before this Change:

- **Dynamic discovery that did not protect anything.** `try_import_runtime_module` probed `runtime` and `kube` with `importlib` and set `runtimeExtension` to `unsupported` or `error` when either was missing. But `run_until` then imported `kube` unconditionally (`_sync_runtime_profile_collectors`). Measured on the old source with a staged installation missing `kube.py`, the collector exits 1 with `ModuleNotFoundError` when it starts running. With `runtime.py` missing instead, it would have run silently without runtime collection, hiding a broken installation as `unsupported`.
- **A list of profiles for one allowed target.** `ALLOWED_KUBE_CONTEXTS` admits exactly one context, but the collector kept a `RuntimeProfileState` list. It used `any()` over the list, took the first profile for Docker, and merged and redistributed prior container start times across profiles. Configuration fields were copied beside `RuntimeConfig`, and `verification_gaps` was stored but never read.
- **Everything built twice, with boot identity read up to five times.** The constructor read the boot ID for the host scope and again for the runtime configuration. `run_until` read it again and rebuilt every runtime collector (`_runtime_config_for`, `_sync_runtime_profile_collectors`). `build_collector_from_config` read it twice more for the clock and the store scope.
- **Fallback interval literals.** Cadences were `5.0`/`10.0`/`10.0` literals, replaced from the modules only when discovery succeeded.

## Design (as built)

**T01: ordinary module composition.**

- `collector.py` imports `kube` and `runtime` at module level like every other sibling. A missing module now fails the collector at start, before any record is written. That is a broken installation, and systemd shows the failure.
- Unavailable external infrastructure is unchanged: missing Docker, Kind or kubectl, an inaccessible kubeconfig and a refused target are command outcomes inside the samplers. They still produce coverage records while host recording continues (proofs 5–6).
- `enableRuntimeExtension=false`, or an empty `dockerContext` or `kubeconfigPath`, still means no runtime: no external command runs (proof 2).
- The health fields keep their names and meanings. `runtimeExtension` is `supported` when the release runtime is configured and `unsupported` otherwise. `runtimeProfiles` is the number of configured runtimes, now 0 or 1. The `error` value is no longer produced, because the condition it named now stops the collector; historical records containing it remain valid v1 data. Nothing in `report.py`, `export.py` or the CLI reads either field.
- Worker cadences use `DOCKER_SNAPSHOT_INTERVAL_S`, `KUBELET_SUMMARY_INTERVAL_S` and `CGROUP_PROBE_INTERVAL_S` directly.
- `runtime.py` names the target once as `RELEASE_KUBE_CONTEXT`. `ALLOWED_KUBE_CONTEXTS` and `KIND_PROFILE_BY_CONTEXT` are built from it, with unchanged values.

**T02: one configured runtime, one state.**

- `RuntimeState` holds:
  - the one `RuntimeConfig`, the same instance inside each sampler;
  - the verification result the samplers use (`kube_probes_permitted`, `kind_nodes`);
  - one `DockerSnapshotCollector`, `KubeCollector` and `CgroupCollector`;
  - their `KubeCollectionState` and `CgroupCollectionState`, prior container start times and the latest pod list.
- `_build_runtime` returns `None` or that state. The constructor calls it once, after reading the boot identity once. Scope construction, runtime configuration and heartbeat and health records all use that identity. `run_until` no longer rereads the boot ID or rebuilds collectors. `build_collector_from_config` reads the boot ID once and passes that reading to the clock, the store scope and the collector.
- The three runtime workers access the single state directly. The cgroup mapping-gap record, previously written out twice, is one helper.
- The separate Docker, Kubernetes and cgroup samplers and their injected runners are unchanged. No plugin interface, registry, factory or new package was added.

**T03: safety and failure behavior preserved.**

These are untouched:

- the exact release-context validation;
- the startup Kind inventory and label checks, and the per-cycle kubeconfig identity check (`refuse_cross_target`);
- command arguments, output normalization and cadences;
- cgroup ID validation (stdin-only IDs);
- privacy filtering and low-memory suspension.

The four inherited issues the planner found are recorded under [Known gaps](../../../../../../docs/technical/platform/workstation-observability.md#known-gaps) and are not worsened:

- runtime verification is latched at start;
- the pod-mapping input is kept when a pod list comes back empty;
- Kind node ownership is not rechecked;
- command output is not bounded while in flight.

`last_pods` keeps its replace-only-when-nonempty behavior.

**Removed mechanisms:**

- `importlib` discovery: `try_import_runtime_module`, `RUNTIME_MODULE_NAME` and `KUBE_MODULE_NAME`;
- the `RuntimeExtensionStatus` class and its unreachable `ERROR` value, and `CollectorRunState.runtime_status` (the health value is derived from the runtime state);
- `RuntimeProfileState`, with its copied context and path fields, its unread `verification_gaps` and its `Any`-typed collectors;
- the profile list, `_docker_collector`, `_docker_kube_verified`, `_runtime_module`, and the stored runner and `_read_boot_text` attributes;
- `_configure_runtime_extension`, `_runtime_config_for` and `_sync_runtime_profile_collectors`;
- the loops over profiles: the `any()` check, first-profile selection, and merging and redistributing prior container start times;
- the runtime rebuild and boot reread in `run_until`, and `_production_clock`;
- the deferred `from kube/runtime import …` blocks, `__import__("kube")`, the interval fallback literals, and the dead `sys.path` insertion in `main` (it ran after the module imports it was meant to enable; the script directory is already on `sys.path`).

**Line delta (from `git diff --numstat`):**

|                                       | Added | Removed | Net  |
| ------------------------------------- | ----- | ------- | ---- |
| Production (`collector.py`, `runtime.py`) | 147   | 288     | −141 |
| Tests                                 | 318   | 157     | +161 |
| Technical doc (Known gaps)            | 4     | 0       | +4   |

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                       | Related documents/maps to inspect                                  | Evidence/decision |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------- |
| Product   | unchanged: workstation monitoring has no product page                                                                                                                                           | none                                                               | n/a               |
| Technical | requirements unchanged. Known gaps: four inherited runtime safety and evidence issues recorded, not changed                                                                                   | `infra/monitoring/README.md` and the runbook (unchanged, still accurate) | review            |
| Code      | changed: `collector.py`, plus a `runtime.py` constant. Negative: no `kube.py`, `records.py`, `storage.py`, `report.py`, `export.py`, `install.sh`, systemd or config change                       | —                                                                  | `git diff --stat` |
| Tests     | changed: `test_runtime_collector.py` (strengthened), `test_install.py` (broken installation), `test_collector.py` (discovery tests retired)                                                       | —                                                                  | below             |

## Verification

| Required proof                                                                                                                                                                                                                                         | Test                                                                                                                                                                 | Result |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1. Installed composition: the staged `install.sh --apply --confirm` tree runs `collector.py --config`; a staged tree missing `kube.py` exits nonzero with `No module named 'kube'` and writes no records                                              | `test_install.py`: `test_collector_entrypoint_fixture_mode`, `test_staged_installed_service_composition`, `test_installed_collector_missing_a_module_fails_at_start` | PASS   |
| 2. Disabled, no Docker context, blank kubeconfig: 0 runner calls, 0 cgroup probe calls, no runtime records, host windows continue, health `unsupported`/0                                                                                             | `test_disabled_or_unconfigured_runtime_runs_no_commands`                                                                                                             | PASS   |
| 3. Release target: one state; each sampler holds the same `RuntimeConfig`; boot ID identical across config, collector, heartbeats and health; runtime scopeIds are exactly the docker, kube and cgroup scopes for that boot; health `supported`/1 | `test_release_runtime_is_one_state_with_one_boot_identity`                                                                                                           | PASS   |
| 4. Real samples: Docker stats bytes for the full ID, kubelet node working set on both nodes, pod UID, one deduplicated event with no free-form message, cgroup peak for the pod container; probe IDs only on stdin                                  | `test_release_runtime_records_real_samples`                                                                                                                          | PASS   |
| 5. Foreign kube identity (wrong port): the only kubectl call is the startup `config view`; no `get`, no cgroup probe; kube `refused` and cgroup `skipped` coverage; host windows continue                                                            | `test_invalid_kube_identity_refuses_kube_and_cgroup_probes`                                                                                                          | PASS   |
| 6. Docker, Kind and kubectl missing: Docker `daemon_absent` coverage, no kube `get`, no cgroup probe, host windows continue                                                                                                                          | `test_missing_commands_keep_host_collection`                                                                                                                         | PASS   |
| 7. Low memory: `runtimeCgroupSuspended` coverage, 0 cgroup probe calls, no cgroup snapshot                                                                                                                                                         | `test_low_memory_suspends_runtime_cgroup`                                                                                                                            | PASS   |
| 8. v1 health fields, historical report and export                                                                                                                                                                                                      | proofs 2–3 (health fields); `test_report`, `test_export`, `test_storage`                                                                                             | PASS   |

**Retired tests:**

- `test_runtime_extension_missing_is_unsupported_not_fatal` tested only the discovery mechanism.
- `test_runtime_unavailable_host_collection_continues` asserted only the status and that some host window existed. Proof 2 supersedes it.
- The old `test_fixture_emits_runtime_records_for_release` asserted only that some `runtime.*` record existed. Proofs 3–4 supersede it.

**Against the old source** (`git archive` of `edc476c39`, new `test_runtime_collector.py`):

- Proofs 2, 4, 5, 6 and 7 pass on the old source, so the observable behavior is preserved. For this run only, the old copy's `_runtime` assertions were removed and the context literal was supplied.
- Proof 3 errors there, because it asserts the single-state structure.
- The broken-installation test also passes on the old source, which characterizes the old crash described above. It is not a regression witness.

**Suites (`infra/monitoring`, each `tests/test_*.py` run with `python3 -m unittest`):** all 11 PASS, 190 tests:

| Suite                                        | Tests |
| -------------------------------------------- | ----- |
| `test_cgroup`                                | 16    |
| `test_collector`                             | 26    |
| `test_export`                                | 16    |
| `test_host`                                  | 14    |
| `test_install` (staged installation and composition) | 16 |
| `test_kube`                                  | 13    |
| `test_processes`                             | 12    |
| `test_report`                                | 36    |
| `test_runtime_collector`                     | 7     |
| `test_runtime`                               | 17    |
| `test_storage`                               | 17    |

**Other checks:**

- `pnpm check:structure`: PASS against `origin/main` `edc476c39`.
- **Not run:** no live collector, installation, Netdata, Docker, Kind or cluster. No claim of comprehensive runtime safety or recovery qualification.

## Reconciliation

- **Added to Known gaps:** runtime verification latched at start; stale pod-mapping input; Kind node ownership not rechecked; command output not bounded while in flight. These are follow-up issues, not in scope.
- **Review L01 (nonblocking, inherited):** an explicitly injected clock whose known `boot_id` differs from the collector's boot reading keeps its own ID, and process records use `clock.boot_id`. Recorded under Known gaps beside the runtime identity issues.
- **Requirements:** unchanged. `infra/monitoring/README.md` and the runbook remain accurate.
