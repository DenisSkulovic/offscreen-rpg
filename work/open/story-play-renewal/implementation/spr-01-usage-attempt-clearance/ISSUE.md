# SPR-01 | Usage: exact attempt clearance and replay-only reservation

**State:** Done
Joined the renewal, merged to `main` in `e6c836bb8`; epic acceptance (built-result review, scripted journeys) pending.

Part of [SPR-E1](../EPIC.md). **Kind:** requirements change, baselined (USG-56, USG-57 are `(not built)`).

**Outcome:** Story Play can ask, inside `financeTransaction`, whether one exact physical attempt is settled with no open flag, and can replay a reservation without any risk of a new allocation.

**Requirements:** [Usage, step result clearance](../../../../../packages/commerce/usage/REQUIREMENTS.md#required-behavior) USG-56 and USG-57, under USG-7, USG-34 and [financial integrity: dispatch](../../../../../docs/system/financial-integrity.md#required-behavior). Consumer: Story Play SP-66 and SP-65 (SPR-04 T02).

**Mechanism map:**

- **Add:** `attemptClearance(tx, fin, { operationId, attemptKey, binding })` in `src/clearance.ts`, exported from `@offscreen/usage/composition`: reads the one attempt row under the finance lock and answers `clear`, `pending`, `flagged` or `absent`. It never reads spending eligibility, never requires a closed operation and is not `clearance` (USG-34 stays as it is).
- **Modify:** `reserveAttempt` in `src/attempts.ts` takes an optional `expect: 'existing'`. With it, the call only compares the stored attempt's original facts (operation, key, binding, source, provider, item, amount; Usage stores no per-attempt deadline) and refuses with `reservation_mismatch` when the attempt is missing, differs or is no longer reserved; it allocates nothing on any path.
- **Retain:** every other Usage mechanism.
- **Remove:** nothing.

## T01 | attempt clearance and replay-only reservation | Ready

Mechanism: Usage's attempt read and the reservation replay path, with their tests.
Outcome: USG-56 and USG-57 pass; their `(not built)` markers are removed.
Requires: none. Base: the integration branch at its cut.
Start from: `packages/commerce/usage/src/{clearance,attempts,settlement,transaction}.ts`, `src/composition/index.ts`, the attempt and flag tables in `src/db`, existing tests under `packages/commerce/usage/test`.
Requirements: USG-56, USG-57; USG-34 unchanged; one owner per fact (the attempt row is the authority).
Boundaries: Usage only; no Story Play file. Shared resources: none (no migration: both read existing rows).
Algorithm: `attemptClearance`: `assertActive(fin, tx)`; select the attempt by `(operation_id, attempt_key)`; `absent` if none; if its binding differs, `absent`; `clear` when state is settled and no unacknowledged flag references it; `flagged` when such a flag exists; else `pending`. Replay-only `reserveAttempt`: lock the attempt row (`lockAttempt`), compare every original fact (as above), and return the stored reservation unchanged or refuse; never call `moveTotals`.
Disappears: nothing.
Tests: write USG-56 and USG-57 specification tests first (unit and the PostgreSQL suite), each with a discriminating negative: a settled attempt with an open flag is `flagged`; an expected-existing reservation whose amount differs refuses and leaves totals unchanged. `pnpm --filter @offscreen/usage test` and `test:integration` (needs `DB_TEST_ADMIN_URL`), in the issue worktree.
Gate: pnpm check:structure
Stop: if an existing caller depends on `reserveAttempt` allocating on a replay, stop and report it.

**T01 record:** `6db8deab8`; unit suite PASS (18), `pnpm check:structure` PASS; the Usage PostgreSQL suite PASS 53/53 on a throwaway PostgreSQL 18.7 (2026-12-18). One line outside Usage, forced by the type check: `reservation_mismatch` in `apps/api/src/http/refusal-codes.ts`, replaced by SPR-05's table. Joined the integration branch as `c9dcfe626`; API and Usage typecheck and `pnpm check:structure` PASS on the merged tree.

**Closure:** joins the integration branch with its suites passing; the Usage README source map names the two functions.
