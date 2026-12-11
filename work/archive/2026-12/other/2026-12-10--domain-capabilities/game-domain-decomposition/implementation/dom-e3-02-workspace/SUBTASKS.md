# DOM-E3-02 | Task queue

Base SHA `0822bd20fe1022a635a397c7f6e84bd9a0838d1f`; actual branch/HEAD must be refreshed. State: draft; selected task: none. Shared path custody and cross-Change dependencies: [group register](../EPIC.md). Cards use current paths; final structural integration is 06. No child staging/commit, no unassigned tests or independent architecture research. Contract anchors: [source map](SOURCE-MAP.md), [proof](VERIFICATION.md).

| Task | Result                                                | Source prerequisites (not a blanket Change wait)          |
| ---- | ----------------------------------------------------- | --------------------------------------------------------- |
| T01  | Share the actual edit transaction                     | none                                                      |
| T02  | Make snapshot authority marker-aware                  | none; uses existing attempt column, 03 owns locked fences |
| T03  | Retire unused wrapper and keep real mounted witnesses | T02; DOM-E3-00 T01 runGrep refit source                   |

## T01 | Share the actual edit transaction | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/working/edit-files.ts (new), src/working/filesystem.ts, src/working/discard.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** filesystem.ts:mutate; discard.ts:discardChange; working/revisions.ts:allocateRevision/commitRevision; working/receipts.ts:lookupReceipt/insertReceipt; effects/effects.ts:recordEffect/requireOwnEffectKey.

**Algorithm:** Extract private applyWorkingEdit taking Db, storyId, setId, fence, invocation and operation callback(tx,{revisionSeq}) => existing WorkingResult. Shared scope lock -> fence -> allocate revision -> exact receipt (different held, same no new effect) -> own effect key -> callback -> commit revision -> effect ok incl digest when nonnull -> receipt insert. Return only after acknowledged transaction; keep provider and discard operation-specific validation, preencoding, receipt result, error-to-refusal handling and post-commit observe outside helper. Discard callback returns existing delete result and path; no generic executor class. New file moved to workspace/edit-files.ts by 06 together with provider edits.

**Test:** source gate only; G-W.

**Negative:** Same/different intent, stale CAS, collision, rollback and lost ACK preserve original effect/receipt and revision.

**Stop:** Any mismatch in actual successful/replay order or known-no-effect classification; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T02 | Make snapshot authority marker-aware | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none; uses existing attempt column, 03 owns locked fences. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/working/grep.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** grep.ts:snapshotChecks/statementCanceller; effects/read-fence.ts:createReadFence; db/tables.ts:erasurePendingAt; E3 §5 Forward-work authority.

**Algorithm:** Add erasurePendingAt projection and null condition to current read-only snapshotChecks with current member/running/executor predicates. Keep no locks in read-only snapshot, locking disclosure settlement remains decisive (03 fence). Keep existing statementCanceller.track/settle, deadline, matcher, savepoint and cancellation cleanup. Do not change grep algorithm or introduce another query budget framework. Provide exact existing helper to 05, no new cross-owner public export.

**Test:** source gate only; G-E/G-W/G-P.

**Negative:** Snapshot marker cannot grant new read; pre-marker snapshot is rechecked at locked settlement; existing cancellation cleanup remains.

**Stop:** Snapshot would acquire a write lock or need altered visibility policy; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T03 | Retire unused wrapper and keep real mounted witnesses | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T02; DOM-E3-00 T01 runGrep refit source. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/working/grep.ts, test/integration/corrections.integration.ts, test/unit/working-tools.test.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** grep.ts:590–605 overlayGrep/OverlayGrepOptions; fixtures/rows.ts:runGrep; corrections.integration.ts:128; unit/working-tools.test.ts:235,279; writer/grep.ts:grepAcrossMounts.

**Algorithm:** Replace isolated test calls with existing grepSnapshot + workingGrepMount of same area and prefix empty. Preserve request, bounds, timeout, exact served digest/effect and incomplete/refusal assertions. Real mounted path remains grepAcrossMounts. Delete wrapper/type only after all direct callers refit; no API alias.

**Test:** source gate only; G-W.

**Negative:** No loss of incomplete/output bound and exact disclosure witnesses.

**Stop:** Any real production wrapper caller remains; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.
