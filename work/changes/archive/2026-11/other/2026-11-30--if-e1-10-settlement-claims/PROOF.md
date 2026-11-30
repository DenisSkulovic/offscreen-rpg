# IF-E1-10 | assigned proof

Source accepted at `b3b15add6f71d0ea600b8edf3a75d52aa8199d7e`. Independent PASS is review-04.md. review-01.md and review-02.md remain REVISE receipts and are unchanged. Native PostgreSQL qualification is NOT RUN. SR-M01 is transferred to IF-E1-16. SR-L01 is transferred to IF-E1-14.

Final localized corrections R04–R06 on `change/if-e1-10-settlement-claims`.

Commands, run from this worktree:

```text
pnpm exec turbo run build --filter=@offscreen/story-engine... --filter=@offscreen/usage-custody... --filter=@offscreen/inference...
pnpm --filter @offscreen/inference test
pnpm --filter @offscreen/usage-custody test
node --test packages/commerce/usage-custody/dist/test/cross/openrouter-settlement.test.js
```

Results after R04–R06: turbo 15/15 successful (cache hit). Usage-custody 128 pass / 0 fail. Cross-package OpenRouter settlement 2 pass / 0 fail. The inference suite was not re-run; no inference source changed in this correction. The earlier inference result on the parent commit was 79 pass / 0 fail. The custody package script does not import the inference package. The cross-package test loads `normalize.js`, `settlement.js`, and the compiled custody fixture, and does not rewrite provider identity or partial fields.

## R04–R06

- R04: A dispatched attempt with malformed non-null `partialEvidence` makes `finishAttempt` throw `malformed_partial_evidence`. Claim count, financial writes, and the original partial stay unchanged. Absent partial evidence can still become known.
- R05: `finishClaimedAttemptLocked` settles one compatible known-invalid lookup when the stored claim issuer, generation id, and attempt owner match, and merges only absent partial fields. Wrong generation id, wrong issuer, and incompatible stored metering return `unresolved-liability` with zero writes.
- R06: Representable overrun still returns `failed-known-usage` and stops funding and the lane through `stopFundingAndLaneWithCas`. A zero-row funding stop and a zero-row lane stop on that path each throw. PostgreSQL rollback remains IF-E1-16 and NOT RUN.

## H01–H06 discriminators

- H01: `finishAttempt` and `authorizeDispatch` refuse a jointly corrupted allocation hold and window pending quantity before writes. Envelope and operation-pending corruption also refuse. No permit is minted.
- H02: `normalizeCompletion` output with returned provider `OpenAI`, model `openai/gpt-4o-mini`, and issuer `openrouter:production` delivers through `createSettlementPort().finishAttempt`. Registered route provider stays `openai`. `openai` and `OPENAI` are not accepted as the returned provider.
- H03: Incomplete metering with a valid id establishes one claim and retains exposure. A present input count is kept. Contradictory totals are not stored, and a later compatible observation can still settle. A missing id stores partial evidence and inserts no claim. A wrong issuer refuses before claim insertion. A malformed persisted partial fails closed.
- H04: Runtime lookup and runtime uncertain-to-delivered return `unresolved-liability`. `finishClaimedAttemptLocked` without a claim refuses. With operator authority, lookup evidence, and an existing claim, a compatible known-invalid charge settles without a second claim, without a delivered result, and without reopening the operation.
- H05: A write failure after the first mutation throws. Cumulative counter overflow commits uncertain, keeps the claim, and preserves exposure. A protective lane update that matches zero rows throws and is not reported as successful uncertainty. A representable overrun still records the full charge as `failed-known-usage`.
- H06: That overrun duplicate returns the stored failure. `resolveInvocation` and `reserveAttempt` on the settled attempt add no reservation, permit, or financial writes, including after close and after deadline. A conflicting stored receipt refuses and leaves the stored result in place. Closed-operation replay of a genuine delivery returns the stored result.

First-charge fixture, before → after `finishAttempt`:

- operation actual money 0 → 2400
- operation pending money 19815 → 0
- operation unallocated money 19815 → 37230
- operation request actual stays 1
- account and run reserved 39630 → 37230
- account and run settled 0 → 2400
- request window actual 0 → 1, pending 1 → 0
- money windows actual 0 → 2400, pending 19815 → 0

Plan entry `reservedQuantity` is the window envelope. The allocation reserved quantity and the window pending quantity must each equal the attempt reservation for that metric. After dispatch, operation pending requests is 0 while the request window still holds the attempt reservation.

## Non-blocking review findings

- SR-M01 Medium. `settlement.test.ts` can still construct a settled replay record without the complete financial rows. Owner: IF-E1-16 replay proof.
- SR-L01 Low. The pre-settlement accessibility check still reads the initial fixture rather than a settled read. Owner: IF-E1-14 guarded-consumer verification.

Limitations: the settlement transaction double applies awaited in-memory updates and counts them. It does not prove PostgreSQL locking, SQL predicates, constraints, or rollback. Actual SQL uniqueness, rollback, and lost-ack proof remain IF-E1-16 and NOT RUN. No Temporal startup, provider request, credential use, deployment, or funded activation. `recovery.ts` and the operator CLI are not in this Change.
