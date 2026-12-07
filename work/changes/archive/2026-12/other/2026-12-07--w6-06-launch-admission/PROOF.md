# W6-06 | Proof

G01 and G02 PASS ([T07 receipt](#receipt-t07-migration-and-gates-2026-12-07)); the T0 lock-hold measurement is NOT RUN and belongs to W6-11. Native gates use a disposable PostgreSQL 18 behind `DB_TEST_ADMIN_URL`; unset means NOT RUN, never PASS. No provider, Temporal or network is involved.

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
- Combined affordability below initialization + opening: `insufficient_allowance`; no story, admission or Usage row. Two stories of one account share that allowance, with no story policy row.
- **Commit ambiguity:** a `financeTransaction` stub that fails after the body yields `commitUnknown` from T04 and a status read that answers from durable state, never a refusal (unit level; native commit loss is not reliably provokable and is covered by the conclusive-absence cases).
- A Usage lock timeout (`lock_timeout = 1s`) while another connection holds the finance lock rolls back with no rows.

**Conclusive absence** ([§2.2](../../../../../designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0)), with a short test TTL:
- Unexpired quote: `launch_unknown`, `certainAfter = expiresAt`, and the read takes no advisory lock (asserted through `pg_locks`).
- T0 paused by a test hook while holding the command-key lock, quote then expired: the status read waits; T0 commits → the read returns the admitted launch; T0 rolls back → `launch_not_admitted`.
- The status read's lock wait exceeds 2 s: `launch_unknown`.
- After `launch_not_admitted`, a T0 for the same key refuses `quote_expired`.
- Missing token, bad MAC, rotated-out key, other actor's token: `launch_unknown`. A foreign actor's receipt is indistinguishable from a missing one.

**Commands:**
- Decision on a stale `expectedPublicationId`: `stale_head` (HTTP maps it to `decision_superseded`); on an option not offered: refused.
- Two different decision keys racing for one base slot: one admission; the loser creates no Usage operation.
- Opening start without `hold` and without `opening_block`: refused. With the block set: admitted, the block row is unchanged.
- `admitOpeningInTransaction` with an unaffordable opening: `opening_block = funding_unavailable` committed, no admission, no Usage operation.
- Retry: `held` predecessor → `retry_not_eligible`; `failed_known` with an uncertain physical attempt → refused; cleared predecessor → a new attempt on the same admission with a new Usage task.
- `opening_policy = hold` with the default refusing predicate: `hold_not_permitted`. A launch requesting `inspect` with the default `designate`: `inspection_not_permitted`, no rows.
- `admitOpeningInTransaction` sets `consent_expired` once per validity condition: changed `priceDigest`, a raised opening cap, a revoked participant, a passed initialization deadline.
- The trusted context re-reads under the held locks: revoking the participant between quote and T0 refuses with no Usage row.

**Prepared launch:** one story whose `direction` equals the release `START.md` and whose revision 1 holds the prepared pin, release ceiling and locks; prepared-opening admission, publication sequence 1 `authored`, no attempt and no Usage row. A client-supplied ceiling, lock, origin, release text or publication body is refused. A refused publication leaves no row. An identical command replays after the release is delisted and after the quote expires.

**Role:** every G02 case runs as the disposable composition fixture role (W6-04 T07).

**Lock order:** a decision racing `commitPublication` for the same story and a T0 racing a Usage settlement: no deadlock in either order.

## Owned elsewhere

- HTTP status codes, body limits and owner-tag precedence: W6-08.
- Workflow start after commit, reconciler auto-advance: W6-07.

## Receipt: T01 and T02 (2026-12-07)

Base `fc1c53e3a`. Node 24.19.0.

| Check | Result |
| --- | --- |
| `turbo run build typecheck test --filter=@offscreen/story-play...` | PASS (24/24 tasks; `story-play` unit 109/109) |
| eslint on `story-play` `src` and `test` | One finding, in an untouched integration test |
| `story-play` `test:integration`, disposable PostgreSQL 18.7 | **FAIL, expected until migration 0011:** 4 of 154 pass; inserts name `composition_digest`, which no migration creates |
| `@offscreen/db-migrations` test | **FAIL, expected until 0011:** the schema drift case (`unchanged actual registry passes`); it passes 11/11 at the base |
| Migration, G02 | NOT RUN |

The branch is not joinable until T07 generates the migration and both suites pass.

## Receipt: T02a shared account allowance (2026-12-07)

Candidate: the Change head containing the review corrections. Node 24.19.0, disposable PostgreSQL 18.7 (loopback), synthetic test-owned authority.

| Check | Result |
| --- | --- |
| `@offscreen/usage` unit | PASS 78/78 (78/78 at `d9baaa7e2`) |
| `@offscreen/usage` `test:integration`, composition and custody included | PASS 73/73, 0 skipped (63/63 at `d9baaa7e2`; ten new cases) |
| `@offscreen/story-play` unit, with the prepared quote | PASS 110/110 |
| Workspace `turbo run build typecheck test` | 68/69: `db-migrations` schema drift, expected until 0011 |
| Migration, privileges | Unchanged |

New native cases: two stories draw on one account allowance with no story policy row; exact headroom opens and one micro-USD above refuses; a purpose rule counts only its proposal and a shared rule counts both; held and settled expense stay counted; three-scope operations refuse reservation and dispatch and still release, settle, close and inspect; a stored story policy with rules refuses that story only; a missing platform or account policy refuses; the composing role can write no policy or operator record. Review cases add: an over-committed story row does not block lane resume; a recorded story publication replays; a permit ends within an applicable fixed window; a stored digest mismatch refuses.

**Independent review** of `d9baaa7e2..b9c4ff84e`: no Critical or High. Fixed: lane resume read story rows nobody can republish (Medium); weak assertions and missing cases. Residual: the story cutover check does not verify the stored digest (Low); a story refused `story_policy_cutover` has no clearing operation, which belongs to a Usage cutover decision if any retained database holds a non-empty story policy.

## Receipt: T07 migration and gates (2026-12-07)

Migration `0011_narrow_pyro` (no grant lines: it only extends tables that already carry them). Node 24.19.0, disposable PostgreSQL 18.7 on loopback, synthetic test-owned authority.

| Check | Result |
| --- | --- |
| `turbo build typecheck test` for `story-play...` and `db-migrations` | PASS 34/34 tasks; story-play unit 152/152, usage 78/78, db 45/45, db-migrations 23/23 |
| `pnpm build`; `lint:deps` error count; `lint:deps:test` | PASS |
| eslint on touched packages | Clean on changed files; 37 `no-undef` errors in untouched `tools/db-migrations/scripts/*.mjs` |
| story-play `test:integration` | PASS 200/200. One earlier run failed the 8 MiB delta-size case, which builds random bytes and is unchanged here; it passed on every rerun |
| usage `test:integration`, fresh instance | PASS 73/73 |

Native admission runs as a composition role with `game_runtime`'s own grants on the Story Play, Usage, Stories, Storyteller and Collections tables it touches; the harness reproduces the Usage fixture's grants without its synthetic authority schema. Not proven natively: launches with references or a template pin, inspection designation, commit loss, and anything needing the executor. The export guard in `writer-joint.integration.ts` now allows `./admission` from the API and Worker only.

## Review (2026-12-07)

Independent source review of `a68869b99` against the target: **join**, no Critical or High finding. It ran no suites and did not review test or fixture code. Recorded with owners:

| Severity | Finding | Owner |
| --- | --- | --- |
| Medium | A duplicate command can be refused `transaction_failed` (1 s finance lock before replay) while the original commits. HTTP must answer "check status", never a definitive non-admission, or a client could requote and pay for a second story | W6-08 |
| Medium | Every status read of a `failed_known` launch or operation takes the global finance lock to decide the retry offer | W6-08 (rate limit), W6-11 (measure) |
| Medium | `admitInTransaction` remains for tests and fixtures only and creates attempts with no Usage operation; remove it when those fixtures move to the funded admissions | W6-07 |
| Low | Migration 0011 leaves existing attempts `start_state = 'pending'`; the reconciler also filters `status = 'running'` and a non-null `usage_operation_id` | W6-07 |

