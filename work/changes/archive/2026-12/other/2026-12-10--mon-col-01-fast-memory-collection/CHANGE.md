# Change: simplify and correct fast-memory collection (MON-COL-01)

**State:** Done (2026-12-10). Independent built-result review of `15390f42c12a4250523bf4e5bb31a07cf9423a8e` (observed main `6aa96e450`): **REVISE**; architecture, direct sample representation, incremental rollup accumulator, removal of replay and raw-window buffering, bucket membership, slow-counter exclusion and the regression proof accepted for continuation; H01 (stale timestamp after a window flush) and H02 (no coverage of skipped whole windows) corrected at `66baf5a6f`, with the documentation correction about the earlier zero-sample defect. Independent focused confirmation **ACCEPTED** at `00ae805d2c587bb0cd7f4783a5e4277114d4d1f1` (observed main `dfad7142a`): H01 and H02 closed, the historical documentation correction accepted, earlier accepted mechanisms and proof boundaries intact, no Critical or High; the ordinary merge of main (`12f9ed9d3`) for the updated structure gate accepted. Squash-joined to `main` at `48720d39b` ([archive ledger](../../README.md)). Known gap retained: historical fast windows written by the defective collector hold no samples. No live cadence, installation or resource-overhead qualification is claimed.
**Kind:** `implementation` (defect correction and simplification).
**Approval and owner:** commissioned by the ChatGPT coordinator, 2026-12-09 (T01–T03 selected by the planner); compact direct route.
**Planner admission:** compact direct work; this file alone carries impact and reconciliation.

> **Primary governing heading:** [clock, schema and measurement semantics (v1)](../../../../../../docs/technical/platform/workstation-observability.md#clock-schema-and-measurement-semantics-v1).
> **Known trap / contrary case:** keeping the compressed timestamp/meminfo lists and "fixing" the replay, or flushing rollups by window count; both reconstruct position from list order instead of monotonic time.
> **Scope/permission:** `infra/monitoring/collector.py`, `host.py`, `report.py` (memory selection and fast-memory gap disclosure only), their tests and the canonical documentation. No schemaVersion, export version, CLI, storage, retention, Netdata, identity or privacy change; no new thread, queue, process or scheduler. The scheduling-gap coverage record (review H02) uses the existing v1 `coverage` kind and events stream.

## Outcome and motivation

The collector records the meminfo values it actually reads, in the 200 ms slot where it read them, and rolls each window into the minute and hour bucket that holds its start.

Before this Change:

- **No samples at all (newly confirmed).** `_start_fast_cadence` set the first deadline one tick after slot 0's scheduled time, and every later deadline kept that offset. Each visit was therefore about 200 ms after its slot, past the 100 ms grace, and was recorded as missed. Measured on the old source with the existing fixture: every fast window had `observedCount` 0, at 200 ms visits (12 windows) and at the production 10 ms idle cadence (6 windows). Records produced by that path carry no host memory samples; installed records were not inspected individually.
- **Slot reconstruction.** Successful reads were compressed into separate timestamp and meminfo-text lists. `observe_fast_window` then rebuilt slots from list positions and applied a second lateness test, so after an interior missed slot the later reads were judged against the wrong slots and dropped. Replaying the old function with reads at slots 0, 1, 3 and 4 gives values `[1000, 2000, None, None, None]`.
- **Bucket membership.** Rollups flushed every 60 or 3600 accumulated windows from a schedule that advanced one bucket at a time. `rollup_host_windows` kept only windows inside that nominal bucket, so after a start partway through a bucket, or a gap, windows fell outside it and were silently dropped. Old collector, windows at 3598–3601 s: one minute rollup (3540 s, 2 windows); the two windows of minute 60 were lost.
- **Counter records as unusable memory evidence.** `host-slow-counters` records use kind `host_window` but carry no memory interval, so report selection counted each one as unusable memory evidence and marked coverage incomplete.

## Authority and baseline

- **Technical:** the governing heading above, and its "Known gaps" (collector bucket alignment).
- **Baseline:** planner-observed `8c9a375f6`; built on `main` `3a5b85654`, with no monitoring or governing-doc change between them.
- **Integration:** `main`, after independent built-result review.

## Design (as built)

**T01: one sample representation, one sampling decision.**

- `_maybe_fast_tick()` reads the integer monotonic clock and computes the window (`floor(now / 1 s) · 1 s`) and slot (`(now − window) // 200 ms`) directly.
- Entering a later window flushes the active one. That flush can block on storage (fsync, retention, rollup writes), so the clock is read again afterwards. Window, slot, eligibility and the sample's actual time all come from that reading, which immediately precedes the meminfo read (review H01). The new window starts at that slot. No intermediate windows or reads are produced after a gap.
- A slot is decided once, at the first visit inside it:
  - within the existing 100 ms grace, meminfo is read once and stored as a `FastSample` (scheduled time, actual time, parsed allowlisted values);
  - a late visit or an `OSError` leaves the slot missed.
- `_fast_next_slot` prevents rereading a decided slot. `_fast_window_open` prevents emitting a window twice.
- `observe_fast_window` takes the observed `FastSample`s, records every other slot as missed, and computes the unchanged v1 fields and statistics.
- Low-memory admission uses the latest `FastSample` in the active window, or the existing direct read.

**T04: one coverage record per scheduling gap (review H02).** When the refreshed window lies more than one window after the previous active window, `_record_fast_gap` writes one `coverage` record to the events stream. It carries source `collector.host`, which export already lists as known, and `coverage.fastMemoryGap` true with reason `host.FAST_MEMORY_GAP_REASON` (`fast_memory_scheduling_gap`). It also carries `missingStartMonotonicNs`, the exclusive `missingEndMonotonicNs`, `skippedWindows`, the scopeId and the collectorSession. The record is written after the meminfo read, so its storage write cannot delay that read's timestamp. No samples or windows are synthesized and no cause is inferred. `report.fast_memory_gaps` adds these records to the report's existing `gaps`, which already drive `partialRange`. Records are selected by emission observedAt, the existing limitation. Export keeps them unchanged in `events.jsonl` and `supplemental.jsonl`.

**T02: actual monotonic bucket membership.**

- `host.RollupBucket` holds one bucket's start, width, label, window count, partial flag and merged `MetricStats`; raw windows are not retained.
- `_accumulate_rollups` computes `floor(start / width) · width` for each tier in `ROLLUP_TIERS`. It flushes a pending bucket of another start through the shared `_flush_rollup`, then adds the window.
- Shutdown flushes the active window and every nonempty bucket. Empty buckets are never emitted.
- The rollup record format and arithmetic are unchanged. The observed-peak tracker is updated once per raw window at flush and no longer re-observes windows inside rollups.

**T03.** `select_host_evidence` skips records whose source is exactly `host.SLOW_COUNTERS_SOURCE` before interval validation. Other malformed memory records still count as unusable. Counter deltas, export and slow-counter history are unchanged.

**Removed machinery:**

- in the collector:
  - `_start_fast_cadence`;
  - the float deadline (`_fast_next_tick_deadline_s`) and slot counter;
  - the compressed `_fast_tick_times_ns`/`_fast_meminfo_texts` lists and the meminfo replay queue in `_flush_fast_window`;
  - `_fast_skipped_ticks` (state only a test read);
  - `_flush_minute_rollup`/`_flush_hour_rollup` (duplicates, with unused `force` parameters);
  - the per-tier raw-window lists and bucket-start counters;
  - `WINDOWS_PER_*_ROLLUP` and the unused production constant `FAST_TICK_S`;
- in `host.py`:
  - the second lateness decision and the `tick_times_ns`/`read_meminfo` test path in `observe_fast_window`;
  - `rollup_host_windows`/`rollup_minute`/`rollup_hour` and their in-bucket filter;
  - `_window_start_ns`;
  - the unused `ObservedPeakTracker.observe_sample`.

**Test fixtures.** `tests/host_fixtures.py` builds explicit slot observations (`observed_slots`, `uniform_slots`), and builds rollup fixtures through the production `RollupBucket`. No test reimplements slot or bucket logic.

**Line delta (production / tests).**

|                                                     | Added | Removed | Net  |
| --------------------------------------------------- | ----- | ------- | ---- |
| Production (`collector.py`, `host.py`, `report.py`) | 208   | 282     | −74  |
| Tests                                               | 435   | 229     | +206 |

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                                                                                                                                                       | Related documents/maps to inspect                          | Evidence/decision |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------- |
| Product   | unchanged because workstation monitoring has no product page                                                                                                                                                                                                                                                                    | none                                                       | n/a               |
| Technical | changed: `workstation-observability.md` v1 semantics: slot alignment and one decision per slot; bucket membership and emission; slow-counter records are not memory evidence. Known gaps: the collector bucket-alignment gap is removed (satisfied below); the empty fast windows written by the earlier collector are recorded | `infra/monitoring/README.md` defers to the doc (unchanged) | review            |
| Code      | changed: `collector.py`, `host.py`, `report.py`. Negative: no `records.py`, `storage.py`, `export.py`, `processes.py`, `runtime.py`, `kube.py`, CLI, installer or Netdata change                                                                                                                                                | `records.py` constants and `MetricStats` read              | `git diff --stat` |
| Tests     | changed: `test_collector.py` (new `FastCollectionTest`), `test_host.py`, `test_report.py`, `test_export.py`, `test_runtime_collector.py`; new `tests/host_fixtures.py`                                                                                                                                                          | —                                                          | below             |

## Verification

The real collector is driven through `_maybe_fast_tick()` with an injected monotonic clock, a counting meminfo reader and the real record store. Records are read back after `shutdown()` (`FastCollectionTest`).

| Required proof                                                                                                                                                                                                                                                     | Test                                                                | Result |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | ------ |
| 1. Five eligible slots: five observations, exact scheduled and actual times and values                                                                                                                                                                             | `test_all_five_eligible_slots_are_observed`                         | PASS   |
| 2. Missed interior slot: later values stay in their own slots                                                                                                                                                                                                      | `test_missed_interior_slot_keeps_later_values_in_their_slots`       | PASS   |
| 3. Repeated visits to one slot read once; low memory uses that observation                                                                                                                                                                                         | `test_repeated_visits_to_one_slot_read_once`                        | PASS   |
| 4. 3 h gap: direct advance, no catch-up reads, partial windows                                                                                                                                                                                                     | `test_large_gap_advances_directly_without_catch_up`                 | PASS   |
| 5–6. Start partway through minute 59 and hour 0, cross into minute 60 and hour 1 with unequal sample counts: each window counted once per tier, aligned partial buckets                                                                                            | `test_boundary_windows_join_their_own_buckets_once`                 | PASS   |
| 7. Gap over several buckets keeps the new bucket's data                                                                                                                                                                                                            | `test_gap_over_several_buckets_keeps_the_new_bucket`                | PASS   |
| 8. Shutdown flushes the active window and nonempty rollups                                                                                                                                                                                                         | `test_shutdown_flushes_active_window_and_rollups`                   | PASS   |
| H01a. Previous-window flush delays the clock 150 ms (past slot 0's grace): slot 0 missed, no read, later slot read at its own time                                                                                                                                 | `test_flush_delay_past_the_grace_leaves_the_slot_missed`            | PASS   |
| H01b. Flush delay 250 ms crosses into slot 1: read in slot 1 with the post-flush actual time                                                                                                                                                                       | `test_flush_delay_across_a_slot_boundary_reads_in_the_current_slot` | PASS   |
| H01c. Flush delay 1.25 s crosses a whole window: sample in the later window and slot, one 1-window gap record                                                                                                                                                      | `test_flush_delay_across_a_whole_window_starts_the_later_window`    | PASS   |
| H02. Two full five-sample windows 3 h apart: one gap record (exact interval, count, scope, session), report `gaps` and `partialRange`, 2 raw windows and 10 samples selected, export `events.jsonl` keeps the record and lists no unknown source, 10 meminfo reads | `test_skipped_whole_windows_are_one_disclosed_gap`                  | PASS   |
| 9. Real slow-counter records next to memory windows are not unusable; a malformed memory record still is                                                                                                                                                           | `test_report.py::test_slow_counter_records_are_not_memory_evidence` | PASS   |
| 10. Report aggregation, restart, low-memory suspension, storage, export                                                                                                                                                                                            | existing suites                                                     | PASS   |

**Negative evidence against the old source** (`git archive` of `3a5b85654` in a scratch directory):

- All seven `FastCollectionTest` cases fail on the old collector. It reads 0 times where 5, 4, 1, 3 and 2 reads are expected; its minute bucket starts are wrong; and the multi-bucket gap case errors on an empty rollup maximum. The only adaptation is calling the old `_maybe_fast_tick(now_s)` after `_start_fast_cadence`.
- Each central defect was also isolated:
  - **Old slot replay:** values `[1000, 2000, None, None, None]`.
  - **Old buckets:** one minute rollup at 3540 s with 2 windows; minute 60 dropped.
  - **Old `report.py`:** `test_slow_counter_records_are_not_memory_evidence` FAILS.

**Negative evidence against the reviewed candidate** (`git archive` of `15390f42c` with only the corrected `test_collector.py`): all four H01/H02 witnesses fail. With the 150 ms delay it reads 4 times where 3 are expected. With the 250 ms delay the value lands in slot 0 where slot 1 is expected. With the 1.25 s delay the sample lands in the skipped window (start 6 s where 7 s is expected). For the 3 h gap it writes no gap record.

**Suites (`infra/monitoring`, `python3 -m unittest`):** all 11 PASS, 189 tests:

| Suite                                               | Tests |
| --------------------------------------------------- | ----- |
| `test_cgroup`                                       | 16    |
| `test_collector`                                    | 28    |
| `test_export`                                       | 16    |
| `test_host`                                         | 14    |
| `test_install`, staged installation and composition | 15    |
| `test_kube`                                         | 13    |
| `test_processes`                                    | 12    |
| `test_report`                                       | 36    |
| `test_runtime_collector`                            | 5     |
| `test_runtime`                                      | 17    |
| `test_storage`                                      | 17    |

**Other checks:**

- `pnpm check:structure`: PASS against `origin/main` `dfad7142a`, merged into the branch at `12f9ed9d3`; main had no monitoring or governing-doc change since the `3a5b85654` base. The 11 suites were rerun after the merge: PASS.
- **Not run:** no live collector, Netdata, installation or real `/proc/meminfo` cadence measurement. Cadence remains best effort: synchronous slow workers can still delay visits, and the missed slots are disclosed.

## Reconciliation

- **Removed from Known gaps:** collector bucket alignment (proofs 5–7).
- **Added to Known gaps:** fast windows written by the earlier collector path hold no samples. This was demonstrated against the previous source; installed records were not inspected individually. They age out under fast-stream retention, and the missing observations cannot be recovered.
- **Technical doc, v1 fast path:** the window, slot, eligibility and actual time come from a reading taken immediately before the read, after any blocking close of the previous window. A skipped-whole-window gap is disclosed by one coverage record, which the report shows under `gaps` and export keeps.
- **Open, outside scope:** making the synchronous slow samplers concurrent.
