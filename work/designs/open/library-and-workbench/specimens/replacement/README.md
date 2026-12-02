# Library / Workbench replacement specimen | SQL-only draft save

This executable specimen saves an edited Markdown draft body in PostgreSQL using one ordinary managed transaction. It is design experimentation only: tables are not registered in the migration journal and nothing here promotes the replacement architecture into production.

`saveDraft(database, trustedScope, input)` validates bounded input, then runs a single read-committed worker transaction with retry none. It locks the scoped workbench row `FOR UPDATE`, replays exact prior requests via `edit_receipt`, requires the draft version to match `expectedVersion`, enforces 32 edits and 1 MiB cumulative accepted bytes per workbench, updates `draft`, inserts the receipt, and bumps workbench counters. All three writes commit together or roll back together.

**Production integration boundary (not proved here):** the specimen checks only that the supplied `ownerId`, `campaignId`, `operationId`, and `workbenchId` match the locked workbench row. A production handler must compose the current campaign-operation authorization checks in the same transaction before workbench locking. Uncertain database commit outcomes propagate as the existing `DatabaseTransactionError` `commit-unknown` category; the same `requestId` may be retried.

**Proof limitations:** no new-document flow, publication, search, reference imports, network or object storage, effect permits, or campaign authority joins. Tests require operator-provided disposable loopback PostgreSQL targeting `offscreen_db_test` via `DATABASE_TEST_URL`.