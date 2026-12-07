# W6-06 | Task queue

- **Base:** `implementation/wave-vi-first-playable` with WVW-07, WVW-08, W6-01, W6-03 and W6-04 joined; dispatched at `fc1c53e3a`.
- **State:** T01, T02 and T02a done ([receipt](PROOF.md#receipt-t02a-shared-account-allowance-2026-12-07)); T02a accepted at source scope. T02b, T03, T04, T05 and T06 done at unit scope; their SQL is unproven until T07, and no successful admission has yet run end to end. T07 done: migration 0011, G01 and G02 pass. **Selected task:** none; the Change awaits its join.
- **Contract owners:** [shared contracts §2](../../../../../designs/committee/first-playable/CONVERGENCE.md#2-commands-launch-identity-and-the-finance-first-transaction) and [CHANGE](CHANGE.md).
- **Shared locks:** the migration stream (T07 generation); `packages/domain/story-play/package.json` exports and the lockfile belong to the custodian.
- **DAG:** T01 ∥ T02 ∥ T02a → T02b → T03 → T04 → (T05 ∥ T06, once T04 exports the shared current-eligibility predicates) → T07. Status reads reuse those predicates and do not reproduce the mutation algorithm.
- **Parallel:** T01/T02 are disjoint source. T05 commands and T06 status reads both consume T04 receipt/capture helpers; extract the shared current-eligibility predicates once, then author their disjoint files concurrently. Serialize mutable build output, export edits and the T07 migration, not independent source. Preserve existing Change branch/worktree custody.
- **Lock order in every composer** ([§2.2](../../../../../designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0)): finance lock (inside `financeTransaction`) → actor and payer → command-key lock → story root (existing story) → shared content scope lock → grant and policy (Usage operation) → Story Play rows.

## T01 | Admission and attempt start columns | DONE

- **Depth:** PATCH.
- **May write:** `packages/domain/story-play/src/db/tables.ts`, `test/unit/tables.test.ts`.
- **Read:** WVW-07 `tables.ts` admission and attempt declarations; [CHANGE "Migration"](CHANGE.md#scope).
- **Algorithm:** add `composition_digest text` with CHECK hex64 and CHECK `purpose <> 'prepared-opening' OR composition_digest IS NULL` (nullable for generated purposes because provider-free fixture admissions carry none; W6-07 `bind` refuses a NULL digest). Add to the attempt: `usage_operation_id uuid UNIQUE NULL`, `start_state text NOT NULL DEFAULT 'pending'` CHECK in (`pending`, `started`), `start_requested_at timestamptz NOT NULL DEFAULT now()`, and an index `(start_state, start_requested_at) WHERE start_state = 'pending'` for the reconciler.
- **Test:** names of the columns, CHECKs and index.
- **Stop:** a WVW-07 column already carries one of these meanings.

## T02 | Quote token and composition digest | DONE

- **Depth:** PATCH (cryptographic comparison).
- **May write:** `src/execution/{quote-token,composition-digest}.ts`, `test/unit/{quote-token,composition-digest}.test.ts`.
- **Read:** [§2.3 last paragraph](../../../../../designs/committee/first-playable/CONVERGENCE.md#23-other-commands); [DUR §6 manifest integrity](../../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#6-start-reconciliation-and-run-binding).
- **Algorithm:**
  - `signQuote(ring, payload)` / `verifyQuote(ring, token, {actorId, commandKey, purpose})`: payload `{v:1, actorId, commandKey, purpose, selectionDigest, phaseCaps, priceDigest, route:{routeId, routeVersion}, expiresAt}` as canonical JSON; `purpose` is the command kind; `phaseCaps` are decimal strings, positive except for a prepared launch (all `0`, with `priceDigest` and `route` null): `initialization` and `opening` for a launch, `continuation` for a decision, `opening` for an opening start, the admission's one phase for a retry. Token `base64url(payload).kid.base64url(HMAC-SHA-256)`, the MAC covering a fixed context label, payload and kid; `ring = {current: {kid, key}, previous: [{kid, key, retiredAt}]}` injected, keys of at least 32 bytes; `timingSafeEqual`; only the canonical encoding of a strict payload verifies; every refusal is `{ok:false}` with no detail. Expiry is the caller's check against the primary clock.
  - `compositionDigest({profileRevisionId, skillVersionIds, toolBindingVersion, writerPolicyVersion, routeId, routeVersion, caps:{capMicrousd, maxSteps, maxPhysicalDispatches}})`: SHA-256 of canonical JSON, skill ids sorted.

## T02a | Usage shared account allowance | DONE

- **May write:** `packages/commerce/usage/src/{budgets,operations,dispatch,admin}.ts`, `composition/{admission,index}.ts`, their tests.
- **Contract:** [CHANGE "Money"](CHANGE.md#money-platform-and-account-only); [spending and entitlements](../../../../../../docs/technical/platform/spending-and-entitlements.md#selected-authority-and-dispatch-boundary).
- **Algorithm:** `requiredScopes` is platform and account; one `readSnapshot` serves discovery, affordability, open, reserve and authorize, and refuses `story_policy_cutover` while a stored story policy holds rules; `checkCombinedAffordability(tx, fin, {accountId, storyId, scopeRevisions}, proposals)` takes one or two `RuleProposal` and counts for each rule the caps its selector matches; new story policy publication refuses `story_policy_retired`.

## T02b | Writer policy and Usage binding | DONE

- **Depth:** PATCH (financial authority inputs).
- **Requires:** T02, T02a.
- **May write:** `src/execution/{writer-policy,usage-binding}.ts`, `test/unit/usage-binding.test.ts`.
- **Read:** Usage `schemas.ts` (`scopeKindSchema`, `Quote`, `AttemptBinding`, `Admission`), `operations.ts` (`TrustedContext`, `CurrentAdmissionResult`, `openIn`); the authority fixture `test/fixtures/authority.ts` (lock-then-read shape to mirror).
- **Algorithm:**
  - `writerAdmissionPolicy(route)[purpose]`, distinct from the existing turn-limit `WRITER_POLICY`. Code constants: `writerPolicyVersion`, `toolBindingVersion` (`1.0.0`, the writer binding version) and `maxSteps` (`WRITER_POLICY.limits.maxSteps`). Everything that selects a provider or bounds money comes from one strict, validated route configuration the composition root passes, with no default: `{routeId, routeVersion, providerId, modelId, issuer, billingNamespace, endpoint, priceVersion, unitPrices: {inputMicrousdPerMillionTokens, outputMicrousdPerMillionTokens}, maxPhysicalDispatches, capMicrousd: {initialization, opening, continuation}}`, amounts as decimal strings (the values are an owner selection, SOURCE-MAP G2; no source pins a route). `package.json` carries `@offscreen/usage` and `@offscreen/entitlements`.
  - `priceDigest = sha256(canonicalJson({routeId, routeVersion, providerId, modelId, priceVersion, unitPrices}))`, computed once from that configuration. The same value goes into the quote token, the Usage `Admission`, the W6-07 step quote and the trusted context check; Usage stores and compares it, it holds no price.
  - **`usage-binding.ts`**, the only place Story Play builds Usage admission inputs:
    - `buildAdmission({purpose, attemptId, accountId, laneId, actorId, storyId, scopeRevisions, expiresAt, policy})` → `Admission`. Field sources: `version 1`; `taskNamespace 'story-play'`; `taskId = attemptId`; `accountId` from `lockActorAndPayer`; `laneId` = the `usage_lane` row whose `(issuer, billing_namespace)` equals the route configuration's `issuer` and `billingNamespace` (the same source W6-07 `buildStepQuote` uses; unique key `usage_lane_issuer_namespace_unique`, `packages/commerce/usage/src/db/tables.ts:41–56`), read under the finance lock; missing → refuse `lane_missing`; Usage re-checks `laneEligible`; `actorId` and `beneficiaryUserId` = the actor; `purpose`; `storyId`; `capability 'play'`; `routeId`, `routeVersion`, `providerId`, `modelId` from `WRITER_POLICY`; `priceDigest` above; `scopeRevisions` = those returned by `discoverMonetaryPolicy` (platform and account) under the finance lock; `executionInvocationId = randomUUID()` minted once per attempt and kept by the Usage operation the attempt names; `capMicrousd` = the phase cap; `maxPhysicalDispatches` from `WRITER_POLICY`; `expiresAt` = the attempt deadline (24 h).
    - `storyPlayTrustedContext(deps, fin)` → `TrustedContext`, built per finance transaction: `checkCurrentAdmission` receives no lock handle, and revisions and account rules come from `discoverMonetaryPolicy`, never from a second query of the policy tables. The admission keeps the discovered `scopeRevisions` in the order returned, because the admission digest covers it. `checkCurrentAdmission(tx, admission, binding?)` runs inside the caller's finance transaction. The finance-first composer has already acquired the actor and payer anchor (`lockActorAndPayer`) and the resource authority anchor (the story participant read lock) before any later attempt lock. Under those locks the context reads current facts by named SQL and never echoes the admission's desired values back as current ones: `requireCurrentParticipant(tx, {storyId, userId: actorId, capability: 'play'})`; the payer row (`accountId`, `enabled`); the sponsored predicate `admitSponsoredFunding` over the current Entitlements policy and the discovered account rules; the route and `priceDigest` against `WRITER_POLICY`; the revisions `discoverMonetaryPolicy` returns. The injected provider supplies the current funding policy as `{fundingMode, validUntil}`; `evidenceDigest` is the canonical digest of the facts read. It answers `{ok: true, current: {…facts}}` or `{ok: false, reason}` with the first mismatch, never a boolean. It takes no lock of its own beyond those reads. Current authority comes from an injected provider: tests supply a synthetic fixture, and without a real provider production refuses.
- **For callers:** call `findUsageLane` under the finance lock and take the actor and payer anchor before any attempt lock, in T0 and in every later composer including T1, T2 and publication; Usage reports any context refusal from `openOperation` as `authority_refused`.
- **Test:** `priceDigest` changes when any price field changes; `buildAdmission` output parses with Usage `admissionSchema`; the trusted context refuses a revoked participant, a disabled payer, a changed price, a non-sponsored policy and a stale scope revision, each with its reason.
- **Stop:** the route configuration lacks `issuer` or `billingNamespace`.

## T03 | Quote composers | DONE

- **Depth:** PATCH.
- **Requires:** T02b.
- **May write:** `src/admission/quote.ts`, `test/unit/quote.test.ts`.
- **Read:** [FSX §4 "Selection"](../../../../../designs/open/first-story-experience/E2-CANDIDATE.md#4-http-contract); SCP "Verification"; T02b `priceDigest`.
- **Algorithm:**
  - `quoteLaunch(db, deps, actor, selection)`: parse the discriminated selection; resolve omitted pins to the server default once (profile head, the W6-03 template reader, or `resolveExperience`/`verifyPreparedRelease` for a release); a stale or unknown pin refuses `selection_stale`; the optional `inspect` flag is part of the parsed selection; compute `selectionDigest` over the effective selection with premise and free text as content digests; `phaseCaps = {initialization, opening}`; `launchId = randomUUID()`; `expiresAt = clock_timestamp() + STORY_QUOTE_TTL` read from the primary in one statement; sign. Return `{launchId, quoteToken, phaseCaps, total, expiresAt, effectiveSelection}`. No write.
  - `quoteCommand(db, deps, actor, storyId, {purpose, commandKey, tuple})`: `requireCurrentParticipant(play)` in a read transaction; caps for that purpose; same signing with `commandKey` = operation id. No write.
- **Test:** two quotes for one selection mint different `launchId`s; an omitted pin is pinned in `effectiveSelection`.
- **Negative:** a TTL above 10 minutes is refused at configuration parse.
- **Prepared selection:** zero caps, null `priceDigest` and `route`.
- **For T04, T05 and HTTP:** the launch submits `effectiveSelection` back, parsed with `effectiveSelectionSchema`, and `selectionDigest` is recomputed; `openingPolicy` is not part of the selection; HTTP `purpose` `opening`/`continuation` maps to `opening-start`/`decision`; commands recompute `commandSelectionDigest` from the same tuple fields. Prepared `supportedCustomization` is `{profilePin?, references?, creativeSettings?: {overrides, invention, inventionPreset}}`, what Stories accepts for a prepared origin. Reference editions and semantic settings rules are refused by `createStoryInTransaction` at T0.
- **Stop:** none.

## T04 | Launch transaction T0 | RELEASED

- **Depth:** high: lock order, replay, commit ambiguity.
- **Requires:** T01, T03.
- **May write:** `src/admission/launch.ts`, `src/admission/admit.ts` (stage extraction), `test/unit/launch.test.ts`.
- **Read:** [§2.2 pseudocode and bullets](../../../../../designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0); WVW-07 `admitInTransaction`; Stories `CreationOrigin`; W6-04 `financeTransaction` signature.
- **Composition:** reuse admission stages extracted from `admit.ts` (command replay, the single Story creation, admission persistence). The provider-free Wave V entry keeps its behaviour; no second production path and no hook framework.
- **Identity and replay:** build the command intent from the strict submitted effective selection, the quote-token digest, `openingPolicy`, consent and the inspection request, never from the current catalogue or profile head. Compare the receipt before quote expiry, release eligibility, profile selection and publication; replay checks `requireCurrentParticipant(read)` first (refusal → `not_available`).
- **Algorithm (custom or template selection):** pre-generate `attemptId`; call `financeTransaction(db, async (tx, fin) => …)` and run §2.2 steps 2–7 in order. Step 4 verifies actor, `commandKey = launchId`, purpose `launch`, the recomputed `selectionDigest` and `phaseCaps`, then `SELECT clock_timestamp() < $expiresAt` (else `quote_expired`). `openingPolicy = hold` requires `deps.holdPermitted(tx, actor)`. Step 5 calls `createStoryInTransaction` exactly once, with the server-built `CreationOrigin` when applicable; its own savepoint throws `StoryCreationRefused`, which propagates so the whole transaction rolls back; a returned `replayed` maps per §2.2 step 5. A requested `inspect` calls `deps.designate(tx, actor, storyId)` after step 5 (refusal → `inspection_not_permitted`, everything rolls back). Step 6: `discoverMonetaryPolicy`, then `checkCombinedAffordability` with the initialization and opening proposals, each with its own purpose and cap (`rule_headroom` → `insufficient_allowance`; every other reason is a funding configuration refusal and keeps its own code), then `openOperation(tx, fin, storyPlayTrustedContext(deps, fin), buildAdmission(…))` with `taskId = attemptId`; no physical reservation. Step 7: admission with `composition_digest`, the attempt with that same id and its `usage_operation_id`, and the receipt. After commit, call `deps.hints?.storyChanged(storyId)`.
- **Prepared selection:** branches before any Usage call (a zero cap is invalid there). One READ COMMITTED transaction, no finance lock, no Usage operation, no attempt: steps 2b, 3, 4, 5 (origin = exact verified pin, release ceiling, recommended invention, locks sorted; `direction` = `verifyPreparedRelease(release, pin).start`), 5b, then the prepared-opening admission, `publishPreparedOpening` and the receipt, all before commit. A thrown refusal rolls everything back; a failure after the callback completes is `commitUnknown`.
- **Result:** `{status:'admitted'|'replayed', launchId, storyId}`, a typed refusal, or `{status:'commitUnknown'}` exactly when a failure follows the completed transaction callback (reported by `financeTransaction` on the generated path). Never translate `commitUnknown` into a refusal.
- **Test:** the result mapping with a fake `financeTransaction`.
- **Stop:** `financeTransaction` does not distinguish failure after the body.

- **Done:** `src/admission/launch.ts` (`launchStory`) with shared helpers there and eligibility predicates in `admit.ts`, which T05 and T06 consume. The submitted command carries no separate `consent` field: the receipt stores `{phaseCaps, priceDigest, route}` read from the quote token. `quote_invalid` covers a bad token or changed selection or terms; only clock expiry is `quote_expired`. A database failure before commit is `transaction_failed` (funded) or throws (prepared); HTTP treats both as unavailable. The attempt deadline is `started_at` + 24 h and is not stored.
- **For T05:** before catching `AdmissionRefused` and committing an opening block, verify that every `openOperation` refusal happens before any Usage write.

## T05 | Decision, opening start, retry and the opening body | RELEASED

- **Depth:** high.
- **Requires:** T04.
- **May write:** `src/admission/{decision,opening-start,retry,opening}.ts`, `test/unit/commands.test.ts`.
- **Read:** [§1.3](../../../../../designs/committee/first-playable/CONVERGENCE.md#13-advancing-from-foundation-to-opening), [§2.3 table](../../../../../designs/committee/first-playable/CONVERGENCE.md#23-other-commands); [DUR §8 Retry](../../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#8-outcomes-clearance-publication-and-retry).
- **Algorithm:** each command runs T04's skeleton with its operation id as the key, `requireCurrentParticipant(play)` after the receipt lookup, then the §2.3 checks under the story root lock (WVW-07 order), then affordability and `openOperation` for the new attempt, then the admission or attempt and receipt.
  - **Retry:** the predecessor is `failed_known` and, under the finance lock, `inspectOperation` of its operation shows it closed to new effects, no hold, incident, pending or uncertain attempt, and zero pending expense; the new attempt is on the same admission with a new `taskId`; `held` refuses `retry_not_eligible`.
  - **`admitOpeningInTransaction(tx, fin, {initializationAdmissionId})`** (production auto-advance, called by W6-07): uses the opening cap and consent stored in the launch receipt intent. The Begin consent is **valid** iff all hold: the signed `priceDigest` and route equal the current `WRITER_POLICY` values; the opening cap is ≤ the consented opening cap; the actor is still a current participant (`requireCurrentParticipant(play)`); the initialization attempt's 24 h `deadline` has not passed (`clock_timestamp()`). Otherwise `consent_expired`. A funding refusal is `funding_unavailable`. On refusal it sets `opening_block` in the same transaction and commits; it never clears an existing block. `opening-start` succeeds only when the policy is `hold` or the block is set.
- **Test:** refusal codes per command; one `consent_expired` case per validity condition.
- **Negative:** different keys racing for one opening slot: the loser reads state and creates no Usage operation.
- **Stop:** none.

## T06 | Status reads and conclusive absence | RELEASED

- **Depth:** high: the absence proof.
- **Requires:** T04.
- **May write:** `src/admission/status.ts`, `test/unit/status.test.ts`.
- **Read:** [§2.2 "Status recovery" and "Conclusive absence"](../../../../../designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0); [FSX §5.1](../../../../../designs/open/first-story-experience/E2-CANDIDATE.md#51-lost-acknowledgement-protocol).
- **Algorithm:** `readLaunchStatus(db, actor, launchId, quoteToken?)`:
  1. receipt by `(actor, launchId)`; present → `requireCurrentParticipant(read)` (refusal → `launch_unknown`), then the admission, attempt and eligible actions;
  2. absent and no or invalid token (bad MAC, rotated-out kid, other actor or key) → `launch_unknown`;
  3. a valid token with `clock_timestamp() <= expiresAt` → `launch_unknown`, `certainAfter = expiresAt`, no lock;
  4. otherwise a new READ COMMITTED transaction: `SET LOCAL lock_timeout = '2s'`; the same command-key advisory lock (timeout → `launch_unknown`); a separate statement requires `clock_timestamp() > expiresAt`; a separate statement re-reads the receipt; absent → `launch_not_admitted`.
  - `readOperationStatus(db, actor, storyId, operationId)` for the other commands, same receipt-first rule, no absence proof.
- **Test:** each branch with fakes.
- **Stop:** none.

- **T05/T06 done:** commands in `src/admission/{decision,opening-start,retry,opening}.ts`, status reads in `status.ts`. The retry offer and the retry admission share `retryCleared`; an offered retry can still be refused for funding, authority or a stale quote. `admitOpeningInTransaction(tx, fin, deps, {initializationAdmissionId})` returns `admitted`, `exists`, `blocked`, `not_due` or `refused`, and W6-07 commits every one of them. Its consent deadline is 24 h from the launch receipt's first attempt. Command refusals are the head-check reasons (`stale_head`, `wrong_head`, `slot_taken`, `opening_not_held`, `option_not_offered`); HTTP maps them to the FSX 409 codes.
- **Planner decision (W6-07 binding):** a retry reuses the admission and its `composition_digest`. After a cap, route or configuration change the retry is admitted and `bindAttempt` would then refuse `manifest_mismatch`. Either refuse at retry admission or define how `bind` treats a policy change.

- **Findings for the planner (Medium, recorded):** any `dispatch_committed` or `uncertain` attempt in a lane refuses every new operation there for every account (`unresolved_effect`, the single-flight selection), and `admitOpeningInTransaction` records any refusal as `opening_block = funding_unavailable`; the player recovers through Review opening cost. A real funding provider's `validUntil` must cover the 24 h attempt deadline or every generated admission is refused `authority_expired`.

## T07 | Migration and native suite | AFTER T01–T06

- **Depth:** PATCH.
- **Requires:** T01–T06; exclusive migration stream.
- **May write:** one generated migration under `packages/foundation/db/migrations/` with its journal; `packages/domain/story-play/test/integration/admission.integration.ts`.
- **Read:** the WVW-01 T06 generation recipe named in the Wave V group README; [PROOF](PROOF.md).
- **Algorithm:** `drizzle-kit generate`; add the REVOKE/GRANT lines in the 0003 pattern; implement the PROOF G02 cases, run as the disposable composition fixture role from W6-04 T07 (migration `0001` unchanged).
- **Stop:** generation touches another package's tables.
