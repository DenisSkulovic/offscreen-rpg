# Design review 01 | USG-D02 Usage metering

**Verdict: Changes requested.**

| Item       | Value                                                                                                                                  |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Role       | Independent design reviewer (read-only)                                                                                                |
| Date       | 2026-12-19                                                                                                                             |
| Repository | /home/dskul/projects/offscreen-rpg (read in the worktree /home/dskul/projects/offscreen-rpg-usg-metering)                              |
| Baseline   | main a8bd45047                                                                                                                         |
| Branch     | design/usg-metering                                                                                                                    |
| Candidate  | 65e6dfe04                                                                                                                              |
| Proposal   | work/open/usage-metering/PROPOSAL.md                                                                                                   |
| Scope      | The whole USG-D02 increment: scoped limits, lifetime, calendar and elapsed windows, route allocations, consumer adaptations, migration |

Integrator check (2026-12-19): the worktree HEAD was `65e6dfe04df720cf3869db881c6babfc33af4c2c` with no uncommitted changes when this verdict was delivered, so the reviewed files are the candidate's.

## Purpose and direction

The direction is sound and follows the owner's decisions.

- Per-scope meters that exist independently of limits remove limit initialization. That avoids the staged-activation problems of the deferred E2 design, and the argument holds against the current `totals.ts`.
- Keeping the finance lock, USG-50 and the expense ledger is correct.
- Attributing calendar days by `opened_day`, as today, is a conventional approach.

The simplest alternative, adding `source` to the existing limit key, does not meet owner decisions 1, 2 and 6. I agree with the self-review that it fails.

Capabilities without a consumer in this increment:

- Multi-route allocations: Story Play will pass one allocation. The owner required them (decision 6), so they are protected and not a finding.
- `retireLimit`: it has no consumer other than trusted provisioning. It is needed for the `limit_bound` ceiling, because without it the 32-limit cap could never free a slot. Keep it.

## Findings

### USG-D02-R01-H01 | High | Elapsed-window attribution depends on `now()`, which is not ordered by the finance lock

**Evidence**

- `packages/commerce/usage/src/transaction.ts:138-146`: the transaction starts, then `pg_advisory_xact_lock` waits up to `LOCK_WAIT` (1 s).
- `src/db/tables.ts:152`: `opened_at` defaults to `now()`, the transaction start taken before the wait. The proposal itself states "`now()` is the transaction start".

**Failure**

- Operation B starts its transaction at t0 and waits for the lock.
- Operation A starts later at t1 > t0, takes the lock, finds no current window, creates W1 = [t1, t1+d) and commits.
- B then takes the lock. The proposal's rule is "window with greatest `starts_at` if `ends_at > now()`". That test passes for W1, so B is admitted and counted against W1.
- At settlement, the proposal's rule is "window containing `opened_at`". B's `opened_at` is t0 < W1.starts_at, so B's money lands in an earlier window, or in none.
- W1 therefore never counts B's settled cost. The "never beyond the limit" guarantee (USG-43, product policy) is weakened for elapsed limits.
- The reconciliation helper, which recomputes windows from `opened_at`, would disagree with the admission decision.
- The same inversion can yield windows whose `starts_at` is later than an operation they cover, or an unexpected overlap near expiry.
- It is bounded by the lock wait. But it occurs exactly under the contention the design is meant to survive, and the proposal's matrix has no case for it.

**Closure criteria**

- The design defines one attribution rule that is deterministic under lock-wait ordering. This could be an `opened_at` taken after lock acquisition and used for both window choice and attribution, or a stored window link. The design does not have to say which.
- The text no longer asserts that the transaction start equals the admission time.
- The matrix adds a case in which a transaction with an earlier start acquires the lock after a window-creating one, with admission, settlement and reconciliation agreeing.
- The same statement is made for calendar attribution by `opened_day` at a midnight boundary.

### USG-D02-R01-H02 | High | The billing supplier ("openrouter") has no decision owner and no shared derivation of the admitted route

**Evidence**

- `packages/domain/story-play/src/schemas/writer-routes.ts` has only `providerId`, and `compose.ts:215,231` uses it as the upstream host (`provider: found.providerId`, `only: [found.providerId]`).
- The string "openrouter" occurs in no source of Story Play, Usage or `WRITER_ROUTES`. In `packages/*/src` it appears only in Models' OpenRouter lookup and wire mapping and in agents' reasoning-marker text.
- `infra/development/scripted-route.json` has `providerId: "e2e-provider"` and no supplier.
- The proposal says the live route is `('llm','openrouter',slug)` and that `compose.ts` reserves with a literal `provider: 'openrouter'` and `host: providerId`. For scripted mode it states no route at all.

**Why it matters**

- Owner decision 4 makes the billing supplier a budget dimension. Its value is therefore financial configuration.
- The proposal hardcodes it in Story Play. That makes Story Play a second authority over the supplier, next to Models' transport and the deployment's route configuration.
- It also leaves the API's admission route and the Worker's reservation route derived in two places. Only `route_mismatch` would then catch drift, and it would do so at runtime. A hardcoded literal on one side and a config field on the other could mismatch on every call.
- The scripted triple is undefined. The scripted-mode isolation tests and the `dev:play` acceptance journey depend on it.
- This is an unresolved material contract and a missing owner for a financial fact.

**Closure criteria**

- The design names one owner of the supplier identity. It states where the value lives and how the API and the Worker obtain the identical `(source, provider, item)` for both modes. That includes the scripted triple and `WRITER_ROUTES` schema impact, written into the owner's requirement set.
- The design shows the live admission and reservation routes are equal by construction, not by two literals.
- The effect-uniqueness key `(provider, effect_id)` is justified for scripted providers as well.

### USG-D02-R01-M01 | Medium | An operation closed before metering has no allocations, but the design says `cap_microusd` equals the sum of allocations

- The migration step 2 leaves attempt-less closed operations without an allocation.
- The proposal says the sum of allocations equals the cap "checked at opening and by reconciliation".
- The legacy operations violate that reconciliation as stated.
- Scope the invariant (for example, to operations opened under metering) or give those operations a defined representation.
- This is a correctness issue in the specification text, not in the mechanism, and it must be fixed at baseline.

### USG-D02-R01-M02 | Medium | The runtime and Admin database-role guards omit the new money tables

- `packages/domain/admin/src/db/permissions.ts:29-30` lists only `usage_limit` and `usage_limit_change` as protected finance tables, and `:140-142` the trigger check covers the same two.
- The proposal lists the allowance column grants. It does not say the protected-table list is extended to `usage_meter`, `usage_meter_day`, `usage_limit_window` and `usage_allocation`.
- It also does not state what the runtime role may do on the new tables (the 0019 DELETE/UPDATE revocation model), or that `usage_limit` gains `UPDATE` for `retired_at` while `usage_limit_change` stays append-only.
- Add these to the integration table and to the Admin and Usage requirement statements.

### USG-D02-R01-M03 | Medium | An elapsed window can start at an admission that spends nothing

- Product policy says failures are free to the participant. Decision 3 starts the window at the first admitted operation, so a step that is admitted and fails without spend consumes the start of the user's 5-hour window.
- This matches decision 3 and is probably intended, but it is owner-visible. State it in the product text.
- The briefing should say it explicitly. I am not asking for a design change.

### USG-D02-R01-L01 | Low | The integration map omits some existing touch points

- It does not name `tools/db-migrations/src/registry/usage.ts` or its schema baseline fixture, Story Play's `attempt/context.ts` (raw SQL on `usage_operation`), or the Story Play `test/spec/usage-evidence.ts` and harness.
- The proposal says "harness updated" only generally. List them so planning does not rediscover them.

## Requirements, completeness, necessity, transition

**Requirements.** The target set is clear and classified. Nothing protected is dropped. Gaps are H02 and the M01 wording. Product-text changes are not yet baselined, which is expected at this state.

**Completeness**

- Allocation money movement is complete for open, reserve, settle, release and overrun. `reserveAttempt` moves no totals today because it only moves cap to reserved, and the design preserves that.
- Atomic refusal, replay and `limit_bound` are covered.
- Elapsed attribution is partial (H01). The supplier route is partial (H02).

**Necessity**

- Meters for every scope cost 8 rows and 8 day rows per movement. That is a stated, justified cost, and the proposal says the worst case is measured at construction.
- The one-path replacement of `usage_total` is good: it replaces and does not coexist.
- I find no mechanism without an owner or intent.

**Transition**

- The local-only, single-transaction migration with equality assertions is adequate.
- Two things must be written down: the open-operation precondition, and the legacy-operation invariant (M01).
- D1's claim that all live attempts went through OpenRouter is unverifiable from the repository. `compose.ts` shows live attempts were recorded with the upstream host id. The migration's carry of the old value to `host` is consistent with that.

## Verified against source

- `src/totals.ts`, `operations.ts`, `attempts.ts`, `settlement.ts`, `limits.ts`, `transaction.ts` and `db/tables.ts` match the proposal's description of the current state.
- Story Play `admit.ts` passes only a cap and no route today.
- Admin `allowance.ts` calls `setLimit` with `window: 'lifetime'`.
- Admin `schemas.ts` has `MAX_LIMITS = 4`.

## Limits

I did not read in full:

- the requirement sets in docs/ and `packages/commerce/usage/REQUIREMENTS.md`;
- `packages/web/admin`, `apps/worker`, `infra/development/*.mjs` or the migrations;
- most of the Usage reads and settlement-record code.

Statements about those parts rest on the proposal. Performance (USG-49) is a derived estimate, not measured, and I do not block on it. Runtime behavior was not exercised. H01 is derived from reading code and is a plausible interleaving, not a reproduction.

## Deferred advice (does not block)

- Consider recording the scripted-mode supplier choice in the Usage README at baseline.
- Revisit the 32-limit and 8-allocation bounds after the USG-49 measurement.
- Week and month day-bucket sums (up to 31 rows) are acceptable. Re-evaluate if measured admission p95 is near budget.

## Re-review by impact

After the correction pass, re-review H01 (attribution rule, matrix case), H02 (owner and derivation across Story Play, API, Worker and Models) and the M01, M02 text edits. A full re-review is not needed unless the attribution mechanism changes materially.

**Next consumer:** the designer, for one coordinated correction pass. Then the owner baseline gate, with the decision briefing.
