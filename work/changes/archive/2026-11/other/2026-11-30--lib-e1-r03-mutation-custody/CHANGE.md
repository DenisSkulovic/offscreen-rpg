# LIB-E1-R03 | Mutation replay, permit and retained custody (corrective, findings H03, H04, H06, H08)

**Status:** DONE (source-accepted; SQL runtime and native NOT RUN). Commissioned by owner (FPC-D02 corrective batch 1, 2026-11-30). **Baseline:** `ca5d29382edf5cb41f92c06b9e44559eae3e3357` (R01, R02 joined). Branch `change/lib-e1-r03-mutation-custody`; target `implementation/library-and-workbench`. Package `packages/domain/library`. Line numbers below are from the original commission and have drifted after R01/R02: locate by symbol. No Design reopening. Historical receipts preserved; affected acceptance claims superseded by audit.

## T01 | Replay and discard
Read: service.ts mutate path; workbench.ts mutation reservation/dispatch/discard/settle (~536–605, 944–955, 1151–1166, 1222–1244); persistence/schema.ts ~443–445 (unique index); navigation.ts `discloseMutationReceipt`.
- Only reservation disposition `pending` may enter dispatch. Applied, discarded and superseded outcomes return the correct authorized receipt projection, with fresh snapshot disclosure where required by CONTRACT §3/§5.1. NEVER dispatch an already-settled mutation.
- Discard stores its exact existing target identity in the canonical original request and target binding; `reservedArtifactVersionId` = null; no newly reserved document/version identity. Preserve the existing unique index.
- Discard removes only the exact active pointer and advances the fence once in the same SQL transaction.
- Regression (public create → exact replay → discard → exact discard replay → original create replay yields `superseded`, no additional origin calls, no active revival). Recording-store proof must enforce the relevant uniqueness constraint or explicitly defer it to native proof; do not claim real SQL success from the recording store.

## T02 | Exact issuance and recovery state machine
Read: src/internal/effects.ts (~146–193, 261–365 issuePermit/recovery); workbench.ts permit issuance, dispatch, settlement, recovery (~1643–1787, 1833–1929, 1974–2056, 2708–2759, 2940–3170).
- Ordinary issuance permits ONLY the initial attempt for an unissued original reservation. An issued/returned/retired attempt cannot be redispatched by ordinary replay.
- Explicit recovery is the only route to attempt two, under: exact original durable request, authorized invocation binding, current eligible operation, current stage/fence/target, matching pending pointer, current captured grants, original namespace, and matching returned or positively stopped-holder custody. Revalidate original canonical request bytes and digest. Verify consultation records and selected source bytes before any recovery effect when applicable, using the existing evidence verification boundary (reference-shelf correction is held R04 scope).
- Do not mint a permit before namespace validation; do not permit an origin invocation based on an unconfirmed SQL acknowledgement.
- The attempt ceiling limits issuance, not settlement. Remove the branch that rejects a valid successful second attempt unless already verified.
- Settlement must match exact current permit, attempt number, executor, original invocation and returned reference. A stale earlier callback cannot settle, quarantine or replace the current attempt.
- D01 busy is a returned retryable bounded attempt, not permanent quarantine. Preserve uncertainty when outcome/acknowledgement unknown. Explicit authorized recovery, never automatic retry.
- Apply the same ordinary-versus-recovery rule at existing opening/reference/passage callers of the shared permit helper.
- Regression: lost permit ACK → zero origin calls; ordinary duplicate while issued → zero new calls; returned uncertain or busy → ordinary duplicate refuses; explicit valid second attempt succeeds and settles; third attempt refuses; live holder takeover and stale callback refuse; changed original request refuses before origin.

## T03 | Retained mutation accounting and terminal custody
Read workbench.ts (~781–807, 964–1021, 1052–1069, 1168–1289, 1889–1929, 3173–3290), SCHEMA §§5.1, 6.
- Count every distinct accepted retained mutation receipt against the 32-reservation cap, including discarded, refused, quarantined and failed reservations. Exact replay consumes no new slot. All mutation kinds incl. discard participate.
- Enforce cumulative 1 MiB original Markdown body budget from exact persisted canonical requests plus the proposed new body. No refunds on discard, refusal, failure or no-op.
- Under the stage lock inspect both the pending pointer and its matching receipt. A different new invocation must refuse while unresolved custody remains, including a quarantined receipt; do not rely on status=pending alone.
- Terminal abandonment: verify exact lockCustody binding, scope, original digest, current terminal authority and original pending pointer. Preserve all retained receipt/attempt history. Mark stage abandoned and clear only the matching pointer in the same transaction. No new origin, no active restoration.
- Never update quarantine then throw inside the transaction expecting the update to commit. Persist authorized disposition in a successful transaction before reporting the refusal.
- Regression: 32 accepted retained keys including discard/refused; 33rd refuses before insert/origin. Exact replay at cap is free. Quarantined pointer blocks another key. Foreign/live unauthorized abandonment refuses.
- Complete all-table logical-row accounting is held R06; do not claim its closure.

**Out of scope:** R04, R05, R06, LIB-E1-12, native PostgreSQL/K8s/SeaweedFS, paid inference, D01 changes, production activation. Stop on a real contradiction.
