# IF-E1-24 | Protected-session refusal translation

**State:** Done (source scope). Owner-commissioned 2026-12-02. Source commit `183add38e`; offline closure PASS (see [PROOF](PROOF.md)); independent focused source acceptance recorded in PROOF; fresh live qualification recorded separately by the qualification receipt.

**Baseline:** `87894ca95296fde5b598f3e7472616752da60ed9`. Previously accepted source `3b1df0d1e` is preserved outside this error-translation seam.

**Correction:** `usage-custody/src/storage.ts::mapTransactionError` recognized only the direct private `ProtectedSessionRefusedError`. The real database transaction wrapper (`db/src/transaction/attempt.ts` -> `errors.ts::classifyDatabaseError`) rolls back and rethrows an application-category `DatabaseTransactionError` whose immediate cause is the original exception, so a catalog authority refusal was predicted to surface as `refused/invalid-state` instead of `refused/not-authorized`. The mapping now recognizes the direct refusal, or an application-category `DatabaseTransactionError` whose immediate cause is an actual `ProtectedSessionRefusedError`, by class identity only. Unavailable/timeout, commit-unknown and every other mapping are unchanged; no catalog or db package change; no message matching or arbitrary cause traversal.

**Triggering evidence:** D03 qualification attempt 4 (source `87894ca95`) failed `migrations-roles/roles` with `runtime-extra-user-name-not-refused`. The failed journal (`87894ca95296-d0681df5b63a6cac.ndjson`, 24 records, last hash `2b215c2538fcc51dc02535f742c10fdb6338928a223c89ba76f1d9d1d68a2db2`) records only the segment code, not the returned pair; the runtime explanation is therefore a diagnosis proved offline below, not an observed live fact.

**Write scope:** `packages/commerce/usage-custody/src/storage.ts`; `packages/commerce/usage-custody/test/authority.test.ts`; this archive and ledger records.

**Not done here:** no provider calls, funded activation, D06, foreign mutation, namespace deletion or main integration.
