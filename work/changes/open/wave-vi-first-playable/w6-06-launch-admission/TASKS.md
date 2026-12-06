# W6-06 | Task queue

- **Base:** `implementation/wave-vi-first-playable` with WVW-07, WVW-08, W6-01, W6-03 and W6-04 joined; record the SHA at dispatch.
- **State:** PLANNED — not commissioned. **Selected task:** none.
- **Contract owners:** [shared contracts §2](../../../../designs/committee/first-playable/CONVERGENCE.md#2-commands-launch-identity-and-the-finance-first-transaction) and [CHANGE](CHANGE.md).
- **Shared locks:** the migration stream (T07 generation); `packages/domain/story-play/package.json` exports and the lockfile belong to the custodian.
- **DAG:** T01 ∥ T02 → T03 → T04 → T05 → T06 → T07.
- **Parallel:** T01 (`src/db/**`) and T02 (`src/execution/**`) write disjoint files but share the package `dist/`; run them in separate worktrees or serially. Everything else is serial.
- **Lock order in every composer** ([§2.2](../../../../designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0)): finance lock (inside `financeTransaction`) → actor and payer → command-key lock → story root (existing story) → shared content scope lock → grant and policy (Usage reserve) → Story Play rows.

## T01 | Admission and attempt start columns | PLANNER-READY

- **Depth:** PATCH.
- **May write:** `packages/domain/story-play/src/db/tables.ts`, `test/unit/tables.test.ts`.
- **Read:** WVW-07 `tables.ts` admission and attempt declarations; [CHANGE "Migration"](CHANGE.md#scope).
- **Algorithm:** add `composition_digest text` with CHECK hex64 and CHECK `purpose <> 'prepared-opening' OR composition_digest IS NULL` (nullable for generated purposes because Wave V fixture admissions carry none; W6-07 `bind` refuses a NULL digest). Add to the attempt: `usage_operation_id uuid UNIQUE NULL`, `start_state text NOT NULL DEFAULT 'pending'` CHECK in (`pending`, `started`), `start_requested_at timestamptz NOT NULL DEFAULT now()`, and an index `(start_state, start_requested_at) WHERE start_state = 'pending'` for the reconciler.
- **Test:** names of the columns, CHECKs and index.
- **Stop:** a WVW-07 column already carries one of these meanings.

## T02 | Quote token, writer policy and composition digest | PLANNER-READY

- **Depth:** PATCH (cryptographic comparison).
- **May write:** `src/execution/{quote-token,writer-policy,composition-digest}.ts`, `test/unit/{quote-token,composition-digest}.test.ts`.
- **Read:** [§2.3 last paragraph](../../../../designs/committee/first-playable/CONVERGENCE.md#23-other-commands); [DUR §6 manifest integrity](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#6-start-reconciliation-and-run-binding).
- **Algorithm:**
  - `signQuote(ring, payload)` / `verifyQuote(ring, token)`: payload `{v:1, actorId, commandKey, purpose, selectionDigest, phaseCaps, priceDigest, route, expiresAt}` as canonical JSON; token `base64url(payload).kid.base64url(HMAC-SHA-256)`; `ring = {current: {kid, key}, previous: [{kid, key, retiredAt}]}` injected; `timingSafeEqual`; an unknown kid, a bad MAC or a malformed token returns `{ok:false}` with no reason detail.
  - `WRITER_POLICY[purpose]`: `writerPolicyVersion`, `routeId`, `routeVersion`, `toolBindingVersion`, `maxSteps`, `maxPhysicalDispatches` as code constants; `capMicrousd` per purpose from the validated value the composition root passes (see SOURCE-MAP gap G2).
  - `compositionDigest({profileRevisionId, skillVersionIds, toolBindingVersion, writerPolicyVersion, routeId, routeVersion, caps})`: SHA-256 of canonical JSON, sorted skill ids.
- **Test:** round trip; a previous-key token verifies until removed; a flipped byte, a foreign actor and an unknown kid fail; digest stability under skill-id reordering.
- **Stop:** none.

## T03 | Quote composers | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T02.
- **May write:** `src/admission/quote.ts`, `test/unit/quote.test.ts`.
- **Read:** [FSX §4 "Selection"](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#4-http-contract); SCP "Verification"; W6-04 route price read.
- **Algorithm:**
  - `quoteLaunch(db, deps, actor, selection)`: parse the discriminated selection; resolve omitted pins to the server default once (profile head, W6-03 template or release); a stale or unknown pin refuses `selection_stale`; compute `selectionDigest` over the effective selection with premise and free text as content digests; `phaseCaps = {initialization, opening}`; `launchId = randomUUID()`; `expiresAt = clock_timestamp() + STORY_QUOTE_TTL` read from the primary in one statement; sign. Return `{launchId, quoteToken, phaseCaps, total, expiresAt, effectiveSelection}`. No write.
  - `quoteCommand(db, deps, actor, storyId, {purpose, commandKey, tuple})`: `requireCurrentParticipant(play)` in a read transaction; caps for that purpose; same signing with `commandKey` = operation id. No write.
- **Test:** two quotes for one selection mint different `launchId`s; an omitted pin is pinned in `effectiveSelection`.
- **Negative:** a TTL above 10 minutes is refused at configuration parse.
- **Stop:** a pin resolver from W6-03 is absent at dispatch.

## T04 | Launch transaction T0 | PLANNER-READY

- **Depth:** high: lock order, replay, commit ambiguity.
- **Requires:** T01, T03.
- **May write:** `src/admission/launch.ts`, `test/unit/launch.test.ts`.
- **Read:** [§2.2 pseudocode and bullets](../../../../designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0); WVW-07 `admitInTransaction`; W6-04 `financeTransaction` signature.
- **Algorithm (custom selection):** pre-generate `attemptId`; call `financeTransaction(db, async (tx, fin) => …)` and run §2.2 steps 2–7 in order. Replay at step 3 checks `requireCurrentParticipant(read)` first (refusal → `not_available`). Step 4 verifies actor, `commandKey = launchId`, purpose `launch`, the recomputed `selectionDigest` and `phaseCaps`, then `SELECT clock_timestamp() < $expiresAt` (else `quote_expired`). `openingPolicy = hold` requires `deps.holdPermitted(tx, actor)`. Step 5 calls `createStoryInTransaction`, whose own savepoint throws `StoryCreationRefused`; the composer lets it propagate so the whole transaction rolls back, and maps a returned `replayed` per §2.2 step 5. Step 6: `checkCombinedAffordability(initialization + opening caps)` (refusal → `insufficient_allowance`), then `openOperation` with `taskNamespace 'story-play'`, `taskId = attemptId`. Step 7: `admitInTransaction` with `composition_digest`, the attempt `usage_operation_id`, and the receipt.
- **Prepared selection:** no Usage step and no finance lock: a plain READ COMMITTED transaction with steps 2b, 3, 4, 5, 5b, then the prepared-opening admission and `publishPreparedOpening` with W6-03 verified release bytes read before the transaction.
- **Result:** `{status:'admitted'|'replayed', launchId, storyId}`, a typed refusal, or `{status:'commitUnknown'}` exactly when `financeTransaction` reports it. Never translate `commitUnknown` into a refusal.
- **Test:** the result mapping with a fake `financeTransaction`.
- **Stop:** `financeTransaction` does not distinguish failure after the body.

## T05 | Decision, opening start, retry and the opening body | PLANNER-READY

- **Depth:** high.
- **Requires:** T04.
- **May write:** `src/admission/{decision,opening-start,retry,opening}.ts`, `test/unit/commands.test.ts`.
- **Read:** [§1.3](../../../../designs/committee/first-playable/CONVERGENCE.md#13-advancing-from-foundation-to-opening), [§2.3 table](../../../../designs/committee/first-playable/CONVERGENCE.md#23-other-commands); [DUR §8 Retry](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#8-outcomes-clearance-publication-and-retry).
- **Algorithm:** each command runs T04's skeleton with its operation id as the key, `requireCurrentParticipant(play)` after the receipt lookup, then the §2.3 checks under the story root lock (WVW-07 order), then affordability and `openOperation` for the new attempt, then the admission or attempt and receipt.
  - **Retry:** the predecessor is `failed_known` and, under the finance lock, `inspectOperation` of its operation shows it closed to new effects, no hold, incident, pending or uncertain attempt, and zero pending expense; the new attempt is on the same admission with a new `taskId`; `held` refuses `retry_not_eligible`.
  - **`admitOpeningInTransaction(tx, fin, {initializationAdmissionId})`** (production auto-advance, called by W6-07): uses the opening cap and consent stored in the launch receipt intent; on refusal it sets `opening_block` (`funding_unavailable` or `consent_expired`) in the same transaction and commits; it never clears an existing block. `opening-start` succeeds only when the policy is `hold` or the block is set.
- **Test:** refusal codes per command.
- **Negative:** different keys racing for one opening slot: the loser reads state and creates no Usage operation.
- **Stop:** the consent predicate (gap G1) is undecided at dispatch: build the rest, return the card.

## T06 | Status reads and conclusive absence | PLANNER-READY

- **Depth:** high: the absence proof.
- **Requires:** T04.
- **May write:** `src/admission/status.ts`, `test/unit/status.test.ts`.
- **Read:** [§2.2 "Status recovery" and "Conclusive absence"](../../../../designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0); [FSX §5.1](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#51-lost-acknowledgement-protocol).
- **Algorithm:** `readLaunchStatus(db, actor, launchId, quoteToken?)`:
  1. receipt by `(actor, launchId)`; present → `requireCurrentParticipant(read)` (refusal → `launch_unknown`), then the admission, attempt and eligible actions;
  2. absent and no or invalid token (bad MAC, rotated-out kid, other actor or key) → `launch_unknown`;
  3. a valid token with `clock_timestamp() <= expiresAt` → `launch_unknown`, `certainAfter = expiresAt`, no lock;
  4. otherwise a new READ COMMITTED transaction: `SET LOCAL lock_timeout = '2s'`; the same command-key advisory lock (timeout → `launch_unknown`); a separate statement requires `clock_timestamp() > expiresAt`; a separate statement re-reads the receipt; absent → `launch_not_admitted`.
  - `readOperationStatus(db, actor, storyId, operationId)` for the other commands, same receipt-first rule, no absence proof.
- **Test:** each branch with fakes.
- **Stop:** none.

## T07 | Migration and native suite | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T01–T06; exclusive migration stream.
- **May write:** one generated migration under `packages/foundation/db/migrations/` with its journal; `packages/domain/story-play/test/integration/admission.integration.ts`.
- **Read:** the WVW-01 T06 generation recipe named in the Wave V group README; [PROOF](PROOF.md).
- **Algorithm:** `drizzle-kit generate`; add the REVOKE/GRANT lines in the 0003 pattern; implement the PROOF G02 cases.
- **Stop:** generation touches another package's tables.
