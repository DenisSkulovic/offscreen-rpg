# W6-06 | Proof

All NOT RUN at planning. Native gates use a disposable PostgreSQL 18 behind `DB_TEST_ADMIN_URL`; unset means NOT RUN, never PASS. No provider, Temporal or network is involved.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | `@offscreen/story-play` build, typecheck and unit tests; `tools/db-migrations` tests (baseline, journal, rolling guards); `pnpm build`, `pnpm lint:deps` (JSON report `summary.error` 0), `pnpm lint:deps:test` and ESLint on the touched packages, including the Usage `./composition` importer and `observeAttempt` restrictions; `exports` resolves `./admission` and still cannot reach `commitPublication` or `publishGenerated` |
| G02 native (T07) | Join | Cases below |
| T0 lock-hold p99 | W6-11 | DUR §5 capacity gate, measured under queueing in joint qualification |

## G02 cases

**Launch and replay:**
- Two connections send the identical launch: one story, admission, attempt (`start_state = pending`, `usage_operation_id` set), Usage operation and receipt; both get the same result.
- The same with the command-key lock bypassed by a test hook: Stories serializes, the loser sees `replayed`, re-reads the receipt and replays.
- The same key with a different intent: `operation_conflict`, no second Usage operation.
- Policy-only difference (`opening_policy`, consent): a different command.
- A premise with NUL and a non-BMP character round-trips; the receipt intent holds its content digest, and the body is a `story_play_content` row.

**Quote:**
- Expired by the primary clock at step 4: `quote_expired`, no rows.
- Foreign actor, another `launchId`, a changed selection or changed caps: refused, no rows.
- Signed by the previous key: accepted while in the ring; after removal: refused.

**Finance:**
- Combined affordability below initialization + opening: `insufficient_allowance`; no story, admission or Usage row.
- **Commit ambiguity:** a `financeTransaction` stub that fails after the body yields `commitUnknown` from T04 and a status read that answers from durable state, never a refusal (unit level; native commit loss is not reliably provokable and is covered by the conclusive-absence cases).
- A Usage lock timeout (`lock_timeout = 1s`) while another connection holds the finance lock rolls back with no rows.

**Conclusive absence** ([§2.2](../../../../designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0)), with a short test TTL:
- Unexpired quote: `launch_unknown`, `certainAfter = expiresAt`, and the read takes no advisory lock (asserted through `pg_locks`).
- T0 paused by a test hook while holding the command-key lock, quote then expired: the status read waits; T0 commits → the read returns the admitted launch; T0 rolls back → `launch_not_admitted`.
- The status read's lock wait exceeds 2 s: `launch_unknown`.
- After `launch_not_admitted`, a T0 for the same key refuses `quote_expired`.
- Missing token, bad MAC, rotated-out key, other actor's token: `launch_unknown`. A foreign actor's receipt is indistinguishable from a missing one.

**Commands:**
- Decision on a stale `expectedPublicationId`: `decision_superseded`; on an option not offered: refused.
- Two different decision keys racing for one base slot: one admission; the loser creates no Usage operation.
- Opening start without `hold` and without `opening_block`: refused. With the block set: admitted, the block row is unchanged.
- `admitOpeningInTransaction` with an unaffordable opening: `opening_block = funding_unavailable` committed, no admission, no Usage operation.
- Retry: `held` predecessor → `retry_not_eligible`; `failed_known` with an uncertain physical attempt → refused; cleared predecessor → a new attempt on the same admission with a new Usage task.
- `opening_policy = hold` with the default refusing predicate: `hold_not_permitted`. A launch requesting `inspect` with the default `designate`: `inspection_not_permitted`, no rows.
- `admitOpeningInTransaction` sets `consent_expired` once per validity condition: changed `priceDigest`, a raised opening cap, a revoked participant, a passed initialization deadline.
- The trusted context re-reads under the held locks: revoking the participant between quote and T0 refuses with no Usage row.

**Prepared launch:** one story whose `direction` equals the release `START.md`, prepared-opening admission, publication sequence 1 `authored`, no attempt and no Usage row; a client-supplied body is refused.

**Role:** every G02 case runs as the disposable composition fixture role (W6-04 T07).

**Lock order:** a decision racing `commitPublication` for the same story and a T0 racing a Usage settlement: no deadlock in either order.

## Owned elsewhere

- HTTP status codes, body limits and owner-tag precedence: W6-08.
- Workflow start after commit, reconciler auto-advance: W6-07.
