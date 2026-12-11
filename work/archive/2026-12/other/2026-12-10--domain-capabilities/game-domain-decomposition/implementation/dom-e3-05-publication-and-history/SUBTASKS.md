# DOM-E3-05 | Task queue

Base SHA `0822bd20fe1022a635a397c7f6e84bd9a0838d1f`; actual branch/HEAD must be refreshed. State: draft; selected task: none. Shared path custody and cross-Change dependencies: [group register](../EPIC.md). Cards use current paths; final structural integration is 06. No child staging/commit, no unassigned tests or independent architecture research. Contract anchors: [source map](SOURCE-MAP.md), [proof](VERIFICATION.md).

| Task | Result                                                                 | Source prerequisites (not a blanket Change wait)                                                      |
| ---- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| T01  | Expose existing pure collision rule and prepare exact selected edition | none                                                                                                  |
| T02  | Wire trusted submission cancellation and exact fresh-seal boundary     | T01; 02 snapshotChecks/statementCanceller; 03 forward fence; 04 runtime context contract              |
| T03  | Keep atomic publication and retire forwarding wrapper                  | none for source authorship; 00 T03/T05 fixture refit before joined deletion                           |
| T04  | Retire older archive convenience operations                            | none for source authorship; 00 T05 witness refit and exact external census before join                |
| T05  | Author focused seal/preflight witnesses                                | T01/T02 contracts; may author independently; shared fixtures 00 T03 supplies trusted deadline context |

## T01 | Expose existing pure collision rule and prepare exact selected edition | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** repository-relative packages/platform/document-collections/src/index.ts; src/publication/prepare.ts, src/publication/submit-preflight.ts (new private module). Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** Collections documents/path.ts:pathSetCollision and documents/edit.ts:commitEdit; publication/prepare.ts:editionChanges/prepareEdition; working/capture.ts:captureSelected; E3 §5 exact selected edition preflight.

**Algorithm:** Expose only existing pure pathSetCollision from Collections root, no write API. Create private read-only RR preflight capturing actual exact selection, pinned collection/edition/sequence, base metadata paged and selected body lengths/count bounded by existing Collections limits before decode. Include direct or selected-file passage using same actual passagePathFor(sequence). Build exact editionChanges/prepareEdition outside locking write transaction, final path set by document identity from exact base metadata and selected closes/opens, use same pure collision rule; no scratch path policy change. Return typed valid captured identity/validation or deterministic invalid/expired/refused outcome, not authority. Preserve independent final commit validation, valid empty foundation. Use H02 monotonic deadline and shared snapshot/statement cancellation as specified in T02.

**Test:** source gate only; G-P and Collections unit.

**Negative:** Rename A then create B at old A path selecting B only refuses, valid corrected selection/rename swap succeeds; invalid path/NUL/batch/direct passage collision detected.

**Stop:** Actual preparation cannot be reused without duplicating Collections validation, or bounded metadata enumeration inadequate; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T02 | Wire trusted submission cancellation and exact fresh-seal boundary | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01; 02 snapshotChecks/statementCanceller; 03 forward fence; 04 runtime context contract. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/writer/submit-tool.ts, src/writer/seal.ts, src/publication/submit-preflight.ts (ordered after T01). Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** submit-tool.ts:submitProposalOperation; writer/seal.ts:SealContext/sealProposal/refuse; working/grep.ts:statementCanceller; E3 §5 H02 Cancellation/deadline contract.

**Algorithm:** Propagate actual AbortSignal and stable trusted deadline/identity from 04 (no caller-supplied time); preflight <=60s monotonic and earlier actual attempt/Activity cutoff. Check before/after bounded stages, transaction-local statement_timeout remaining each query group; use existing canceller only read-only phase, detach/await cancels, await bounded codec, no Promise.race fake cancellation. Preserve locked authority/set/receipt/effect key order; deterministic preflight failure cannot outrank same/different receipt. New seal needs valid preflight and recaptured exact identity/revision/path/body digests, liveness under scope. Check abort/remaining and DB clock_timestamp vs persisted deadline before fresh path, after lock waits/recapture before first write, before callback return; bounded SQL/lock timeout, no asynchronous cancel across writing COMMIT. On confirmed cancelled/no new or prior effect observe known-no-effect, no recordRefusedMutation; aborted yields cancelled/none, local prep budget un-aborted recoverable busy. Existing deterministic invalid/refusal records safely. Acknowledged applied or replay -> known-applied even late abort; unknown COMMIT remains unknown existing resolveWorkingEffect/close. No new state or auto retry.

**Test:** source gate only; essential G-P.

**Negative:** Actual cancellation during preflight, lock wait and after first write rollback; exact prior receipt replay/different held; ACK lost unknown.

**Stop:** Budget, identity or receipt conflict makes classification ambiguous; preserve unknown and return exact blocker; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T03 | Keep atomic publication and retire forwarding wrapper | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none for source authorship; 00 T03/T05 fixture refit before joined deletion. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/attempts/publish.ts, src/publication/generated.ts (delete), src/publication/commit.ts (comment only). Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** attempts/publish.ts:publishAttempt and generated dependency; publication/generated.ts:publishGenerated; publication/commit.ts:commitPublication; E3 §5 publication.

**Algorithm:** Fold the 25-line guard/delegation into attempts/publish.ts, keeping exact attempt-ID mismatch and current finance-first caller, same prepared identity/clearance/base/liveness/receipt and atomic publication. Existing focused tests can use guarded internal operation from this file, not package root; low-level commit tests use commitPublication only when guard is not subject. Remove forwarding module and stale explanatory reference. Final layout moves to publication/publish-attempt.ts. Do not change permanent-refusal disposition or reissue generation.

**Test:** source gate only; G-P.

**Negative:** Foreign attempt guard, concurrent publication and unknown commit preserve one publication/clearance.

**Stop:** Unexpected live caller or financial guard mismatch; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T04 | Retire older archive convenience operations | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none for source authorship; 00 T05 witness refit and exact external census before join. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/archive/read.ts, src/index.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** archive/read.ts:35–44,71–108,135–284; reads/publications.ts:current Journal reads; root index.ts; E3 map §3 and §4.

**Algorithm:** Remove only old readArchive/readArchiveEntry and dead ArchiveEntry/ArchivePassage/helper regions after exact census, keep actual current readArchiveDocuments/readArchiveDocument/readDocumentHistory and current player passage queries. No new foundation player endpoint, no change to current DTO/error/membership rules. Remove old root reexports; final import/path migration and export test asserts by 06.

**Test:** source gate only; G-R.

**Negative:** Archive exact version/history and reader-without-play, removed/nonmember and private content negative preserved.

**Stop:** A maintained external caller or required distinct historical missing-content behavior remains; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T05 | Author focused seal/preflight witnesses | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01/T02 contracts; may author independently; shared fixtures 00 T03 supplies trusted deadline context. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** test/integration/seal.integration.ts, test/unit/seal.test.ts, test/unit/publication.test.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** seal.integration.ts:81,138,224,260,302,482,669; seal.test.ts; publication.test.ts; E3 §5 H02 discriminators.

**Algorithm:** Extend actual DB seal fixture with exact subset collision, colon/NUL, direct passage collision, aggregate cap and valid rename swap/corrected selection; same prior receipt/different intent and stale recapture. Controlled stall read-only cancel, injected short prep budget, lock-wait and first-write abort with exact DB effect/receipt/status/rollback; commit ACK loss and after-commit cancel remain applied/unknown. Prove unrelated next pooled query succeeds. Use native Activity cancellation from 04 joint fixture; no live provider or fake validation.

**Test:** source gate only; essential G-P.

**Negative:** No fresh seal/effect/receipt on confirmed cancellation; no false known-no-effect on uncertain COMMIT; exact successful replay.

**Stop:** Actual native bounded preparation/cancellation assumption fails; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.
