# Change: bound workstation subprocess execution (MON-CMD-01)

**State:** candidate, awaiting independent built-result review. Not joined. No live monitoring operation.
**Kind:** `implementation` (defect correction against unchanged requirements; the existing technical owner's command contract made explicit before construction).
**Approval and owner:** commissioned by the ChatGPT coordinator, 2026-12-10 (T01–T02 selected by the planner, planner-observed HEAD `42eded277`); compact direct route.
**Planner admission:** compact direct work; this file alone carries impact and reconciliation.

> **Governing headings:** [Requirements](../../../../docs/technical/platform/workstation-observability.md#requirements) (independent continuous recording, honest coverage, privacy, least privilege) and [Persistence and limits](../../../../docs/technical/platform/workstation-observability.md#persistence-and-limits) ("Bound each command/output, no accumulating subprocesses, no retries faster than cadence"), now with the **Runtime command contract** written beneath that sentence before production code.
> **Known trap:** truncating output after `subprocess.run` returns. The whole output has already been retained by then, a timeout kills only the direct child, and a descendant holding the pipes keeps running.
> **Scope/permission:** `runtime.py` (runner, `CommandOutcome` invariant), `kube.py` (cgroup stdin adapter, `fetch_cgroup_probe`), `collector.py` (startup verification under refused admission), their tests and the technical owner. Excluded: identity changes, retries, probe arguments, `cgroup_probe.sh`, schemaVersion, report and export. No real Docker, Kind or cluster invocation.

## Baseline

Built on `main` `a9e0b20a7`. The planner observed `42eded277`, and the only commits in between (ADM-SIMP-01) touch neither monitoring nor its governing documents.

## Outcome and motivation

Each runtime command now runs under one deadline and one 4 MiB combined output budget, enforced while reading. Its local process group never outlives the call, and incomplete output never reaches a parser.

Before this Change (bounded controls against `a9e0b20a7`, peak Python allocation measured with `tracemalloc`):

| Control                                             | Old mechanism                                                                                                      | This Change                                   |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| A. Child writes 8 MiB of stdout, then exits         | read everything (peak 24.0 MiB), truncated afterwards, returned 4 MiB                                              | overflow, peak 4.0 MiB, nothing returned      |
| B. Cgroup stdin runner, child writes 5 MiB          | **no limit**: `ok`, 5 MiB returned (peak 15.0 MiB)                                                                 | overflow, peak 4.0 MiB                        |
| C. Probe exits 1 after printing valid NDJSON        | `fetch_cgroup_probe` → `ok`, output admitted as a sample                                                           | `unreadable`, not admitted                    |
| D. Child writes 8 MiB, then hangs (timeout 1.5 s)   | ran the full 1.51 s; `timed_out` with **8 MiB of partial stdout returned**                                         | overflow after 0.02 s, nothing returned       |
| E. Leader exits; a descendant holds inherited stdout | timed out at 1.00 s, **descendant still alive after return** (killed by the control script)                        | timed out at 1.00 s, descendant killed        |

## Design (as built)

**T01: one bounded runner.**

`runtime.run_bounded_command(argv, *, timeout_s, stdin_bytes=None, max_output_bytes=MAX_COMMAND_OUTPUT_BYTES)`:

- **Deadline and launch.** `timeout_s` becomes one absolute monotonic deadline. `subprocess.Popen` runs argv directly (no shell) with `start_new_session=True`. Stdin is `DEVNULL` unless bytes are supplied. `FileNotFoundError` gives the existing `missing` outcome.
- **One loop.** A single `selectors.DefaultSelector` loop watches the nonblocking stdout and stderr, the nonblocking stdin while input remains, and a **pidfd** of the command.
  - The pidfd becomes readable when the command exits, without reaping it. The leader therefore stays unreaped, and its process-group ID cannot be reused, until cleanup.
  - Partial writes advance a `memoryview`, and `BlockingIOError` waits for the next writable event.
  - `BrokenPipeError` (the command closed its input early) drops the remaining input. Stdin is closed once it is exhausted.
- **Budget.** Each read requests at most `min(64 KiB, remaining budget + 1)`. Output is retained only while the combined total stays within the budget. An exact-budget response that then reaches EOF is complete; the first excess byte is overflow and stops the loop immediately.
- **Completion.** The loop ends normally only when both streams are at EOF and the command has exited before the deadline.
- **Cleanup on every exit path** (success, timeout, overflow, exception), in `_end_command`:
  1. `os.killpg(pid, SIGKILL)` on the command's own group (`ProcessLookupError` tolerated);
  2. close all pipes;
  3. reap with `wait(timeout=1 s)`.

  On success the group kill normally hits only the exited leader. It also removes any leftover non-detached descendant, so the contract's "no local subprocess in that group outlives the call" holds on every path.
- **Unconfirmed termination.** If the reap times out, the command is held in `_unconfirmed_command` and `CommandCleanupError` (a `RuntimeError`) is raised.
  - Every later call first polls that command. While it is still running, the later call raises again without starting anything; once it has exited, the hold is cleared.
  - In the collector the exception becomes the existing worker-gap coverage record (`collector.worker`, `errorCode: runtime`) and a health `workerGaps` entry, at worker cadence, never a busy retry.
  - `_build_runtime` treats the exception during startup verification as unverified (no Kubernetes or cgroup probe), so host recording continues.
- **Result.**
  - Timeout or overflow: `ok=False` with **empty** stdout and stderr, so incomplete bytes are never returned.
  - Completion: the bounded bytes are decoded as UTF-8 with replacement, and `ok` is true exactly when the exit status is 0.
- **Interfaces kept.** `default_command_runner` is a one-line adapter. `kube.default_cgroup_stdin_runner` is a one-line adapter that passes encoded stdin. The `CommandRunner`/`CgroupStdinRunner` signatures and the `CommandOutcome` fields are unchanged. No threads, async code, spooling, dependency or global subprocess service was added; the only module state is the one unconfirmed command.

**T02: consumers refuse incomplete output.**

- **Invariant in one place.** `CommandOutcome.__post_init__` rejects `ok=True` combined with `timed_out`, `missing` or `output_truncated`, for the real runner and for any injected one. Every consumer already requires `ok` before parsing:
  - `read_kubeconfig_minified`;
  - `discover_kind_inventory` (cluster list, node list, node labels);
  - `collect_snapshots` (`docker ps`), `_safe_inspect`, `_fetch_stats`;
  - `fetch_kubelet_summary`, `fetch_pod_list`, `list_events`.

  So incomplete output cannot reach a parser. Their specific missing, timeout, denied and truncated classifications are unchanged.
- **`fetch_cgroup_probe` fixed.** It accepted a nonzero exit with nonempty stdout as `OK`. It now returns `unreadable` for a nonzero exit, and also for overflow, with the reason "cgroup probe output exceeded limit". The existing missing, timeout and denied branches are kept.
- **No raw output persisted.** Coverage records carry only fixed reason strings and classifications; stderr is read only to classify a denial.

**Removed:**

- both `subprocess.run(capture_output=True)` capture implementations, in `runtime.default_command_runner` and `kube.default_cgroup_stdin_runner`;
- the after-the-fact truncation;
- the partial-output return on `TimeoutExpired`;
- `fetch_cgroup_probe`'s nonzero-exit admission;
- `kube.py`'s `subprocess` import.

**Line delta (`git diff --numstat`):**

|                                                     | Added | Removed | Net  |
| --------------------------------------------------- | ----- | ------- | ---- |
| Production (`runtime.py`, `kube.py`, `collector.py`) | 148   | 72      | +76  |
| Tests                                               | 316   | 1       | +315 |
| Technical doc                                       | 15    | 2       | +13  |

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                                                                                                                                                       | Related documents/maps to inspect          | Evidence/decision |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ----------------- |
| Product   | unchanged: workstation monitoring has no product page                                                                                                                                                                                                                                                                           | none                                       | n/a               |
| Technical | clarified (requirement unchanged): Runtime command contract under Persistence and limits (launch, deadline, combined byte budget, success, group cleanup, unconfirmed termination, local-only bound). Known gaps: in-flight output gap removed; remote probe execution and unfrozen runtime target identity added                 | runbook, `infra/monitoring/README.md` (unchanged, still accurate) | review            |
| Code      | changed: `runtime.py`, `kube.py`, `collector.py`. Negative: no `cgroup_probe.sh`, probe argument, identity, `records.py`, report, export, installer or schema change                                                                                                                                                            | —                                          | `git diff --stat` |
| Tests     | changed: `test_runtime.py` (`BoundedCommandTest`, 15 cases), `test_cgroup.py` (`CgroupIncompleteOutputTest`, 4 cases), `test_runtime_collector.py` (cleanup refusal)                                                                                                                                                             | —                                          | below             |

## Verification

All runner proofs use real local Python children (`sys.executable -c`) with reduced budgets (700–1000 bytes) where appropriate. Process termination is checked through `/proc`.

| Required proof                                                                                                                               | Test                                                                                                                   | Result |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------ |
| Normal stdout/stderr and exit 0                                                                                                              | `test_normal_stdout_stderr_and_exit`                                                                                   | PASS   |
| Stdin delivery to exact EOF (300 KiB, more than a pipe buffer; length and SHA-256 match)                                                    | `test_stdin_delivered_to_exact_eof`                                                                                    | PASS   |
| Child echoes 1 MiB of stdin while still receiving it: no deadlock, identical output                                                          | `test_child_writing_while_consuming_stdin_does_not_deadlock`                                                           | PASS   |
| Stdout flood, stderr flood, combined overflow (each stream alone under budget): overflow, empty output, under 3 s with a 10 s timeout, child terminated | `test_stdout_flood_…`, `test_stderr_flood_…`, `test_combined_streams_share_one_budget`                                 | PASS   |
| Exactly 1000 bytes (600 + 400) with budget 1000 is `ok`; 1001 overflows                                                                      | `test_exact_budget_is_complete_and_one_more_byte_overflows`                                                            | PASS   |
| Child ignoring SIGTERM: timeout after 0.5 s, killed                                                                                          | `test_hung_child_ignoring_sigterm_times_out_and_is_killed`                                                             | PASS   |
| Non-detached descendant holding inherited pipes: returns after the timeout, leader and descendant terminated                                 | `test_descendant_holding_inherited_pipes_is_killed_with_the_group`                                                     | PASS   |
| Missing executable; nonzero exit keeps complete stderr and fails                                                                             | `test_missing_executable`, `test_nonzero_exit_keeps_complete_output_and_fails`                                         | PASS   |
| Early stdin closure with 1 MiB pending                                                                                                       | `test_early_stdin_closure`                                                                                             | PASS   |
| Timeout while both streams are active: `timed_out`, empty output                                                                             | `test_timeout_while_both_streams_are_active`                                                                           | PASS   |
| Unconfirmed reap refuses the next command; admitted again once reaped                                                                        | `test_unconfirmed_termination_refuses_further_commands` (reap failure injected by patching `Popen.wait`/`poll`)        | PASS   |
| `ok` cannot be combined with an incomplete flag                                                                                              | `test_incomplete_outcome_cannot_be_ok`                                                                                 | PASS   |
| Cgroup probe through the real runner: complete NDJSON is a sample; the same NDJSON after exit 1, overflow or timeout gives no `cgroup_snapshot`, `unreadable`/`timeout` coverage, no raw output | `CgroupIncompleteOutputTest` (4)                                                                                       | PASS   |
| Collector: cleanup refusal at startup and in every cycle is disclosed as `runtime-docker`/`runtime` worker gaps (events and health); no kube or cgroup probe; host windows continue | `test_unconfirmed_command_cleanup_is_disclosed_and_host_continues`                                                     | PASS   |
| Identity refusal, sampling, low memory, historical report and export                                                                         | existing suites                                                                                                        | PASS   |

`BoundedCommandTest` was run 5 more times in a row: PASS each time.

**Negative evidence:** the table under Outcome, from a bounded control script run against `git archive` of `a9e0b20a7` and of this candidate.

**Suites (`infra/monitoring`, each `tests/test_*.py` run with `python3 -m unittest`, counts summed from the actual results):** all 11 PASS, 210 tests:

| Suite                    | Tests |
| ------------------------ | ----- |
| `test_cgroup`            | 20    |
| `test_collector`         | 26    |
| `test_export`            | 16    |
| `test_host`              | 14    |
| `test_install`           | 16    |
| `test_kube`              | 13    |
| `test_processes`         | 12    |
| `test_report`            | 36    |
| `test_runtime_collector` | 8     |
| `test_runtime`           | 32    |
| `test_storage`           | 17    |

**Other checks:**

- `pnpm check:structure`: PASS against `origin/main` `a9e0b20a7`.

**Proof limits:**

- **Not run:** Docker, Kind, kubectl or the cgroup probe; no live collector or installation.
- **Reap failure is simulated.** A genuinely unreapable child (for example one in uninterruptible sleep) was not produced. The refusal path is proven by patching `wait`/`poll`.
- **Not covered by the contract:**
  - a descendant that calls `setsid` leaves the group;
  - processes started inside Kind nodes by `docker exec` are not local processes.
- **Platform requirement:** the runner needs `os.pidfd_open` (Linux 5.3+, Python 3.9+). The installer already requires Python 3.9 or newer, and WSL2 kernels qualify.

## Reconciliation

- **Removed from Known gaps:** "Command output is not bounded while in flight" (proved above).
- **Added to Known gaps:**
  - local Docker CLI termination does not establish that the remote `docker exec` probe has stopped, and the probe's cooperative deadline is not a demonstrated hard bound;
  - the runtime target identity is not frozen: a Docker context name is not a local endpoint, Kind discovery uses the ambient `kind` CLI, the cgroup exec targets a mutable node container name, and the kubeconfig verifier checks name, cluster reference and loopback port but not a frozen exact target.
- **Kept, unchanged:**
  - verification latched at start;
  - stale pod-mapping input;
  - Kind node ownership not rechecked;
  - the injected-clock boot identity (MON-RUN-01 L01).
