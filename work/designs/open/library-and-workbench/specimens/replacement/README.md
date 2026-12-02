# Library / Workbench replacement specimen | SQL-only draft save

This executable specimen saves an edited Markdown draft body in PostgreSQL using one ordinary managed transaction. It is design experimentation only: tables are not registered in the migration journal and nothing here promotes the replacement architecture into production.

`saveDraft(database, trustedScope, input)` copies and validates trusted scope and request fields before `database.transaction` (worker, read-committed, retry none). Inside one transaction it locks the scoped workbench `FOR UPDATE`, replays exact prior requests via `edit_receipt`, requires matching draft version, enforces 32 edits and 1 MiB cumulative accepted bytes, updates `draft`, inserts the receipt, and bumps workbench counters. Application refusals thrown in the transaction are rethrown as bare `SaveDraftRefusal`; infrastructure outcomes stay `DatabaseTransactionError`.

**Production integration boundary (not proved here):** the specimen checks only that the supplied `ownerId`, `campaignId`, `operationId`, and `workbenchId` match the locked workbench row. A production handler must compose the current campaign-operation authorization checks in the same transaction before workbench locking. Uncertain database commit outcomes propagate as `DatabaseTransactionError` `commit-unknown`; the same `requestId` may be retried.

**Proof limitations:** no new-document flow, publication, search, reference imports, network or object storage, effect permits, or campaign authority joins.

**Executable test gate:** set `DATABASE_TEST_URL` to an explicit loopback URL with path `/offscreen_db_test` and no query-string overrides. The suite refuses a pre-existing `specimen_lib_wb_replacement` schema, creates schema and tables in one transaction, and drops only what it created after tests settle.

**Module resolution (not fixed by changing cwd):** Node resolves bare imports such as `drizzle-orm` from the importing file's directory upward. From this design path, add an ignored specimen-local link `node_modules/drizzle-orm` → `../../../../../../packages/foundation/db/node_modules/drizzle-orm` (verify the target exists; do not overwrite an existing path). Build `@offscreen/db` so `packages/foundation/db/dist/src/index.js` exists. Imports in `save-draft.ts` use that public entrypoint. Do not commit `node_modules`.