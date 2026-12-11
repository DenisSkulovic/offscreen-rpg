# DOM-E3-01 | Task queue

Base SHA `0822bd20fe1022a635a397c7f6e84bd9a0838d1f`; actual branch/HEAD must be refreshed. State: draft; selected task: none. Shared path custody and cross-Change dependencies: [group register](../EPIC.md). Cards use current paths; final structural integration is 06. No child staging/commit, no unassigned tests or independent architecture research. Contract anchors: [source map](SOURCE-MAP.md), [proof](VERIFICATION.md).

| Task | Result                                                          | Source prerequisites (not a blanket Change wait)                          |
| ---- | --------------------------------------------------------------- | ------------------------------------------------------------------------- |
| T01  | Prepare purpose-discriminated insert and fixed state validation | none                                                                      |
| T02  | Consolidate quote terms and ordinary refusals                   | none (independent preparation; single writer launch.ts is T02/T03 serial) |
| T03  | Convert live generated and authored callers                     | T01/T02 source                                                            |
| T04  | Delete obsolete source and narrow retained replay results       | T01/T03; DOM-E3-00 migrated direct witnesses before joined deletion       |

## T01 | Prepare purpose-discriminated insert and fixed state validation | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/admission/admit.ts, src/admission/command.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** admit.ts:persistAdmission/createLaunchStory; command.ts:AdmissionShape/admissionShape/AdmitResult; db/tables.ts:storyPlayAdmission CHECKs; E3 §7 typed-construction paragraph.

**Algorithm:** Replace generic shape input with a small discriminated type for initialization(openingPolicy), prepared-opening, opening(verified foundation head), continuation(verified passage head and ordinal). Build applicable columns directly in persistAdmission, base zero/null where applicable, openingBlock null; retain current member/capture/intent/digest. For actual observed head enforce kind and positive safe sequence, ordinal nonnegative safe integer before Usage; internal impossible combinations remain defects. Keep current DB CHECKs/FKs unchanged. Prepare live-only helpers without changing signed quote bytes. Old dispatcher region is removed in T04, so coordinate source completion with caller conversion rather than maintain two durable implementations.

**Test:** source gate only; G-A.

**Negative:** Wrong head kind/sequence/ordinal cannot open operation; DB constraints still reject malformed rows.

**Stop:** A live caller needs a retired shape not represented by four purposes; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T02 | Consolidate quote terms and ordinary refusals | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none (independent preparation; single writer launch.ts is T02/T03 serial). Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/admission/launch.ts, src/admission/quote.ts, src/admission/refusals.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** launch.ts:quotedTerms/currentTerms/requireLiveQuote/refuse; quote.ts:priced; decision.ts:refuse; E3 §7 quote contract.

**Algorithm:** Use one current route/price/phase terms constructor for quote and live validation; keep existing expired exact replay via readUnverifiedQuoteTerms as unverified intent only, no new work bypass. Consolidate duplicate refusal constructor in refusals.ts with same result codes/exception. Keep generated and prepared branches explicit; no quote format, canonical serialization, deadline or provider-policy change. T03 updates launch in same Change sequentially.

**Test:** source gate only; G-A unit and native.

**Negative:** Expired quote may replay exact authorized receipt but cannot authorize new work; same terms on both callers.

**Stop:** Different phase/price/deadline semantics discovered; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T03 | Convert live generated and authored callers | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01/T02 source. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/admission/launch.ts, src/admission/decision.ts, src/admission/opening.ts, src/admission/opening-start.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** launch.ts:generatedLaunch/preparedLaunch/launchShape; decision.ts:runStoryCommand/admitGenerated; opening.ts:admitOpeningInTransaction; opening-start.ts:admitOpeningStart.

**Algorithm:** Use typed input directly; remove launchShape and arbitrary shape dispatch. For decision/opening check actual live head kind/sequence and chosen ordinal before openAttemptOperation; prepared no Usage/attempt; initialization exact openingPolicy. Keep finance-first and receipt/authorization order, separate auto-opening consent and block outcomes, reuse refusal constructor. Do not force retry or automatic opening through a generic dispatcher; preserve retries against same admission.

**Test:** source gate only; G-A.

**Negative:** Refused current authority, stale quote/head, occupied slot and known-cleared retry keep existing results/row counts.

**Stop:** Live transaction ordering or actual expected shape differs; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T04 | Delete obsolete source and narrow retained replay results | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01/T03; DOM-E3-00 migrated direct witnesses before joined deletion. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/admission/admit.ts, src/admission/command.ts, src/admission/head.ts, src/attempts/attempts.ts, src/admission/launch.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** admit.ts:69–435 and live 443+; command.ts:214–260; head.ts:6–45; attempts.ts:insertAttempt/lockLatestAttempt; E3 file map §3.

**Algorithm:** Remove only dead old dispatcher, old request schemas/types and insertAttempt. Remove remaining arbitrary admissionShape validator and obsolete result variants after production callers converted; narrow surviving result mapping to replayed/not-available/operation-conflict/invalid-input (creation still distinct new outcome). Keep live eligibility/currentReader/receipt/requireReadCommitted and funded insert; retain exact refusal and commit unknown handling. No production fallback or old schema export. Check current tracked references; distinguish test-only raw insert helper. Final mechanical rename/split in 06.

**Test:** source gate only; G-A and G-I.

**Negative:** Old symbols absent, actual funded/authoritative operation remains; no weakened malformed input proof.

**Stop:** Unexpected maintained caller or meaningful witness not migrated; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.
