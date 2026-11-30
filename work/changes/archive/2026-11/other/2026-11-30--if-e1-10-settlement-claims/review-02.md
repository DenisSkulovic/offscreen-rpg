IF-E1-10 | Focused corrective pre-merge re-review

Scope: closure of review-01 findings H01–H06 on the corrective diff. Review date: 30 November 2026.

Candidate: 7cf3ac11edf0dd3dcc7cfa336c81d9988f14177c on change/if-e1-10-settlement-claims.

Previous candidate: b42257c48d839d58c07598b97de10c79ccb15b63.

Integration target: implementation/inference-foundation at bf3eaee9910aff0cdf3cc3056e0caa7e9c726b73. That remote HEAD was resolved
and is the merge base of the candidate.

Prior verdict: work/changes/open/inference-foundation/2026-11-30--if-e1-10-settlement-claims/review-01.md, unchanged, REVISE.

Verdict

REVISE

Source integration blocked

Do not join 7cf3ac11edf0dd3dcc7cfa336c81d9988f14177c.

Previously supported behavior

The request-window accounting, the single request debit, representable overrun retention, and the first-charge finishAttempt
conservation described in review-01 remain supported. This re-review did not reopen that accounting design. SR-M01 remains owned by
IF-E1-16. SR-L01 remains owned by IF-E1-14.

H01–H06

┌───────────────────────────────────────────────────────┬─────────────┐
│ Finding                                               │ Disposition │
├───────────────────────────────────────────────────────┼─────────────┤
│ H01 Exact reservation correspondence                  │ Closed      │
├───────────────────────────────────────────────────────┼─────────────┤
│ H02 Provider identity and normalized observation      │ Closed      │
├───────────────────────────────────────────────────────┼─────────────┤
│ H03 Bounded evidence before ownership                 │ Open        │
├───────────────────────────────────────────────────────┼─────────────┤
│ H04 Runtime versus protected reconciliation           │ Open        │
├───────────────────────────────────────────────────────┼─────────────┤
│ H05 Precomputation, overflow, rollback, affected rows │ Open        │
├───────────────────────────────────────────────────────┼─────────────┤
│ H06 Historical terminal replay                        │ Closed      │
└───────────────────────────────────────────────────────┴─────────────┘

H01 | Closed

validateAllocationCorrespondence requires, for every plan entry, window envelopeQuantity equal to the plan reservedQuantity,
allocation reservedQuantity equal to the attempt reservation for that metric, and window pendingQuantity equal to that same
reservation. Upper-bound containment is no longer enough. Dispatch mode requires all five operation-pending metrics to equal the
attempt reservation. Settlement mode requires operation pending requests to be zero while the other four pending metrics, and the
request window, still match the attempt reservation.

authorizeDispatchLocked calls this validator before applyCommittedDispatch. finishAttemptLocked calls it before claim or financial
mutation. The new authorizeDispatch fixture test invokes createDispatchPort().authorizeDispatch and expects invalid-state with no
permit and no writes when the allocation and window holds are jointly wrong. Executor-reported custody tests include that case. This
re-review did not execute it.

H02 | Closed

The adapter still accepts only the returned provider OpenAI and the model openai/gpt-4o-mini. routeAnomaly accepts OpenAI only when
the registered provider is openai, and otherwise requires exact equality. There is no case-fold. Adapter PartialFacts now has
explicit nullable issuer and externalGenerationId, populated from the trusted issuer and the resolved generation id. Custody does
not import inference.

test/cross/openrouter-settlement.test.ts passes normalizeCompletion output into createSettlementPort().finishAttempt without
rewriting provider, issuer, or partial fields. One case expects delivery. One case expects an id with incomplete metering to retain
exposure. The custody package script does not import that test. Executor-reported results are build 15/15, inference 79/79, custody
123/123, and cross-package 2/2, including a build cache hit. Those results were not independently executed.

H03 | Open

Anchor: generation-claims.ts readAttemptPartial at the parseStoredPartialFacts return, consumed by
establishGenerationClaimInTransaction and mergeCompatiblePartialFacts.

parseStoredPartialFacts returns null both when stored evidence is absent and when the stored object is malformed.
mergeCompatiblePartialFacts treats a null existing value as an empty partial. A later compatible observation can therefore overwrite
a corrupt partial as if no evidence had been stored.

The new test calls the parser directly. It does not send a malformed persisted partial through finishAttempt.

Detach-before-claim, contradictory token discarding, retention of a valid partial input count, missing-id evidence without a claim,
wrong-issuer refusal, and lookup normalization to known-invalid only are present. They do not close this read path.

Repair: On a present malformed partial, refuse or throw before merge. Do not substitute an empty partial.

H04 | Open

Anchor: settlement.ts finishClaimedAttemptLocked, after the claim row is loaded and before applyKnownChargeFailure.

Runtime finishAttempt refuses lookup and an uncertain attempt with unresolved-liability before mutation. The recovery entrypoint is
module-local, requires operator, requires lookup evidence, requires some claim row for the attempt, and settles only a chargeable
known-invalid observation through applyKnownChargeFailure with stopAfter: false and holdOperation: true. It does not insert a claim,
return a delivered result, or set the operation back to open.

It never compares existingClaim.issuerNamespace and existingClaim.externalGenerationId to the observation being settled. A lookup
for a different generation can settle under the attempt's existing claim. That is not existing-claim-only settlement of the claimed
generation.

Repair: Refuse unresolved-liability unless the detached observation's issuer and generation id are exactly the stored claim. Add
that discriminator to the recovery fixture.

H05 | Open

Anchor: settlement.ts applyKnownChargeFailure, the stopAfter funding and lane updates.

Fresh charge projection happens before claim insertion. Cumulative overflow is classified by precomputeKnownSettlement and then
commits an uncertain hold with the claim retained. A post-mutation partial-merge failure throws. stopFundingAndLaneWithCas and
markUncertain use expectOneAffected and revision predicates. The zero-row uncertain-stop test covers that helper.

The overrun and route-anomaly stop does not. After the financial update has already succeeded, stopAfter updates funding and the
lane with no returned-row check. Zero affected rows still return ok with failed-known-usage. The port can report a stopped charge
when the stop did not occur.

Repair: Use the same one-row stop helper for stopAfter. A zero-row stop must throw, not return success.

H06 | Closed

Settled replay is decided before the fresh-attempt state and closed-operation checks. Delivered replay compares the canonical stored
result with the incoming validated result. Charged-failure replay requires the stored failure code to match the receipt and can
return the stored failure for a known-valid observation. loadOpenOperationForNative loads by native identity and does not require
open. resolveInvocationLocked and reserveAttemptLocked validate a terminal attempt before lane, open, revision, and deadline gates,
and that path does not reserve or mint a permit. A later native attempt number is not a new reservation when the activity attempt is
already terminal. Fresh attempts still require nativeAttempt === 1, an open operation, and the existing lane and deadline gates.

Regression

No separate regression was found in the supported first-charge equations. The three open findings are incomplete closures, not a new
accounting formula.

Evidence

Executor-reported, not independently executed: turbo build 15/15 with a cache hit; inference 79/79; usage-custody 123/123;
cross-package settlement 2/2. Source inspection covered the correspondence validator, both call sites, the normalizer, the
cross-package test, detach and claim persistence, both settlement entrypoints, precompute and stop helpers, and the historical
attempt paths.

Limitations

This was a read-only source inspection of the named SHA. Tests, SQL, provider calls, and spending were not run. PostgreSQL rollback
remains IF-E1-16. This session also coordinated the correction, so this document is not a separate-author committee verdict.
origin/main is 443beb71fb4599d5dc27e1e5d94a76150f0f714b; the recorded integration target was unchanged.

Final verdict: REVISE.
