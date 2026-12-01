# IF-E1-20 | Proof (offline only)

Source `e5d6e7cda`, base `26ad3007e`. Observed model: Sonnet 5.5 (one bounded worker; parent re-ran every check).

| Command | Exit | Result |
|---|---|---|
| `pnpm exec turbo run build --filter=@offscreen/usage-custody... --filter=@offscreen/inference-custody-cli...` | 0 | PASS |
| `pnpm --filter @offscreen/usage-custody test` | 0 | 228/228 (was 227) |
| `node --test --test-timeout=60000 .../inference/qualify.test.mjs` | 0 | 120/120 (was 119) |
| `node --check` fixture-db, sql-cases, qualify.test (.mjs); `git diff --check` | 0 | |

Previous full-battery receipts (IF-E1-17/18/19 PROOF.md) are preserved and were not repeated.

**Discrimination:** the worker replaced the dispatch guard condition in compiled output with `false` and the new dispatch test failed (17 pass, 1 fail); the output was restored and rebuilt by the parent. The fake-backed history-projection test fails with `history-unproved-not-refused`, `history-unproved-scope-changed` and `history-unproved-financial-changed` for a missing refusal or unexpected writes.

**NOT RUN / transferred SQL obligation (joint owner proof):** the unproved-operator crossing inside `historical-import/history-projection` against real Docker/PostgreSQL (real protected-session catalog). Must observe: real operator returns `refused/invalid-history`; platform scope pointer, immutable revision rows, financial rows and the legacy witness are unchanged; then the existing positive rev2 (cap 40029) / rev3 (cap 40030) sequence admits through the frozen verifier. All 25 SQL segments and 5 native groups remain NOT RUN.

**Unverified live assumptions:** the real operator surfaces exactly `invalid-history` for an unproved verifier on that snapshot (consistent with history.ts source, not executed); the persisted platform snapshot shape matches fixture reads; a second `operator` database handle opens and closes cleanly.
