# SPG-D01 | Independent design review | Committee pass 03

**Verdict: DEFENDED**

| Binding | Value |
| --- | --- |
| Repository | `DenisSkulovic/offscreen-rpg` |
| Integration branch | `main` |
| Verified candidate integration baseline | `d332844823a96e523e76d755a2adc92ea528e52a` |
| Observed current integration HEAD | `6aa96e4500a91fdf86d1a233c7266d7106c7bc8f` |
| Design branch | `design/story-play-generation-step` |
| Reviewed candidate | `8b7208fd99d44caf1ff12c040bba083968975122` |
| Previously reviewed candidate | `5d67d77bc388bfa2f5ef3be275f7fd193b3d844a` |
| Dossier | `work/designs/open/story-play-generation-step/README.md` |
| Dossier blob | `afbf017df02a1be2c46d21fa3bab2d957509684d` |
| Previous dossier blob | `4dc6167a230b61753bb547d9b4f024fa11117c9a` |
| Previous committee record | `committee/pass-02.md`, blob `253672040d963f48ee96515dbaaf64ff84c7fe9d` |
| Pass 01 blob (unchanged) | `55e28cfc591b1d329020c96583540387a8d82657` |
| Date | 2026-12-09 |
| Role and scope | Independent committee reviewer; focused H06 confirmation and consequential H01/H05 interactions only |

## 1. Identity, scope and evidence limits

The design branch HEAD matches the exact reviewed candidate. The candidate is a descendant of the previous candidate (12 commits ahead, zero behind); the previous dossier blob agrees with the fingerprint in pass 02. Pass 01 has the same blob at both candidates. The comparison from the named integration baseline to the candidate contains only the dossier, committee records and session entry. Main had advanced to `6aa96e4500a91fdf86d1a233c7266d7106c7bc8f` when refreshed. The baseline-to-observed-main comparison is the Document Collections requirements consolidation (documents and work records, no affected execution or financial source). It does not change the H06 analysis. The verdict binds to the supplied candidate and its integrated baseline, not to an imaginary later design revision.

Refreshed the current `AGENTS.md`, `CHATGPT.md`, review policy, committee procedure, applicable engineering guidance and session continuity rule. Applied the impact-based subsequent-review policy. Pass 02's concrete High lock-scope finding is the reason for this third pass. Reused the affirmative architecture assessment and unaffected findings; did not rerun qualified experiments or perform a new whole-design review. Source anchors refer to `d332844823a96e523e76d755a2adc92ea528e52a` unless identified as candidate dossier lines. Read the affected requirements, recovery, content, Usage, settlement and Workflow source and relevant fixture anchors. Repository access is read-only under the current client adapter; no local working-tree inspection was possible.

This is design and source inspection. Tests, builds, runtime interleaving experiments, load measurement, provider qualification and journey validation: NOT RUN. The proposed interface and implementation do not yet exist. No implementation, repository mutation, merge, spend, deployment or commission was performed. No claim is made about unpublished worktrees or deployment. The prior whole-tree retirement census limitation remains a construction obligation.

## 2. SPG-H06 | Closed at design-contract level

**Applicable requirements.** Story Play `REQUIREMENTS.md:76,101-115,146,159,167` preserves cancellation, durable recovery, no resurrection, exact custody and settlement despite erased or invalid output. Usage `REQUIREMENTS.md:47-53,99-106,127,138-145` owns conservative incident/recovery and bounded finance acquisition. [`docs/system/platform/spending-and-entitlements.md:23,50`](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/spending-and-entitlements.md) requires the existing SQL-only finance composition, fresh same-executor facts and no root-to-finance upgrade. DUR-D01 E2 §7.1 steps 4–5 require atomic charge, promotion and recovery reference, with megabyte bodies outside the global lock. The text-versioning contract defines digest verification and shared codec admission. None is narrowed by H06.

### 2.1 Retrieval and decision boundary

The original counterexample remains credible on the incumbent: `writing/steps/recover.ts:42-111` uses one content-scope transaction; `content/read.ts:26-62,71-113` selects recursive payload chains and awaits `decodeChain`. Codec admission can wait or refuse (`text-versioning/CONTRACT.md:41-52`). Usage `db/queries.ts:32-44` takes one platform finance advisory lock with a one-second lock timeout; `composition/finance.ts:115-149` keeps it until transaction completion. Acquisition timeout does not bound work done by the holder.

The corrected dossier at L259-301 explicitly prevents the regression. Transaction 1 takes only the shared story content scope, captures exact durable identity and newest try, retrieves and digest-verifies the body, and ends before finance is acquired. The body is a private candidate, not a result or a grant. Transaction 2 uses the existing Usage finance transaction, tries the shared content scope without waiting, then reads/locks the applicable Story Play metadata and obtains the exact Usage clearance. It has no payload selection, chain retrieval, codec admission, decoding, encoding, digest calculation or network work. The native `pg_try_advisory_xact_lock_shared` on the same two-int scope key in `content/locks.ts:4-19` is sufficient; a false return must not fall through. No new lock class or upgrade is required.

The candidate is not a cache of financial or erasure authority. The second transaction rechecks the story, attempt, executor, actual native Run, step, newest physical try, operation and Usage attempt identity, immutable binding, accepted status, result digest, authoritative live content and absence of erasure pending. It checks clearance in the same active transaction. Applicable parent/attempt locks must stabilize newest-try selection (see `reserve.ts:52-85,131-156`); use the existing attempt ownership lock, not a lock only on the previously captured step row. SQL reads remain fresh after acquisition. A missing, different or malformed fact is non-acceptance. The digest ties the already verified body to that exact row. Content class is upgrade-only and erased digests cannot be revived (`content/write.ts:150-227`, `content/erase.ts`); physical re-encoding preserves the logical digest. No second decode or new persistent version is needed.

### 2.2 Interleavings and delivery point

`content/erase.ts` acquires the exclusive story content scope before attempt and content rows, marks funded/affected attempts, re-encodes surviving dependents, and tombstones the target within the same transaction. The new transaction 2 cannot wait for this exclusive content work while owning global finance. If exclusive acquisition wins first, the nonwaiting shared acquisition refuses; if erasure commits first, the metadata liveness/attempt checks refuse. If transaction 2 wins first, the successful acknowledged read is the delivery linearization point; later erasure is ordered after that decision and the existing erasure cancellation/history-deletion contract still applies. This is not a promise of instantaneous physical deletion or recall of already authorized transport bytes.

All relevant finance writers serialize on the same Usage lock. An incident committed before the decisive read must be visible to `stepResultClearance`; an incident occurring later does not retroactively invalidate the earlier linearized decision, nor grant further publication or generation. No historical `Applied.held`, aggregate operation disposition, bounded observation-page scan or missing-map default may stand in for the exact current predicate established in pass 02. `composition/run.ts:108-118` validates the actual stored Run; `db/queries.ts:148-163,740-783` locates exact attempt identity and unresolved hold/conflict facts. A hold is unresolved until acknowledgement and resume past the hold revision; state must be settled, with exact hold facts explicitly clear. Scope is the same physical attempt, not a settled sibling. `publicationClearance` remains separate and unchanged. No current allowance or policy revision is read as delivery authority.

Only an acknowledged committed positive validation authorizes the body. `financeTransaction` has distinct committed, denied, conflict and commitUnknown outcomes; callback success before COMMIT is not authority. Discard the candidate on unknown, denied, changed or unavailable facts, or lock refusal. Return an existing non-accepting recovery outcome; in particular a failed validation of an accepted candidate must never become `absent` or `unsent` as retry authority. The existing proven-unsent/released branch remains distinct and unchanged. An unexpected exception cannot authorize a resend. This remains a bounded readback, not a retry loop or a new persistent delivery mechanism.

### 2.3 H01 and H05 interactions

The authoritative digest and liveness requirements apply equally to a newly committed B and an already-terminal row, including matching digest after lost acknowledgement. The current `settle.ts:169-218,263-313` observes financial evidence before returning an existing terminal row, and its incumbent early return bypasses promotion/erasure checks. The candidate's H01 conditions explicitly require current liveness and accepted status as well as digest equality; the old early return cannot establish delivery by itself. A known held, unresolved or refused B must not enter generic success recovery merely because an older terminal row exists. A durably recorded conflict must block independent readback. A known refusal that wrote nothing is distinct from a later independent replay of a still-valid result. Unknown B acknowledgement is resolved from durable facts rather than reconstructed transient verdicts. No change to financial state or physical-send authority is necessary.

`activities/create-activities.ts:433` already obtains `runtime().run` and derives the executor from it; pass the actual Run internally, not a caller-asserted value. The existing Workflow call at `workflows/attempt.workflow.ts:89` recovers the result after a generation Activity failure. The present terminal branch can parse and return the recovered JSON; the required H05 correction must veto accepted continuation on cancellation, including cancellation during recovery. Check cancellation before Activity delivery and at the Workflow continuation boundary; preserve compatible durable result custody and authenticated settlement even if cancelled. A readback refusal/unknown is not a proven-unsent release. The current Activity names, arguments, result union and retry policy are preserved; history replay compatibility remains required if the branch changes. Timely native completion is not made late by legitimate later custody or settlement. H01 and H05 are coherent with H06.

### 2.4 Direct B: SQL-only promotion is a real obligation

`writing/steps/capture.ts:prepareBodies,insertBodies` prepares full frames for parentless step bodies; `settle.ts:39-54` stores the result as optional before B. This does not prove that the *stored* row is full: `content/write.ts:218-223` preserves existing physical payload on a digest collision/reuse. The existing digest may already be an optional delta on an optional base, and `referenceContent` (L263-280) upgrades its class and calls `reencodeIfOptionalBase` (L235-256), which may read, decode and encode inside B. The content integration fixture at L231-269 proves that class-upgrade edge exists; it must not be waved away as impossible just because generation uses parentless input.

The candidate at L302-306, L354 and L450 expressly moves required physical normalization before settlement, and keeps B SQL-only. This is feasible without a new architecture or persistent authority: the existing prepared full frame is available from the validated text; in content-only custody an existing live digest can be normalized to a full frame while remaining optional. A full frame has no optional base; normal inserts are upgrade-only and the erasure path cannot resurrect the target. Preserve row locks, same digest, class/chain invariants and descendant bounds. No early authoritative promotion or financial meaning may be attached to normalization; B alone atomically promotes, records the terminal digest and settles. Recheck liveness and the promotion precondition inside B; do not allow any fallback to codec work in that transaction, including on an already-existing row. If normalization fails or erasure wins, the H05 evidence-settlement/nonaccepting path remains available, not an output delivery or a new send. This is an implementation realization of the explicit design obligation, not a new selected mechanism or a change to the content API. It is not proof that the existing `referenceContent` is already SQL-only.

At planning and built-result review, trace all actual B call paths, including the early already-terminal path and same-input replay. Exercise the existing optional-delta-on-optional-base fixture shape as a generation result (not merely newly inserted full frames); verify preserved digest/class before B, atomic promotion and charge, and no decode/encode or payload selection under finance. Reuse the current content/real-Usage fixtures and the dossier's explicit SQL-only transaction trace; the dossier already requires the direct B obligation and H01 witnesses. This is focused realization of that proof, not another design finding or new independent experiment programme.

## 3. Adequacy of specified proof

The dossier L408-419 names deterministic barriers rather than sleeps. The witnesses address the material ordering counterexamples, are feasible in existing provider-free fixtures, and are sufficient as design proof obligations. They are NOT executed results.

| Witness | Required discrimination |
| --- | --- |
| Pause decode in transaction 1 | Unrelated real financial transaction commits before releasing the decode barrier; not merely that both eventually finish. Use genuinely separate database transactions/connections. |
| Successful validation | Exactly the same committed digest and original body, not the local substitute. |
| Incident wins between transactions | Exact current hold blocks delivery, even with an older accepted row; retain pass-02 acknowledgement/resume and missing-facts cases. |
| Erasure or mark wins between transactions | Candidate discarded even when captured bytes remain in memory. |
| Identity/digest change | Wrong newest try, Run, operation/attempt or binding cannot clear; missing facts fail closed. |
| Exclusive scope held at validation | Refuse promptly without waiting for erasure/codec or returning candidate; assert the shared try-lock denial and transaction termination. |
| Denied or unknown validation | Positive callback value is insufficient without acknowledged commit; no accepted output, release, resend or retry authority. |
| Cancellation | No recovered accepted continuation across Activity and Workflow boundary; no suppression of incurred expense. |
| Direct B SQL-only trace and retained H01 proof | Existing optional-delta promotion edge, same/different prior digest, liveness, conflict/refusal and B replay; preserve atomic promotion and settlement, no codec under finance. |

The native `step-custody.integration.ts` cases at L286,379,431,472,560,744,842,867,925 already provide relevant real Usage, replay, erasure and contradictory-evidence fixture foundations. `content.integration.ts:231-269` is the actual class-upgrade fixture; `:360` covers codec-busy behavior. Durable recovery `test/integration/durable/recovery.integration.ts:286,304-331,334,488-545,714-747` remains indispensable for lost responses, release, cancellation, erasure and charged failure. Pass 02's H01/H05 proof is retained. The final plan must check actual script definitions and use the smallest meaningful witnesses; no new load campaign or repeat of qualified experiments is demanded. No claim that these existing tests cover the proposed successor unchanged.

## 4. Consequential baseline drift

- USG-SIMP-02: `writing/attempts/bind.ts:116` and `writing/steps/reserve.ts` now consume Usage-owned `readOperationIdentity`. `db/queries.ts:186-220` documents immutable operation metadata, not clearance or dispatch authority. The new exact read must remain a restricted Usage composition function using the active finance handle and authoritative exact attempt/incident facts. No retired direct Story Play query of Usage tables, no substitute identity metadata as clearance. The finance runner, content recovery and B source inspected above retain the relevant contracts.
- AGT-A01-01: Models agent-turn fixture `test/integration/agent-turn/fixtures.ts:815` and durable fixture `test/integration/durable/activities.ts:482` still call `stepOperation`; the prior dossier line citations shifted. They remain actual consumers to migrate and prove, not production finance proof. The actual recovery Activity composition is at `create-activities.ts:433` and Workflow recovery at `attempt.workflow.ts:89`. Use the refreshed source anchors in the construction census. This drift does not alter H06's lock or authoritative delivery analysis or reopen native invocation architecture.
- The observed later Document Collections requirements-only drift has no affected source or contract change for this focused decision. Recheck the actual landed baseline when planning construction. Prior pass-02 Usage and ADM constraints remain, as do the current proof owners and TEMPORAL-OPS-01 overlap.

## 5. Findings and review dimensions

| Finding | Disposition |
| --- | --- |
| SPG-H01 | Closed at design level, including affected recovery scope |
| SPG-H02 | Closed; unaffected pass-02 evidence retained |
| SPG-H03 | Closed; unaffected pass-02 evidence retained |
| SPG-H04 | Closed; unaffected pass-02 evidence retained |
| SPG-H05 | Closed; H06 interaction confirmed |
| SPG-H06 | Closed at design level |
| SPG-L01 | Closed; unchanged pass-02 disposition |

No new substantive findings. Zero open Critical and zero open High. Requirements: the focused correction preserves SQL-only composition, exact clearance, no resurrection and cancellation. Completeness: specified boundaries, ordering, outcome semantics and deterministic witnesses close H06. Necessity: affirmative pass-01 architecture assessment retained; separating a content-only read and one narrow metadata decision is necessary under the existing authorities, with no additional persisted state or generic lane. Transition: preserved durable/public contracts, atomic retirement and proof transfer remain binding, with implementation and qualification still outstanding. Direct B normalization and its SQL-only trace are essential realization/proof obligations, not a claim of a built fix. Minor shifted source anchors noted above do not require another design pass.

## 6. Verdict and authority

**DEFENDED**, bound only to `8b7208fd99d44caf1ff12c040bba083968975122` against `d332844823a96e523e76d755a2adc92ea528e52a`, with current-main drift reviewed as stated. The concrete H06 High finding from pass 02 is resolved. No further design confirmation is required for these findings absent material changed evidence or target. Pass-01 affirmative architecture assessment stands.

Owner ratification remains pending. Usage owner consent to the narrow `stepResultClearance` interface remains pending. TEMPORAL-OPS-01 construction ownership and integration sequence remain pending; retain the actual sanitized settlement/lookup emissions and their proof from the active candidate as recorded in passes 01 and 02. No automatic promotion, plan approval, construction, merge, provider spend, live qualification or commission follows. The subsequent planning and built-result reviews remain required.

Analysis complete; candidate-bound verdict delivered. Repository persistence and committed-content verification not performed: current `CHATGPT.md` is read-only. The authorized custodian must verify candidate and dossier fingerprints and persist this exact Markdown as `work/designs/open/story-play-generation-step/committee/pass-03.md`, keeping passes 01 and 02 unchanged. Do not silently attach this verdict to later substantive dossier edits.

## Immutable evidence navigation

- [Corrected dossier](https://github.com/DenisSkulovic/offscreen-rpg/blob/8b7208fd99d44caf1ff12c040bba083968975122/work/designs/open/story-play-generation-step/README.md)
- [Pass 02](https://github.com/DenisSkulovic/offscreen-rpg/blob/8b7208fd99d44caf1ff12c040bba083968975122/work/designs/open/story-play-generation-step/committee/pass-02.md)
- [Previous candidate comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/5d67d77bc388bfa2f5ef3be275f7fd193b3d844a...8b7208fd99d44caf1ff12c040bba083968975122)
- [Candidate baseline comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/d332844823a96e523e76d755a2adc92ea528e52a...8b7208fd99d44caf1ff12c040bba083968975122)
- [Observed main drift](https://github.com/DenisSkulovic/offscreen-rpg/compare/d332844823a96e523e76d755a2adc92ea528e52a...6aa96e4500a91fdf86d1a233c7266d7106c7bc8f)
- [Recovery](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/packages/domain/story-play/src/writing/steps/recover.ts)
- [Scope locks](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/packages/domain/story-play/src/content/locks.ts)
- [Content read](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/packages/domain/story-play/src/content/read.ts)
- [Content write and promotion](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/packages/domain/story-play/src/content/write.ts)
- [Erasure](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/packages/domain/story-play/src/content/erase.ts)
- [Settlement](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/packages/domain/story-play/src/writing/steps/settle.ts)
- [Finance composition](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/packages/commerce/usage/src/composition/finance.ts)
- [Usage exact queries](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/packages/commerce/usage/src/db/queries.ts)
- [Recovery Activity composition](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/packages/domain/story-play/src/activities/create-activities.ts#L433)
- [Workflow recovery](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/packages/domain/story-play/src/workflows/attempt.workflow.ts#L89)
- [Content fixture](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/packages/domain/story-play/test/integration/content.integration.ts#L231)
- [Step custody fixture](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/packages/domain/story-play/test/integration/step-custody.integration.ts)
- [DUR §7.1–7.2](https://github.com/DenisSkulovic/offscreen-rpg/blob/d332844823a96e523e76d755a2adc92ea528e52a/work/designs/open/durable-agent-execution/E2-CANDIDATE.md#71-generation-step)
