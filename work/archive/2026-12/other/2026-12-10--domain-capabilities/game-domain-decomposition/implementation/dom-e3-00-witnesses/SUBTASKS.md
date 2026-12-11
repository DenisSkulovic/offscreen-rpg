# DOM-E3-00 | Task queue

Base SHA `0822bd20fe1022a635a397c7f6e84bd9a0838d1f`; actual branch/HEAD must be refreshed. State: draft; selected task: none. Shared path custody and cross-Change dependencies: [group register](../EPIC.md). Cards use current paths; final structural integration is 06. No child staging/commit, no unassigned tests or independent architecture research. Contract anchors: [source map](SOURCE-MAP.md), [proof](VERIFICATION.md).

| Task | Result                                                          | Source prerequisites (not a blanket Change wait)               |
| ---- | --------------------------------------------------------------- | -------------------------------------------------------------- |
| T01  | Seed isolated invariant fixtures, not a second admission engine | none                                                           |
| T02  | Refit real admission and intent witnesses                       | T01 fixture postcondition; funded harness exists               |
| T03  | Refit shared publication and writer fixtures                    | T01; 05 chosen guard and seal signal contracts in E3 §5        |
| T04  | Refit existing low-level admission consumers                    | T01/T03 available                                              |
| T05  | Retain exact archive and publication history witnesses          | T01/T03; 05 archive retirement/guard postcondition at assembly |

## T01 | Seed isolated invariant fixtures, not a second admission engine | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** test/fixtures/rows.ts, test/fixtures/publication.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** rows.ts:99–184,350–458; publication.ts:insertAdmission/insertAttempt/seedFoundation; src/admission/admit.ts:createLaunchStory and launch; src/db/tables.ts:storyPlayAdmission/storyPlayAttempt.

**Algorithm:** Replace launch/admit fixture helpers with explicitly named seeded-state helpers. Create the story via actual Stories createStoryInTransaction using fresh operation key and actual configuration; read current participant and capture configuration revision using existing owner operations. Seed explicit admission using purpose/base sequence/kind/opening policy/choice values dictated by each isolated scenario, null composition digest/Usage only where not exercising durable generation, and attempt ordinal/status from scenario via migrator. Default isolated fixture intent is canonicalIntentJson({v:1,kind: "fixture"}), with no fabricated command receipt; explicit content setup uses prepareIntent/storeIntentContent only for the exact fixture input under the existing content scope transaction. For prepared state seed no attempt. Reuse existing publication insert helpers for subsequent slot; do not check eligibility or generate/replay command receipts in a fixture. Keep openWorking base, executor, working-set creation and runtime clients intact. `runGrep` invokes existing grepSnapshot + workingGrepMount for same area/prefix empty. Keep typed result fields required by remaining fixtures; remove obsolete command-shaped request helpers after T02–T05 refit. Use actual funded harness for any replay, intent or command contract assertion.

**Test:** source gate only; final G-A/G-W/G-P, no separate DB.

**Negative:** No receipt emulation, no extra runtime permission; same explicit state and same runtime role.

**Stop:** An isolated scenario requires real admission behavior rather than seed; move assertion to actual command suite, stop if semantic mismatch; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T02 | Refit real admission and intent witnesses | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01 fixture postcondition; funded harness exists. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** test/integration/admission.integration.ts, test/integration/launch-admission.integration.ts, test/integration/command-admission.integration.ts, test/unit/admission.test.ts, test/integration/content.integration.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** E3 file map §3 exact witness dispositions; admission.integration.ts:61–418; launch-admission.harness.ts:Harness; src/admission/launch.ts:launchStory; src/admission/decision.ts:admitDecision.

**Algorithm:** Replace direct legacy calls testing commands with real launch/decision/opening/retry/quote operations using synthetic allowance, actual actor and current receipt key. Keep actual second DB connection holding first command transaction until commit; prove second waits and returns same identity. Refit equal/different intent revocation, stranger retry, real READ COMMITTED positive and non-READ-COMMITTED rejection, historical member removal, retry/membership race with cleared Usage predecessor, erased intent digest replay and malformed supported schema before writes. Keep DB constraint tests using explicit fixture rows. Existing funded harness is sole authority; no false equivalent from similar test name.

**Test:** source gate only; joint G-A.

**Negative:** No additional Usage/attempt for equal replay or refused command; actor denial before replay comparison; exact constraints.

**Stop:** Any legacy assertion lacks meaningful present owner; preserve it pending planner disposition; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T03 | Refit shared publication and writer fixtures | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01; 05 chosen guard and seal signal contracts in E3 §5. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** test/fixtures/publish.ts, test/fixtures/seal.ts, test/fixtures/scripted-writer.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** fixtures/publish.ts:launchHeld/openManaged/startOpeningStep/startDecisionStep/publish; fixtures/seal.ts:sealContext/openOpening; fixtures/scripted-writer.ts:composeFor/publishSealed; src/attempts/publish.ts:publishAttempt; src/writer/seal.ts:SealContext.

**Algorithm:** For low-level publication/working scenarios seed explicitly using T01 and actual published base rows; command behavior transfers to T02 actual funded API. Replace generated forwarding import with retained exact guarded internal operation at attempts/publish.ts; for independent commit tests use existing commitPublication, retaining foreign-attempt guard witness. Supply trusted finite seal context deadline and invocation AbortSignal using test-only injected clock/budget; no production infinity. Remove old archive fixture re-exports; expose only current reads and direct persisted metadata for isolated assertions. Preserve synthetic script, writer context, actual native Mastra provider and exact pins.

**Test:** source gate only; joint G-P/G-W.

**Negative:** No provider send, no unfunded production path, no hidden raw content output; actual prepared branch no attempt.

**Stop:** Unresolved fixture assumptions or a guard cannot be demonstrated through actual owner; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T04 | Refit existing low-level admission consumers | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01/T03 available. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** test/integration/effect-custody.integration.ts, test/integration/file-reads.integration.ts, test/integration/working.integration.ts, test/integration/erasure.integration.ts, test/integration/publication-relations.integration.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** E3 file map §3 witness rows; working.integration.ts:~227; erasure.integration.ts:832+; fixtures/rows.ts:openWorking; fixtures/publication.ts:insertAdmission/insertAttempt.

**Algorithm:** Use explicit seed for initial/successor/retry row identity when test is not about command eligibility. For real retry or decision overlap reuse T02 funded witness, preserving actual observed head and separate connection barriers. Keep all existing authority, effect-key, CAS, rollback, exact marker and historical rows assertions; update imports and fixture result tags only. No raw runtime writes beyond prior migrator setup.

**Test:** source gate only; joint G-W/G-E/G-A.

**Negative:** Fence denies stale/foreign/revoked; original lock-order and erasure constraints unchanged.

**Stop:** A test depends on removed command semantic not replaced by T02; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T05 | Retain exact archive and publication history witnesses | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01/T03; 05 archive retirement/guard postcondition at assembly. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** test/integration/publication.integration.ts, test/integration/prepared.integration.ts, test/integration/writer-joint.integration.ts, test/unit/archive.test.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** E3 file map §3 publication/prepared/writer-joint witness dispositions; src/reads/publications.ts; src/archive/read.ts:readArchiveDocuments/readArchiveDocument/readDocumentHistory; fixtures/scripted-writer.ts.

**Algorithm:** Remove old archive convenience calls. Preserve foundation metadata and exact selected identity via persisted story_publication rows; use current passage and archive document/history reads for real API visibility, membership, removed user denial and exact historical edition. Prepared release use real authored launch for combined behavior, explicit prepared admission only for low-level isolated publication. Replace old generated wrapper calls with retained internal guard or commitPublication only when guard not subject. Preserve writer-joint actual tool/turn execution and full lifecycle assertions; command eligibility cases transfer to T02. Do not alter stale export guards here: DOM-E3-06 owns those assertions as a separately serialized final edit.

**Test:** source gate only; joint G-P/G-R.

**Negative:** Foundation must not become player passage; no drafts/private data in Archive; no weakening of historical auth.

**Stop:** Actual external consumer or unpreserved meaningful witness; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.
