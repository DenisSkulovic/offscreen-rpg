# E1 runtime | admission, transaction truth and consumer custody

**Standing:** selected design candidate within the open dossier, not owner-ratified or canonical. **Source:** main `bdf8b34f1fc62e15bf6cff8370628d35a445bf6e`, 2026-11-28. Compare against `337c13af3c19b5e093fc484980a47bb5553412c1` shows only product/wiki and dossier changes; no runtime changes. This document owns the proposed runtime contract. [Source landscape](SOURCE-LANDSCAPE.md) retains findings; [target](TARGET.md) owns other workstreams. No executable Change, native experiment, live permission or source modification here.

## 1. Source-derived decision

`packages/db/src/database.ts:createDatabase` creates one pg Pool, binds the managed runtime and exposes `db`, `withClient`, `transaction`, `checkConnection`, `telemetrySnapshot`, `close`. `connection/managed-client.ts:createManagedClientRuntime` wraps `admission.acquire` and tracks outstanding operations, stops admission and awaits both outstanding callers and actual drained permits before `pool.end`. `connection/admission.ts:createAdmissionController` owns the FIFO, queue/acquisition guards, late connect cleanup, permit, callback settlement and release. Its successful-callback deadline check is unconditional. `transaction/execute.ts:executeManagedTransaction` owns monotonic whole-transaction budget, retry and transaction telemetry. `transaction/attempt.ts:runOneAttempt` owns BEGIN, local timeouts, same-client Drizzle handle, callback, COMMIT and rollback. `commitClient` already distinguishes COMMIT, ROLLBACK, definite server refusal and unknown acknowledgment. `transaction/errors.ts` bounds classification and conflict retry. `transaction/types.ts` exposes the existing Drizzle transaction type. The dependencies are pinned to pg 8.23.0 and Drizzle 0.45.2. `managed-transaction.test.ts` has a native-constructor type compatibility fixture and fake query client, not proof of every driver behavior.

H01 consists of two related execution-boundary failures:

1. An attempt returns only after a COMMIT acknowledgment. The admission controller overwrites a successful callback with timeout when its total deadline elapsed. The public caller may retry a committed operation on the false premise that it failed. A pre-COMMIT budget check does not protect against a late acknowledgment.
2. The attempt catch decides whether to roll back using the classified error category, not solely its own commit phase. A callback can reject with `DatabaseTransactionError('commit-unknown', ...)` (or a cause chain with that category) before COMMIT is attempted. Current code skips ROLLBACK and has not requested discard. A client with an active transaction can return to the pool. Do not rely on callback discipline to make this cleanup safe.

### Alternatives

| Approach | Decision |
| --- | --- |
| Delete the admission deadline check globally | Reject. Changes established raw callback behavior, does not fix phase ownership. |
| Expose a public allow-late-success switch | Reject. Lets arbitrary callers weaken raw execution contract. |
| Race COMMIT against a deadline or return early and release | Reject. Cannot know the durable outcome; unsafe reuse. |
| Add an outcome envelope / second transaction runtime / ORM replacement | Reject. No need for a new public result protocol or duplicate lifecycle. |
| Internal transaction-specific successful settlement mode + phase-aware rollback | Select. Existing attempt fulfills only after acknowledged COMMIT. Existing admission remains sole lease owner; generic raw callback semantics stay unchanged. |

## 2. Public consumer seam and ownership

Preserve the existing root exports, `Database`, `Transaction`, policy/error vocabulary, and signatures of `createDatabase`, public `withClient`, `transaction`, `checkConnection`, `telemetrySnapshot`, `close`. No new public method or package. Existing direct `db` (including Better Auth) remains explicitly unmanaged for E1; it uses the same physical pool but is not counted by managed admission. Do not claim the bounded FIFO covers direct consumers or perform a mass caller migration.

New domain commands should use `database.transaction(policy, async tx => ...)`. Pass the exact `tx` to composing domain functions, including existing outbox enqueue; they do not start another top-level transaction. For a new managed read that needs the typed query API, use the same entry with `readOnly: true`, read committed unless stronger snapshot semantics are actually required, and `retry: 'none'`. No new typed read facade in E1. Keep the domain's operation name, workload, budget and actual isolation/retry decision explicit. Retain raw `withClient` for existing low-level compatibility and probes, not the preferred domain mutation API. Raw callback success after its deadline may still be rejected; it is not an atomic durable-result contract. Do not introduce new durable effects through it. No silent retry of a raw or direct operation.

```ts
// Illustrative proposed usage; no new domain or schema is introduced.
const result = await database.transaction(
  {
    name: 'domain.command', workload: 'interactive',
    isolation: 'read committed', readOnly: false, retry: 'none',
    timeoutMs: 10_000, statementTimeoutMs: 5_000, lockTimeoutMs: 2_000,
  },
  async tx => executeAuthorizedCommand(tx, stableCommandId),
);
```

The callback is trusted SQL-only server code, not a security sandbox. It must await all work; no external provider/network/Temporal effects, manual top-level transaction control, release, session ownership changes, escaped handle, unawaited operations or irreversible in-memory effects. Explicit caller-owned savepoint composition may use the existing Drizzle transaction surface, not a hidden nested pool checkout. The handle is not runtime-revocable; no new facade claiming revocation. Domain owner still selects predicates, locks, invariants, authorization, stable command identity, error mapping and idempotency/reconciliation. Preserve existing outbox, accounting and authorization semantics. SQL-free roles and deterministic Workflows never import DB runtime. SQL commands from Activity consumers, if later selected, remain subject to their domain's replay and unknown-outcome policy; this design neither adds nor changes those consumers.

## 3. Internal selected mechanism

Keep existing admission controller, monotonic budgets, error vocabulary and `runOneAttempt` successful result type. No new state machine framework.

- `connection/admission.ts`: add a private-to-package completion policy parameter to `AdmissionController.acquire` with two closed values, `callback-deadline` (default) and `settled-transaction`. Capture it per invocation, including the queued waiter and its drain path into `beginAcquire`. Never put it in exported public `AcquireOptions` or caller-controlled transaction policy. The only behavioral branch it changes is the existing post-callback success deadline check: apply that check only for `callback-deadline`. All acquisition deadlines, close/abort refusal, queue limits, actual callback error precedence and release/permit custody remain identical in both modes. Do not infer the mode from operation name, workload or return value.
- `connection/managed-client.ts`: one shared private lease wrapper with outstanding counter/finally. Provide a distinct internal `withTransactionClient` method using the same argument/callback shape as `withClient` but fixed `settled-transaction` policy; existing `withClient` always uses `callback-deadline`. No duplicate pools, queues or drain counters. Internal methods are not root exports or returned by `createDatabase`.
- `database.ts:createDatabase`: preserve public two-argument `withClient` normalization and existing probe routing. Wire only `transaction` to the internal transaction lease, passing explicit workload and registered operation from `executeManagedTransaction`. Do not pass a caller-supplied completion policy. Rename the internal executor dependency from `withClient` to `withTransactionClient` to make wiring and test fixtures explicit. Update every internal executor test injection to that seam; a targeted caller search and typecheck belong to packet preparation/construction. The public `Database` shape remains unchanged.
- `transaction/attempt.ts:runOneAttempt`: track whether this attempt has entered its own COMMIT phase, initially false, set immediately after the pre-COMMIT budget check and before calling `commitClient`. If its COMMIT acknowledgement is unknown, discard as today and do not send ROLLBACK or retry. In every other failure with an open transaction, attempt rollback even when the callback/setup error has category `commit-unknown`. Only a ROLLBACK tag sets `confirmedRollback`; otherwise discard. Preserve original failure and existing error classification. In particular a pre-COMMIT callback carrying unknown category still propagates unknown (potentially from another operation), never becomes retryable merely because this attempt rolled back. An acknowledged COMMIT sets `inTransaction=false` and returns the exact callback value, including undefined. No post-COMMIT budget check or fallible domain hook.
- `transaction/execute.ts`: preserve single total budget across queue/acquisition, setup, callback, conflict backoff and attempts. Keep `Math.min` of local and admission remaining budget at existing gates. Retry only existing opt-in 40001/40P01 after confirmed rollback and within total remaining budget; maximum three attempts. No retry on success, unknown or failure without rollback confirmation. Preserve the existing jitter and classification; no blanket retry policy. The attempt result or rejection controls final transaction telemetry; a late acknowledged success emits `transaction|ok`, not `transaction|error|timeout`. No new metric vocabulary for E1. Actual duration can exceed target budget.

This mechanism does not require changing the manual NodePgSession / NodePgTransaction construction or existing pg COMMIT-tag validation. Do not switch to a native ORM transaction wrapper without proving equivalent command-tag, unknown-outcome and custody behavior. Pinned native driver/ORM qualification remains necessary; the current constructor fixture only establishes type compatibility.

## 4. Outcome matrix and deadline semantics

| Condition at owner boundary | Caller result | Physical custody |
| --- | --- | --- |
| Admission refusal / late acquisition | Existing typed refusal; no user callback | Pending physical acquisition remains charged until settlement and release; no SQL |
| Budget expires before BEGIN / callback / COMMIT | Existing timeout; no new phase after guard | If transaction opened, await rollback or discard |
| Callback throws (even undefined or unknown category) before COMMIT | Classified original rejection/cause | Rollback if opened; release only after settlement, discard if rollback unconfirmed |
| COMMIT returns COMMIT tag, including after deadline | Original callback value | No rollback or retry; release once |
| COMMIT returns ROLLBACK tag | Existing application failure | Existing rollback confirmation/cleanup behavior; no retry |
| COMMIT rejects with definitive pg ERROR SQLSTATE 40001 / 40P01 / class 23 | Existing classified failure | Confirm rollback before any permitted conflict retry; class 23 never retries |
| COMMIT transport/unclassified refusal or unexpected tag | commit-unknown | Discard, no rollback attempt, no retry; reconcile durable identity outside infrastructure |
| Client release throws after outcome settles | Preserve primary result/failure; existing safe connection diagnostic behavior | No second release of the same lease or fabricated rollback |
| Close begins during active callback or COMMIT | Preserve actual settled outcome | Reject new/queued work; wait for real acquisition/callback cleanup; end pool once |

Deadline is admission and work-initiation budget, not a hard bound on Promise settlement. A COMMIT already submitted cannot be retroactively cancelled by JavaScript. Current server-local statement/lock/idle-transaction timeout behavior remains; no new protocol cancellation or stronger per-statement remaining-budget promise. A callback can overrun in-flight SQL; it must settle before cleanup, and a subsequent pre-COMMIT guard prevents committing overdue work. No early release while SQL is live. `AbortSignal` on raw acquisition remains a pre-callback refusal, not mid-transaction cancellation. Shutdown remains a real drain; stuck work is not represented as successful close. Composition-root partial startup cleanup (DBF-M02) is reviewed separately with workload role/capacity wiring.

## 5. Discriminating proof design (all NOT RUN)

Use existing `packages/db/test/managed-transaction.test.ts` (`FakeClock`, `createFakeQueryClient`, `directRuntime`, `basePolicy`), `admission.test.ts`, `managed-pool.test.ts`, `database-telemetry.test.ts`, and `transaction-vocabulary.typecheck.ts`. Existing suites cover many negatives; extend, do not replace. Fake time is advanced by query/callback hooks, not wall-clock sleeps for new deadline discriminators. Use a generous real executor budget and advance the admission fake clock across its exact deadline so the currently defective post-callback branch is exercised. Assert exact query order, callback count, release/discard count, queue/active ownership and primary outcome. Existing fake-clock runtime already supplies admission remaining budget to executor's `Math.min` guard. For new tests use the actual internal runtime, not a stub that always returns success.

| New discriminator | Required evidence |
| --- | --- |
| Late acknowledged COMMIT (direct admission and queued admission paths) | COMMIT query handler advances clock beyond deadline then returns COMMIT; result identity preserved, callback once, no rollback/retry, one normal release, transaction ok. Queued path proves mode survives waiter drain. |
| Deadline before COMMIT | Callback advances clock beyond deadline before returning; no COMMIT query, one rollback, timeout, no retry. |
| Late ambiguous COMMIT | COMMIT advances clock then throws transport error; unknown, no rollback/retry, discard once, not timeout. Also retain existing definite refusal and unexpected-tag cases. |
| Pre-COMMIT callback rejects unknown category | Real `DatabaseTransactionError` and wrapped cause variants; ROLLBACK tag and one normal release. Rollback failure/wrong tag instead discards once. Unknown preserved, zero retry; no COMMIT. |
| Ordinary raw success after deadline, immediate and queued | Existing timeout semantics retained; one release, no early permit return. Distinct transaction mode is not accessible via root API; retain public type shape. |
| Close and saturation during pending COMMIT | Gate COMMIT on controlled promise, advance clock; queued/new requests refuse on close, end not called until query settles and release occurs. On acknowledged success return value, on unknown discard; no double release/end. |
| Release failure after known commit; observer failure | Preserve known success, no retry; maintain safe diagnostics and single cleanup attempt. Existing callback-failure precedence stays intact. |

Native proof reuses `packages/db/test/database.integration.ts` and owned disposable loopback `offscreen_db_test` fixture under the existing DB verification route. Never touch dev tenant or release data. Use actual pg/Drizzle and a uniquely identified fixture row with independent readback after operation settles. Required cases: ordinary commit once; controlled late acknowledgment (test-only wrapper awaits real COMMIT then advances injected admission clock before returning real QueryResult); overdue pre-COMMIT rollback (advance clock before callback returns); lost acknowledgment model (test-only wrapper awaits real COMMIT, then throws synthetic transport loss before exposing response, assert `commit-unknown`, no retry, independent durable row exactly once and discard). The wrapper is fixture-only and explicitly models delivery loss, not proof of a real network-partition mechanism. For each assert physical query sequence / callback count and independent row presence/absence, not merely a resolved Promise. Reuse existing pinned constructor, lock/read-only, contention, rollback and migration tests; integrate these case obligations into the existing qualification owner, not a second harness. No provider calls or live shared resources.

Construction must build and typecheck `@offscreen/db` and pass existing offline suite (`pnpm --filter @offscreen/db build`, `pnpm --filter @offscreen/db typecheck`, `pnpm --filter @offscreen/db test` from root); exact assigned native case/runner and resource custody are to be frozen in the qualification packet after inspecting VER04 and its adapter. Confirm all actual executor injections during packet planning; connector code search returned no hits, so no claim of exhaustive caller inventory. Full native proof has not run; no local checkout or driver packages were available in this design session. H01 candidate addresses both source defects, but remains open for owner acceptance, construction and qualification. No additional public abstractions or migration of legacy callers commissioned.
