# WVW-01 | Proof

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | `pnpm --filter @offscreen/document-collections build`, `typecheck`, `test`; `pnpm --filter @offscreen/db-migrations build && … test` (identity, history, schema baseline); `pnpm --filter @offscreen/db test`; `pnpm repo:module-graph` shows no new violation; `git diff --check` |
| LIB-Q1 native (N01) | **Join** (early release gate) | Interval invariants, rename swap, last-owner race, version ABA (A→B→A), lost COMMIT resolved by receipt, managed publication rollback leaves no edition, body, or projection |
| LIB-Q2 native (provider part, N01) | Join | Exact edition reads, UTF-16 range reads over a 2.6 MB body, no absolute path, writes refused, `authorize(tx)` runs in the read's own transaction before data |
| LIB-Q3 native (N01) | Join | Bytes per edition on an edit-heavy synthetic story, with deduplication observed |
| Chunk storage native (N01) | Join | An 8 MiB body of unique tokens is stored; every chunk row exists, with a non-null `tsv`; managed rollback leaves no chunk rows. **Search results are proved in WVW-02, not here.** |

**Resource.** A disposable PostgreSQL 18 cluster via `DB_TEST_ADMIN_URL`, run serially with the other packages' native suites (cluster-global roles). There is no production migration execution.
