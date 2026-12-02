IF-E1-10 | Final focused corrective source review

Scope: closure of H01–H06 for source integration. Review date: 30 November 2026.

Candidate: b3b15add6f71d0ea600b8edf3a75d52aa8199d7e on change/if-e1-10-settlement-claims.

Integration target: implementation/inference-foundation at bf3eaee9910aff0cdf3cc3056e0caa7e9c726b73. That remote HEAD was resolved and remains the merge base.

Prior reviews: review-01.md against b42257c48d839d58c07598b97de10c79ccb15b63 (REVISE). review-02.md against 7cf3ac11edf0dd3dcc7cfa336c81d9988f14177c (REVISE; H01, H02, and H06 closed; H03, H04, and H05 open).

Verdict

PASS

Source integration may proceed. This is not native PostgreSQL certification.

Preserved conclusions

The request-window accounting, the single request debit, representable overrun retention, and the first-charge conservation from review-01 remain supported. SR-M01 stays with IF-E1-16. SR-L01 stays with IF-E1-14.

H01–H06

┌──────────────────────────────────────────────────┬─────────────┐
│ Finding                                          │ Disposition │
├──────────────────────────────────────────────────┼─────────────┤
│ H01 Exact reservation correspondence             │ Closed      │
├──────────────────────────────────────────────────┼─────────────┤
│ H02 Provider identity and normalized observation │ Closed      │
├──────────────────────────────────────────────────┼─────────────┤
│ H03 Malformed persisted partial evidence         │ Closed      │
├──────────────────────────────────────────────────┼─────────────┤
│ H04 Recovery bound to the existing claim         │ Closed      │
├──────────────────────────────────────────────────┼─────────────┤
│ H05 Checked protective stop writes               │ Closed      │
├──────────────────────────────────────────────────┼─────────────┤
│ H06 Historical terminal replay                   │ Closed      │
└──────────────────────────────────────────────────┴─────────────┘

H01 | Closed

Unchanged since 7cf3ac11edf0dd3dcc7cfa336c81d9988f14177c. The final diff does not modify allocation correspondence or the dispatch call. The settlement and authorizeDispatch regression tests remain in the suite.

H02 | Closed

Unchanged since that commit. No inference source is in the final diff. The cross-package test still feeds normalizeCompletion output into finishAttempt without rewriting provider identity. Executor-reported result: 2/2. Not independently executed.

H03 | Closed

readStoredPartialEvidence treats SQL null and undefined as absent. A non-null value that fails parseStoredPartialFacts throws malformed_partial_evidence before merge. A missing attempt row throws attempt_row_missing. The legacy provenance partial uses the same rule: missing provenance is absent, and a present malformed partial throws.

finishAttempt on a dispatched attempt whose partialEvidence is { inputTokens: 1 } rejects with that error. The test asserts no new claim, no write-count change, and the original partial unchanged. Absent-to-known enrichment remains the null-partial path through mergeCompatiblePartialFacts.

H04 | Closed

Before applyKnownChargeFailure, finishClaimedAttemptLocked requires legacyAttemptId === null, attemptId equal to the attempt, a non-null detached issuer and generation id, issuerNamespace equal to that issuer, and externalGenerationIdFromRow equal to that generation id. Prior partial evidence is merged through the H03 read. A conflicting known field returns unresolved-liability before persistAttemptPartial. A compatible merge is persisted in the same callback and no claim is inserted.

The charge path still returns failed-known-usage with holdOperation: true and stopAfter: false. The positive fixture expects a held operation, a null result, one existing claim, and stopped funding and lane. Separate tests for a wrong generation id, a wrong issuer, and stored inputTokens: 999 expect unresolved-liability, an unchanged write count, and the attempt left uncertain.

H05 | Closed

applyKnownChargeFailure now calls stopFundingAndLaneWithCas, which requires one funding row and one primary lane row. The representable overrun test still expects failed-known-usage and a stopped account or lane. Independent injections of a zero-row funding update and a missing primary lane both expect AffectedRowConflictError, not a successful settlement result. In-memory writes made before that throw are not SQL rollback. That remains IF-E1-16.

H06 | Closed

Unchanged since 7cf3ac11edf0dd3dcc7cfa336c81d9988f14177c. The final diff does not modify attempts.ts or the settled-replay predicate. The closed-operation, deadline, and contradictory-receipt tests remain in the suite.

Evidence

Executor-reported, not independently executed: turbo build 15/15 with a cache hit; usage-custody 128/128; cross-package settlement 2/2. Inference source is unchanged from the candidate whose inference suite was 79/79. This inspection read the final source diff, the three new refusal and throw tests, and the positive overrun and recovery fixtures.

Limitations

No tests, SQL, provider calls, or spending were run. PostgreSQL locking, constraints, and rollback remain IF-E1-16. This session also produced the R04–R06 correction, so this is not a separate-author committee verdict. origin/main is 8d41a7d708fbd17d63959df798a6e09f77a77f3d. The recorded integration target was unchanged.

Final verdict: PASS for source integration of b3b15add6f71d0ea600b8edf3a75d52aa8199d7e.
