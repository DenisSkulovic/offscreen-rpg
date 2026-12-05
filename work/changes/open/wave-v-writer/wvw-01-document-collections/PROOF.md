# WVW-01 | Proof

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | `pnpm --filter @offscreen/document-collections build`, `typecheck`, `test`; `pnpm --filter @offscreen/db-migrations build && … test` (identity, history, schema baseline); `pnpm --filter @offscreen/db test`; `pnpm repo:module-graph` shows no new violation; `git diff --check` |
| LIB-Q1 native | Group owner acceptance | Interval invariants, rename swap, last-owner race, version ABA (A→B→A), lost COMMIT resolved by receipt, managed publication rollback leaves no edition, body, or projection |
| LIB-Q2 native (provider part) | Same | Exact edition reads, UTF-16 range reads over a 2.6 MB body, no absolute path, writes refused, authorization before mount |
| LIB-Q3 native | Same | Bytes per edition on an edit-heavy synthetic story, with deduplication observed |
| PD-3 native | Same | A unique-token body over the 1 MB `tsvector` ceiling is stored and published, with a NULL vector; `grep` finds it; ranked search finds it only if it matches, by bounded direct matching (OD-4, WVW-02) |

**Resource.** A disposable PostgreSQL 18 cluster via `DB_TEST_ADMIN_URL`, run serially with the other packages' native suites (cluster-global roles). There is no production migration execution.
