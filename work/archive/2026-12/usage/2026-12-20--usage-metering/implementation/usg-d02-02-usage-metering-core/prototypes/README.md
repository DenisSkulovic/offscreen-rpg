# USG-49 measurement

Measures [USG-49](../../../../../../../../packages/commerce/usage/REQUIREMENTS.md): opening, reserving, authorizing, settling and closing read and write a bounded number of rows found by key whatever the history; target p95 <= 100 ms at 1,000,000 past operations and 20 changes per second.

Files: `measure.mjs` (loader driver, reconciliation, timed runs, plans), `load.sql` (set-based synthetic history), `receipts/usg49-1m.json` (the first run, 7f47ccd8e), `receipts/usg49-1m-final.json` (the run of the final code, 6f9be10d9).

## Reproduce

```text
cd packages/commerce/usage && pnpm build && rm -rf build && pnpm exec tsc -p tsconfig.test.json
USAGE_TEST_ADMIN_URL=postgres://postgres:<pw>@127.0.0.1:<port>/postgres \
  node work/archive/2026-12/usage/2026-12-20--usage-metering/implementation/usg-d02-02-usage-metering-core/prototypes/measure.mjs \
  --operations 1000000 --receipt <receipt.json>
```

The fixture creates a fresh database with the real migration history and drops it at the end. About 6 minutes, 1.9 GB of tmpfs.

## Environment (measured run, 2026-12-20, worktree commit 7f47ccd8e plus the T05 edits)

i7-13700 (12 logical CPUs), 13.7 GiB, WSL2; PostgreSQL 18.7 in Docker container `usg-test-pg`, data on tmpfs, `shared_buffers` 128 MB, `fsync` on; Node 24.19, pg 8.23. Client and server share the machine over loopback, so figures exclude network latency.

## Data

1,000,000 closed operations (1,700 of them the target account's) over 399 days, 10,001 accounts, 1,200,000 allocations, 1,240,000 attempts, 1,200,000 settlements, 129,685 meters, 5,362,101 meter days, 6,972 elapsed windows; 5% failed operations, 20% with two allocations. The platform and the target account have 32 active limits each (platform: lifetime, day, week, month; target: lifetime, month, elapsed 60, elapsed 300; eight scopes of all five shapes each). Other accounts have a lifetime and a month limit. The loaded projection passes the USG-38 reconciliation helper (`reconciliationOfLoad`) and still passes after the timed runs, which wrote through the real functions (`reconciliationAfterRuns`). The helper's `is not distinct from` joins are rewritten to the equal hashable form because they are quadratic at this size; nothing else is changed. The rewrite was exercised only by passing on loaded data; no negative control was run for it (NOT RUN).

## Results

Per-change latency in ms, one `financeTransaction` per change, sequential, scripted mode. Typical: one allocation, 300 operations after 50 warm-up. Worst case: 8 distinct routes against all 64 limits, 200 operations after 30 warm-up (reserve, authorize and settle are per allocation).

| Phase | typical p50 / p95 / p99 / max | worst p50 / p95 / p99 / max |
| --- | --- | --- |
| open | 5.6 / 6.5 / 8.1 / 9.8 | 34.7 / 38.7 / 43.7 / 45.1 |
| bind | 1.5 / 1.9 / 2.4 / 2.6 | 1.5 / 1.9 / 2.1 / 2.4 |
| reserve | 3.3 / 4.1 / 5.0 / 7.0 | 3.1 / 3.8 / 4.7 / 6.3 |
| authorize | 2.2 / 2.6 / 4.0 / 4.8 | 2.1 / 2.5 / 3.0 / 4.0 |
| settle | 6.5 / 7.6 / 9.9 / 10.6 | 6.2 / 7.1 / 8.8 / 11.5 |
| close | 3.6 / 4.2 / 5.2 / 7.4 | 12.8 / 14.1 / 16.4 / 18.6 |
| whole operation (sum of its changes) | 22.8 / 26.0 / 33.7 / 37.6 | 141.1 / 153.6 / 175.1 / 196.0 |

Throughput, paced at 20 changes per second for 60 s each (1,201 changes): typical achieved 20.01/s, p95 9.9 ms (worst phase p95: settle 11.2); worst case achieved 20.02/s, p95 16.4 ms (worst phase p95: open 40.9). Every change started on time (max start lag 0.001 ms).

## Plans

`plans` holds `EXPLAIN (ANALYZE, BUFFERS)` of every statement of one typical and one worst-case operation at 1M history (rolled back). Every statement is a primary-key or index access with a bounded row count (limits 64 rows, meters 16 rows by scope key, meter days at most 31 days per meter by key range) except one:

- **Newest elapsed window** (`select distinct on (limit_id) ... from usage_limit_window where limit_id in (...) order by limit_id, starts_at desc`) reads every window of the account's elapsed limits and sorts them: seq scan, 6,972 rows, 13.9 ms in the worst case. Its cost is proportional to the number of windows an account's elapsed limits have accumulated, not bounded by key. `newestWindowGrowth` repeats it with more windows (rolled back): 6,972 windows 4.8 ms p95, 22,972 14.1 ms, 86,972 51.2 ms, 160,572 (9,600 per limit, the most a 60-minute limit can have in 400 days) 90.9 ms; the worst-case open would then exceed 100 ms.

## Verdict

The timed runs above are of commit 7f47ccd8e. They found the one read not bounded by key, the newest elapsed window (seq scan and sort of every window of the account's elapsed limits).

**Corrected and re-measured.** `newestWindows` in `src/counting.ts` reads each limit's newest window with one primary-key lookup (lateral `order by starts_at desc limit 1`, at most 32 per payer). Plan at 160,000 windows over 16 limits: before, seq scan, hash join and external-merge sort, 160,000 rows, 99.9 ms; after, Index Only Scan Backward on the primary key, 1 row per limit, 0.115 ms.

Rerun on clean commit 6f9be10d9 (receipt `receipts/usg49-1m-final.json`, same load and machine, quiet): **met**.

| Run | All changes p95 | Largest phase p95 |
| --- | --- | --- |
| Sequential, typical | — | settle 14.8 ms |
| Sequential, worst case (8 allocations, 64 limits) | — | open 31.0 ms |
| 20 changes per second for 60 s, typical (20.01/s achieved) | 11.4 ms | settle 14.7 ms |
| 20 changes per second for 60 s, worst case (20.01/s achieved) | 22.2 ms | open 42.9 ms |

Reconciliation of the load and after the runs: PASS. The timed plans show the newest-window read as an index scan on `usage_limit_window`'s primary key and no seq scan of a large table. The receipt's `newestWindowGrowth` section still times the old query text copied into `measure.mjs`; it documents the defect, not the shipped read.

NOT RUN: a lower-history comparison run (the 20,000-operation smoke run showed the same shape but is not recorded); live mode (USG-50 allows one open live operation); concurrent clients (the global lock serializes changes).
