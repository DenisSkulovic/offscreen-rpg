# W6-04 | Source map

Verified on `main` `9ec1a05f4` (2026-12-06). `git diff main implementation/domain-wave-v -- packages/commerce/usage packages/commerce/entitlements` is empty (Wave V target `26a3e2d2f`).

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `usage/package.json` exports | `.` and `./db` only; deps `@offscreen/db`, `drizzle-orm`, `zod` | `./composition` (T01) |
| `usage/src/index.ts` | Root exports only `inspectOperation` and read types; "trusted mutation, permits and operator commands stay package-local" | Unchanged |
| `src/db/queries.ts:28–40` | `FINANCE_LOCK_KEY = 714092631`; `lockFinance` sets `lock_timeout = '1s'`, then `pg_advisory_xact_lock` | Called only by `financeTransaction` (T01) |
| `src/operations.ts:219–239`, `src/settlement.ts:86–103`, `src/dispatch.ts:289–307` | Three copies of one rule: `finished` after the body → `commitUnknown`; DB code → `transaction_failed`; typed `Rollback`/`Abort`; other errors propagate | Replaced by `financeTransaction` (T01) |
| `operations.ts:104–110` `TrustedContext.checkCurrentAdmission(tx, admission, binding?)` | Supplied by trusted composition and evaluated under the lock | Story Play supplies it (W6-06/07). Fresh authority is unchanged |
| `operations.ts:467` `openOperation`, `:618` `reserveAttempt`, `:735` `releaseReservedAttempt(tx, …)` (only `reserved`, conditional update), `:793` `closeOperation` (releases reserved), `:903` `inspectOperation` | Each opens its own transaction and takes the lock first, except `releaseReservedAttempt`, which is already tx-scoped | Core plus wrapper (T03) |
| `operations.ts:409` `checkRules(tx, facts, needed, now)` | Projects every applicable rule; `needed` = new cap at open | Reused by `checkCombinedAffordability` (T04) |
| `dispatch.ts:543–708` `authorizeDispatch` | Inside the transaction: binding, closed, expiries, `freshAuthority` (:363), account, `laneEligible`, `currentRules`, permit window, `reserved → dispatch_committed`. **Mint after the acknowledged commit** (:677–706); `committedNoPermit` when aborted or expired | Body becomes the core; mint moves to `claimPermit` (T03) |
| `dispatch.ts:141–232` permit vault, `consumePermit` | Process-local `WeakMap`; consume deletes before inspection; checks binding digest and `wire` sha256 = `bytesDigest` | Unchanged. Models' fetch wrapper calls it through a Story Play port (W6-05/07) |
| `settlement.ts:892` `observeAttempt(db, trusted, attemptId, correlation, observation)` | Parses, then `runTransaction`, lock, correlation and authentication, `applyObservation` | Core plus wrapper, with `run` (T03) |
| `settlement.ts:282` `planNonFinal`, `:723`, `:855` | Assigns the effect id once; `release_reserved` only from `reserved`; `dispatch_committed`/`uncertain` observations | Unchanged (DUR §7.2 fence) |
| `queries.ts:392` `laneEligible`; `tables.ts:297` `usage_attempt_lane_possibly_sent_unique` | Single-flight lane | Unchanged (OD-W6-10 deferred) |
| `queries.ts:191` `readTotals`, `:441` `listIncidents` | Exact pending and settled totals; hold rows with acknowledgement | Clearance (T04) |
| `tables.ts:72–87` `usage_account(owner_user_id)` | Not unique; `admin.ts:538` `create_account` provisions it | `lockActorAndPayer` requires exactly one (T04) |
| `tables.ts:130–220` `usage_operation` | `admission_digest`, `execution_binding` jsonb `{executionInvocationId}`, `closed_to_new_at`; no Run columns | Run binding columns and CHECK (T02) |
| `admin.ts:592` `publish_policy`; `budgets.ts:229` `checkRuleContinuity`; `schemas.ts:57–77` lifetime `windowSchema`, `moneyRuleSchema` | Immutable revisions with operator and evidence; stable keys | Sponsored rule `sponsored-lifetime` is a fixture, with no code change |
| `entitlements/src/policy.ts:98` `fundingModeSchema = sponsored \| prepaid \| on-demand`; `:248` `effectiveUsagePolicySchema.fundingMode` | Pure leaf; `module-graph.mjs` `INTERFACE_LEAF_PACKAGES` | `sponsorship.ts` (T05) |
| `eslint.config.mjs:195–290`; `scripts/repo-tools/module-graph.mjs:955–980` | Per-path `no-restricted-imports` blocks; DB subpath allowlist pattern | Restricted importers (T06) |
| `packages/foundation/db/migrations/` | `main`: 0000–0003. Wave V target adds 0004; WVW-10, WVW-07 and WVW-08 add three more before Wave VI | One generated migration (T07); the number is whatever is next at generation |
| `usage/test/fixtures/{postgres,commit-proxy}.ts`; `test/integration/custody.integration.ts:1477` | Disposable loopback PostgreSQL (`USAGE_TEST_*`); a wire proxy that loses the COMMIT acknowledgement (`before-server`, `after-server`); the competing-authorizer pattern | Reused by T07 |

## Resolved planning questions

1. **Transaction-scoped forms.** [DUR §5](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#5-usage-composition) lists four operations; T2 (§7.1), `release_reserved` (§7.2) and `close-finance` (§8) also need tx-scoped `authorizeDispatch`, `releaseReserved` and `closeOperation`. They are compositions of existing operations with no new semantics (readiness confirmed).
2. **Actor anchor.** `lockActorAndPayer` takes the actor advisory key `hashtextextended('actor:'||id, 0)` before the payer row, the key the Usage authority fixture already uses (`test/fixtures/authority.ts:180–200`). Future AuthN authority writers take the same key.
3. **Clearance semantics.** `publicationClearance` reuses `inspectOperation`'s unresolved predicate exactly (`operations.ts:940–946`): an incident is resolved only when acknowledged **and** the lane has resumed past its hold revision.
4. **Caller inputs.** `Admission`, `TrustedContext`, `Quote`, `AttemptBinding`, `Observation` and `TrustedEvidenceSource` are built by Story Play (W6-06 T02 `usage-binding.ts`; W6-07 T02 `steps/binding.ts`); this Change re-exports the types and `consumePermit` only.
5. **Runtime role.** Native suites run under a disposable fixture role; production grants for the composed transactions are a HELD funded-activation gate (CHANGE, Excluded).
