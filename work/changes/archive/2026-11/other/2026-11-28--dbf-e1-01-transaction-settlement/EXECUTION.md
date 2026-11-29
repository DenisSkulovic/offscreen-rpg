# DBF-E1-01 | internal transaction settlement

## Admission and executor contract

In `connection/admission.ts` define internal-module `type CompletionPolicy = 'callback-deadline' | 'settled-transaction'` (export only from this internal module if required by managed-client). Extend internal AdmissionController.acquire signature with final optional `completionPolicy?: CompletionPolicy`; default in implementation `callback-deadline`. Add required completionPolicy field to QueuedWaiter, forward through both immediate beginAcquire and tryDrainQueue. Add parameter to beginAcquire. At existing post-callback success guard only, check `completionPolicy === 'callback-deadline'` before checking totalDeadline. No mutation of AcquireOptions, public signature, timers, queue caps, physical permit release, abort or close logic. Preserve raw callback rejection including undefined, release failure precedence and telemetry. The internal settled mode may only be reached from the controlled executor; it is not a user-selectable timeout escape.

In `managed-client.ts` add internal `withTransactionClient<T>` with exactly the same options/run type as withClient. Extract shared lease body to a private function accepting the internal completion mode and invoking admission.acquire with that mode. Both public raw and internal transaction wrappers use the same outstanding counter, same admission instance, same close promise, no extra pool. `withClient` hardcodes raw, `withTransactionClient` hardcodes settled mode. In `execute.ts` rename ExecuteManagedTransactionOptions.withClient to `withTransactionClient: ManagedClientRuntime<PoolClient>['withTransactionClient']`, call that method, no other algorithm change. In `database.ts` construct transaction executor with `withTransactionClient: runtime.withTransactionClient` (bind if necessary); executor already supplies workload and registered operation name, so no raw default wrapper needed. Do not expose withTransactionClient from createDatabase or index. Probe and raw lease still use original withClient defaulting behavior.

Update exact existing direct executor consumers: `test/managed-transaction.test.ts`, `test/database-telemetry.test.ts`, `test/database.integration.ts`; replace only option at executeManagedTransaction calls and associated runtime method binding. No replacement of standalone raw lease uses. `git grep` preflight in shared map; if other production consumer exists, stop with exact anchor. Run typecheck to catch test callers. No compatibility adapter needed for private module API.

## Phase-owned rollback

In runOneAttempt initialize `let commitEntered = false` alongside inTransaction. Set true immediately after successful requireBudget('COMMIT'), immediately before await commitClient. Existing commitClient: own ambiguous transport/unknown tag calls discard and throws classified unknown; definitive server refusal or ROLLBACK tag throws non-unknown; leave unchanged. In catch, if inTransaction, skip rollback **only** when `commitEntered && classified.category === 'commit-unknown'`; in all other cases attempt existing rollback path, including setup/callback exception (direct or cause-wrapped) categorized unknown. Rollback success marks confirmedRollback; failed/wrong tag discards, telemetry retained. Throw original error, not rollback failure. No retry of commit-unknown even if own pre-COMMIT rollback confirmed. BEGIN failure still discards and no rollback. No budget check after acknowledged COMMIT; return exact callback value including undefined. Never retry after an acknowledged COMMIT. Keep existing pre-BEGIN, pre-callback, pre-COMMIT and retry budget checks; do not add hard cancellation or claim arbitrary SQL is interruptible.

| Case | Caller outcome | Custody |
| --- | --- | --- |
| Raw callback success at/after deadline | timeout | release once after settlement |
| Transaction budget expired before own COMMIT | timeout; no COMMIT | rollback/discard before release |
| Own COMMIT tag COMMIT after deadline | exact value | release once, one durable effect |
| Own COMMIT transport/unknown tag, late or not | commit-unknown; no retry | discard; no speculative rollback |
| Own definitive refusal | existing classified failure, retry only existing eligible confirmed rollback | rollback or discard |
| Setup/callback throws commit-unknown before own COMMIT | original classified unknown; no retry | rollback or discard |

Existing `Database.db` compatibility remains uninstrumented by admission. Use managed transaction for new SQL-only/read-only work; no escaped handles, hidden nested transaction or irreversible side effects in retryable callbacks. Public exports and config unchanged.
