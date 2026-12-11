# Change: bound workstation subprocess execution (MON-CMD-01)

**State:** Done at source scope (2026-12-10). Final focused confirmation of `8f66484e13982d1b6b657b7c9137375b7b137d1f` (verified main `9532c7434`): **ACCEPTED**; residual H01 closed (session fence after an unexpected group-signal failure, recoverable delayed-reap fence, regression witness, technical contract and operator runbook); H02, L01, L02 and all earlier mechanisms remain closed; no Critical or High finding remains. Squash-joined to main; landed SHA recorded in the archive catalog. Proof limits, the remote probe execution gap and the runtime target identity gaps are retained. No live monitoring operation. Independent built-result review of `c7299728c0c2b98ec9711db8d4efdfce91a72f8c` (observed main `9532c7434`): **REVISE**. The common bounded runner architecture, combined byte budget, nonblocking pipe multiplexing, incomplete-output refusal, cgroup consumer correction and ordinary cancellation are accepted for continuation. H01 (cleanup boundary established only after setup), H02 (deadline not rechecked at completion), L01 (`ok` with a nonzero status) and L02 (overclaimed descendant termination) are corrected in this candidate. Focused confirmation of `8164d320281514771eacf2599a80541ade277ca9` (verified main `9532c7434`): **REVISE, residual H01 only**. H02, L01 and L02 are closed; the post-spawn cleanup boundary, `waitid` exit observation, deadline checks and output containment are confirmed. Residual H01: an unexpected group-signal failure was absorbed, so when the direct child had already exited the reap succeeded, the result could be successful and later commands were admitted while descendants might live. Corrected in this candidate.
**Kind:** `implementation` (defect correction against unchanged requirements; the existing technical owner's command contract made explicit before construction).
**Approval and owner:** commissioned by the ChatGPT coordinator, 2026-12-10 (T01–T02 selected by the planner, planner-observed HEAD `42eded277`); compact direct route.
**Planner admission:** compact direct work; this file alone carries impact and reconciliation.

> **Governing headings:** [Requirements](../../../../../docs/technical/platform/workstation-observability.md#requirements) (independent continuous recording, honest coverage, privacy, least privilege) and [Persistence and limits](../../../../../docs/technical/platform/workstation-observability.md#persistence-and-limits) ("Bound each command/output, no accumulating subprocesses, no retries faster than cadence"), now with the **Runtime command contract** written beneath that sentence before production code.
> **Known trap:** truncating output after `subprocess.run` returns. The whole output has already been retained by then, a timeout kills only the direct child, and a descendant holding the pipes keeps running.
> **Scope/permission:** `runtime.py` (runner, `CommandOutcome` invariant), `kube.py` (cgroup stdin adapter, `fetch_cgroup_probe`), `collector.py` (startup verification under refused admission), their tests and the technical owner. Excluded: identity changes, retries, probe arguments, `cgroup_probe.sh`, schemaVersion, report and export. No real Docker, Kind or cluster invocation.

## Baseline

Built on `main` `a9e0b20a7`; the planner observed `42eded277`, and the commits in between (ADM-SIMP-01) touch neither monitoring nor its governing documents. For the correction, `origin/main` `9532c7434` was merged in normally (no monitoring, governing-document or gate change).

## Outcome and motivation

Each runtime command now runs under one deadline and one 4 MiB combined output budget, enforced while reading. From spawn onward, every exit path sends SIGKILL to its local process group and reaps the command within a bound, or refuses later commands. Incomplete output never reaches a parser.

Before this Change (bounded controls against `a9e0b20a7`, peak Python allocation measured with `tracemalloc`; the "This Change" column was rerun on the corrected runner with identical results):

| Control                                              | Old mechanism                                                                               | This Change                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------- |
| A. Child writes 8 MiB of stdout, then exits          | read everything (peak 24.0 MiB), truncated afterwards, returned 4 MiB                       | overflow, peak 4.0 MiB, nothing returned |
| B. Cgroup stdin runner, child writes 5 MiB           | **no limit**: `ok`, 5 MiB returned (peak 15.0 MiB)                                          | overflow, peak 4.0 MiB                   |
| C. Probe exits 1 after printing valid NDJSON         | `fetch_cgroup_probe` → `ok`, output admitted as a sample                                    | `unreadable`, not admitted               |
| D. Child writes 8 MiB, then hangs (timeout 1.5 s)    | ran the full 1.51 s; `timed_out` with **8 MiB of partial stdout returned**                  | overflow after 0.02 s, nothing returned  |
| E. Leader exits; a descendant holds inherited stdout | timed out at 1.00 s, **descendant still alive after return** (killed by the control script) | timed out at 1.00 s, descendant killed   |

## Design (as built)

**T01: one bounded runner.**

`runtime.run_bounded_command(argv, *, timeout_s, stdin_bytes=None, max_output_bytes=MAX_COMMAND_OUTPUT_BYTES)`:

- **Deadline and launch.** `timeout_s` becomes one absolute monotonic deadline. `subprocess.Popen` runs argv directly (no shell) with `start_new_session=True`. Stdin is `DEVNULL` unless bytes are supplied. `FileNotFoundError` gives the existing `missing` outcome. Any other spawn `OSError` gives a failed outcome; no child exists in that case.
- **One cleanup boundary from spawn (H01).** The statement after a successful `Popen` is a `try` whose `finally` is `_end_command`. Every later operation, including pipe and selector setup, runs inside `_collect_output` within that boundary. A contained `Exception` there becomes sanitized failed evidence (`ok=False`, no status or output); it is not a collector failure. `BaseException` still propagates after cleanup.
- **Pipes.** One `selectors.DefaultSelector` loop handles the nonblocking stdout and stderr, and the nonblocking stdin while input remains.
  - Partial writes advance a `memoryview`, and `BlockingIOError` waits for the next writable event.
  - `BrokenPipeError` (the command closed its input early) drops the remaining input. Stdin is closed once it is exhausted.
- **Budget.** Each read requests at most `min(64 KiB, remaining budget + 1)`. An exact-budget response that then reaches EOF is complete; the first excess byte is overflow and stops the loop immediately.
- **Exit observation (H01 simplification).** pidfd is removed. Once both pipes are at EOF, `os.waitid(P_PID, pid, WEXITED | WNOHANG | WNOWAIT)` observes the exit without reaping. While the command is still running, the loop sleeps `min(10 ms, remaining time)` against the same deadline, so it never busy-waits. The leader stays unreaped, so its process group ID stays owned until cleanup. This keeps the existing Python 3.9+/Linux deployment contract.
- **Deadline at completion (H02).** The deadline is rechecked after every selector wakeup, before any late readiness is processed, and again after `waitid` reports the exit. EOF or an exit observed after the deadline is a timeout with empty output, even when the command exited 0. The reap allowance in cleanup is separate.
- **Cleanup (`_end_command`), on every exit path:**
  1. `os.killpg(pid, SIGKILL)`, only while the command is unreaped (`returncode is None`), so a lost group ID is never signalled; after the reap it is never signalled again. `ProcessLookupError` means the group is already empty and is not a failure. Any other `OSError` is kept as the signal failure.
  2. A `finally` closes every pipe, each with `OSError` tolerated.
  3. Reap with `wait(timeout=1 s)`, also after a signal failure.
- **Unconfirmed termination: two cases.** `CommandCleanupError` (a `RuntimeError`) is raised in both, and the command's result is discarded.
  - **Delayed reap (recoverable).** The signal was delivered or the group was empty, but the reap times out. The command is held in `_unconfirmed_command`. Every later call first polls it: while it is still running, the call raises without starting anything; once it has exited, the hold is cleared.
  - **Refused group signal (session fence, residual H01).** The signal failed with anything but `ProcessLookupError`. Descendants may still be running even when the direct child exits and is reaped, so `_group_signal_failed` is set and every later call raises without starting anything for the rest of the process. The technical contract and the operator runbook require an operator to end leftover runtime processes before restarting runtime collection.
  - In the collector the exception becomes the existing worker-gap coverage record (`collector.worker`, `errorCode: runtime`) and a health `workerGaps` entry, at worker cadence. `_build_runtime` treats the exception during startup verification as unverified.
- **What cleanup establishes (L02).** It sends SIGKILL to the group, reaps the direct command within a bound, and refuses further commands when it cannot. It does not prove that every descendant has terminated. Descendants that escape the session, and processes inside Kind nodes, are excluded.
- **Result.**
  - Timeout or overflow: `ok=False` with **empty** stdout and stderr.
  - Completion: the bounded bytes are decoded as UTF-8 with replacement, and `ok` is true exactly when the exit status is 0.
- **Interfaces kept.** `default_command_runner` and `kube.default_cgroup_stdin_runner` are one-line adapters. The runner signatures and the `CommandOutcome` fields are unchanged. No threads, async code, spooling, dependency or global subprocess service was added; the only module state is the one unconfirmed command and the session fence flag.

**T02: consumers refuse incomplete output.**

- **Invariant in one place.** `CommandOutcome.__post_init__` rejects `ok=True` unless `status == 0` and none of `timed_out`, `missing` or `output_truncated` is set (L01), for the real runner and for any injected one. Every consumer already requires `ok` before parsing:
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

**Line delta (`git diff --numstat` against `origin/main` `9532c7434`):**

|                                                      | Added | Removed | Net  |
| ---------------------------------------------------- | ----- | ------- | ---- |
| Production (`runtime.py`, `kube.py`, `collector.py`) | 197   | 72      | +125 |
| Tests                                                | 483   | 1       | +482 |
| Technical doc                                        | 15    | 2       | +13  |
| Runbook                                              | 1     | 0       | +1   |

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Related documents/maps to inspect                                                                                                                      | Evidence/decision |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| Product   | unchanged: workstation monitoring has no product page                                                                                                                                                                                                                                                                                                                                                                                                                                              | none                                                                                                                                                   | n/a               |
| Technical | clarified (requirement unchanged): Runtime command contract under Persistence and limits (launch, deadline including late observation, combined byte budget, success, cleanup from spawn without claiming descendant termination, unconfirmed termination distinguishing a delayed reap from a refused group signal with its session fence and operator resolution, local-only bound). Known gaps: in-flight output gap removed; remote probe execution and unfrozen runtime target identity added | runbook: coverage note on persistent runtime worker gaps and operator cleanup before restart; `infra/monitoring/README.md` (unchanged, still accurate) | review            |
| Code      | changed: `runtime.py`, `kube.py`, `collector.py`. Negative: no `cgroup_probe.sh`, probe argument, identity, `records.py`, report, export, installer or schema change                                                                                                                                                                                                                                                                                                                               | —                                                                                                                                                      | `git diff --stat` |
| Tests     | changed: `test_runtime.py` (`BoundedCommandTest`, 21 cases), `test_cgroup.py` (`CgroupIncompleteOutputTest`, 4 cases), `test_runtime_collector.py` (cleanup refusal, contained setup failure)                                                                                                                                                                                                                                                                                                      | —                                                                                                                                                      | below             |

## Verification

All runner proofs use real local Python children (`sys.executable -c`) with reduced budgets (700–1000 bytes) where appropriate. Process termination is checked through `/proc`.

| Required proof                                                                                                                                                                                                                                                                                                                                                     | Test                                                                                                            | Result |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------ |
| Normal stdout/stderr and exit 0                                                                                                                                                                                                                                                                                                                                    | `test_normal_stdout_stderr_and_exit`                                                                            | PASS   |
| Stdin delivery to exact EOF (300 KiB, more than a pipe buffer; length and SHA-256 match)                                                                                                                                                                                                                                                                           | `test_stdin_delivered_to_exact_eof`                                                                             | PASS   |
| Child echoes 1 MiB of stdin while still receiving it: no deadlock, identical output                                                                                                                                                                                                                                                                                | `test_child_writing_while_consuming_stdin_does_not_deadlock`                                                    | PASS   |
| Stdout flood, stderr flood, combined overflow (each stream alone under budget): overflow, empty output, under 3 s with a 10 s timeout, child terminated                                                                                                                                                                                                            | `test_stdout_flood_…`, `test_stderr_flood_…`, `test_combined_streams_share_one_budget`                          | PASS   |
| Exactly 1000 bytes (600 + 400) with budget 1000 is `ok`; 1001 overflows                                                                                                                                                                                                                                                                                            | `test_exact_budget_is_complete_and_one_more_byte_overflows`                                                     | PASS   |
| Child ignoring SIGTERM: timeout after 0.5 s, killed                                                                                                                                                                                                                                                                                                                | `test_hung_child_ignoring_sigterm_times_out_and_is_killed`                                                      | PASS   |
| Non-detached descendant holding inherited pipes: returns after the timeout, leader and descendant terminated                                                                                                                                                                                                                                                       | `test_descendant_holding_inherited_pipes_is_killed_with_the_group`                                              | PASS   |
| Missing executable; nonzero exit keeps complete stderr and fails                                                                                                                                                                                                                                                                                                   | `test_missing_executable`, `test_nonzero_exit_keeps_complete_output_and_fails`                                  | PASS   |
| Early stdin closure with 1 MiB pending                                                                                                                                                                                                                                                                                                                             | `test_early_stdin_closure`                                                                                      | PASS   |
| Timeout while both streams are active: `timed_out`, empty output                                                                                                                                                                                                                                                                                                   | `test_timeout_while_both_streams_are_active`                                                                    | PASS   |
| Unconfirmed reap refuses the next command; admitted again once reaped                                                                                                                                                                                                                                                                                              | `test_unconfirmed_termination_refuses_further_commands` (reap failure injected by patching `Popen.wait`/`poll`) | PASS   |
| `ok` requires status 0 and no incomplete flag (L01)                                                                                                                                                                                                                                                                                                                | `test_incomplete_or_nonzero_outcome_cannot_be_ok`                                                               | PASS   |
| H01: selector setup fails after spawning a real child: failed outcome, child SIGKILLed and reaped (`returncode -9`), all three pipes closed, no hold                                                                                                                                                                                                               | `test_setup_failure_after_spawn_kills_reaps_and_closes`                                                         | PASS   |
| H01: child closes stdout and stderr but stays alive: timeout at 0.5 s, terminated                                                                                                                                                                                                                                                                                  | `test_child_that_closes_its_output_but_stays_alive_times_out`                                                   | PASS   |
| H01: group signal refused for a running child: pipes still closed, the command held, the next command refused, and still refused after the child is reaped                                                                                                                                                                                                         | `test_failed_group_signal_still_closes_pipes_and_fences`                                                        | PASS   |
| Residual H01: leader exits 0 with complete output, a same-group descendant stays alive with its pipes closed, `killpg` raises `PermissionError`: `CommandCleanupError`, leader reaped (`returncode 0`), pipes closed, the group signalled once only, the next command refused without launching; teardown SIGKILLs every recorded pid even when an assertion fails | `test_refused_group_signal_after_a_successful_exit_is_disclosed_and_fenced`                                     | PASS   |
| H01: startup verification and every runtime cycle hit a contained setup failure with real local commands: Docker `unreadable` coverage, no worker gap, no hold, host windows continue                                                                                                                                                                              | `test_contained_command_setup_failure_keeps_host_collection`                                                    | PASS   |
| H02: selector wakeup after the deadline (no-output child, all EOFs and exit in one late batch; and a printing child): timeout, empty output                                                                                                                                                                                                                        | `test_output_readiness_seen_after_the_deadline_is_a_timeout`                                                    | PASS   |
| H02: exit 0 observed by `waitid` after the deadline: timeout, empty output                                                                                                                                                                                                                                                                                         | `test_exit_observed_after_the_deadline_is_a_timeout`                                                            | PASS   |
| Cgroup probe through the real runner: complete NDJSON is a sample; the same NDJSON after exit 1, overflow or timeout gives no `cgroup_snapshot`, `unreadable`/`timeout` coverage, no raw output                                                                                                                                                                    | `CgroupIncompleteOutputTest` (4)                                                                                | PASS   |
| Collector: cleanup refusal at startup and in every cycle is disclosed as `runtime-docker`/`runtime` worker gaps (events and health); no kube or cgroup probe; host windows continue                                                                                                                                                                                | `test_unconfirmed_command_cleanup_is_disclosed_and_host_continues`                                              | PASS   |
| Identity refusal, sampling, low memory, historical report and export                                                                                                                                                                                                                                                                                               | existing suites                                                                                                 | PASS   |

`BoundedCommandTest` was run 4 more times in a row after the H01/H02 correction and 3 more after the residual-H01 correction: PASS each time.

**Negative evidence:**

- The table under Outcome, from a bounded control script run against `git archive` of `a9e0b20a7`.
- Focused controls for the review (`git archive` of the reviewed `c7299728c` against this candidate):

| Control                                                                        | Reviewed `c7299728c`                                                                | This candidate                                   |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------ |
| H01: failure immediately after spawn (`pidfd_open` there; selector setup here) | `OSError` propagated; **child still running (`S`), unreaped, stdout open, no hold** | failed outcome; child gone, reaped, pipes closed |
| H02: no-output child; selector wakes 0.6 s into a 0.3 s deadline               | **`ok=True`**                                                                       | `timed_out`, empty output                        |

Residual H01 control (`git show 8164d3202:infra/monitoring/runtime.py` against this candidate; leader exits 0, same-group descendant with closed pipes, `killpg` raises `PermissionError`):

| Reviewed `8164d3202`                                                     | This candidate                                                                                         |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| **`ok=True`, status 0; the next command admitted; the descendant alive** | `CommandCleanupError`; the next command refused; the descendant alive (signal refused by construction) |

On `8164d3202` both refused-signal unit tests fail (`CommandCleanupError not raised`). Descendants left by the controls were ended by pid.

**Suites (`infra/monitoring`, each `tests/test_*.py` run with `python3 -m unittest`, counts summed from the actual results):** all 11 PASS, 217 tests:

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
| `test_runtime_collector` | 9     |
| `test_runtime`           | 38    |
| `test_storage`           | 17    |

**Other checks:**

- `pnpm check:structure`: PASS against `origin/main` `9532c7434`.

**Proof limits:**

- **Not run:** Docker, Kind, kubectl or the cgroup probe; no live collector or installation.
- **Reap and signal failures are simulated.** A genuinely unreapable child (for example one in uninterruptible sleep) was not produced. The refusal path is proven by patching `wait`/`poll` and `killpg`; a real `EPERM` from `killpg` on the collector's own group was not produced.
- **The worker-gap record does not distinguish the two cleanup failures.** Both appear as `errorCode: runtime`; the runbook tells the operator to treat gaps that persist for the session as possibly leaving runtime processes behind.
- **Late deadline observation is injected.** The H02 proofs delay the selector and `waitid` with patched wrappers.
- **Not covered by the contract:**
  - a descendant that calls `setsid` leaves the group;
  - processes started inside Kind nodes by `docker exec` are not local processes.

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
