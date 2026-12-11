# Wave VI | Independent review record

**Purpose:** historical evidence of the independent reviews of Wave VI central design revisions. The verdicts are bound to the revisions they reviewed. They do not certify later revisions and are not contracts; current proposals live in [CONVERGENCE](../CONVERGENCE.md) and the dossier candidates.

**Reviewer and persistence:**

- Reviewer: ChatGPT, read-only, relayed to the repository by the owner in chat.
- Persisted by: the central design coordinator (Claude Code).
- The findings are summarized faithfully with the reviewer's own severities and IDs where the reviewer gave them. "Current disposition" states where each finding stands in the current candidate. It is the custodian's account, not the reviewer's.

## Pass 0: preparation, 2026-12-05

- **Reviewed:** [`8694e7ba4`](https://github.com/DenisSkulovic/offscreen-rpg/tree/8694e7ba438ac3a91d55be4a6ef1caf8f9dae5f8/work/designs/committee/first-playable).
- **Verdict:** accepted the preparation as the starting point for the investigations, not as ratified contracts or decisions.

| Finding | Summary                                                                            | Disposition at the time                                                                |
| ------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| H1      | Lost-response recovery recommended resubmitting the launch                         | one status read by the same launch identity, explicit Check status, never resubmission |
| H2      | The initialization checkpoint needs a real lifecycle design                        | CF-1 opened for CAM, DUR and FSX                                                       |
| H3      | Funding and dev Start example incomplete                                           | CF-11 opened for DUR and FSX                                                           |
| H4      | Post-settlement inspection vs working-file cleanup                                 | CF-5 opened; retention needs owner approval                                            |
| M1      | Absence of idempotency overstated                                                  | WVW-04 `story_receipt` acknowledged                                                    |
| M2      | Progress persistence may duplicate evidence                                        | CF-4: inventory existing evidence first                                                |
| Other   | Commit omitted backlog, PLIB and catalog edits                                     | fixed in the correction commit                                                         |
| Other   | Four tracks; LWP and DWB with one designer; SCP creative weakness; vertical slices | adopted as organization and mandates                                                   |

## Pass 1: central convergence, 2026-12-06

- **Reviewed:** [`a86e04ecc`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/committee/first-playable/CONVERGENCE.md) and the six E2 candidates at that revision, plus a change audit of `5b257e62d..a86e04ecc`.
- **Verdict:** do not approve the ten requested decisions as a batch; hold design ratification; preserve most of the work. The change audit found no wholesale product demolition. It found choices of simpler-looking mechanisms that were declared converged before their consequences were understood, concentrated in DUR.

| Finding                             | Severity                      | Summary                                                                                                                                                                                            | Current disposition                                                                                                                                       |
| ----------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Temporal content boundary           | High                          | "History carries ids and digests only" is not established: the tested specimen passes `StepRequest`, `StepObservation` and `ToolOutcome` content through Activities. Failures can disclose content | DUR candidate §2–3, §9: content crosses Activities, with encrypted payloads and failure attributes; payload size, erasure and versioning open (DUR-INV-1) |
| DUR narrowing                       | —                             | Codec, external storage, transfer, continue-as-new, reset, the Worker Versioning comparison and Usage-owned Run binding were narrowed without disclosure                                           | DUR candidate §6, §9: all restored as obligations                                                                                                         |
| H-04 opening can strand             | High                          | Production funding-hold recovery has no endpoint (`opening-start` was dev-only)                                                                                                                    | CONVERGENCE §1.3: `opening-start` serves dev and production recovery                                                                                      |
| H-05 paid-result custody            | High, evidence-gated          | Three failure windows; same-Run late Activity fencing                                                                                                                                              | DUR candidate §7.2, with a fence epoch                                                                                                                    |
| H-06 receipt-first interface        | —                             | A claim-then-complete export can leave an incomplete receipt                                                                                                                                       | CONVERGENCE §2: no claim API; see pass 2                                                                                                                  |
| H-07 retention and content table    | High for the storage contract | Global content addressing creates a cross-story lifecycle; a 64 MiB cap must not truncate authoritative records                                                                                    | CONVERGENCE §4: per-story content; no numbers before measurement; authoritative records never truncated                                                   |
| Home                                | High                          | Recency-based Continue contradicts the product contract                                                                                                                                            | CONVERGENCE §8: the canonical rule, no decision                                                                                                           |
| Profile defaults                    | High                          | Typed profile defaults were removed without approval                                                                                                                                               | CONVERGENCE §5: profiles contribute typed defaults; no application taste defaults                                                                         |
| Usage composition                   | High                          | Trusted money mutations are deliberately not exported                                                                                                                                              | DUR candidate §5: Usage-owned composition subpath                                                                                                         |
| Retention numbers                   | High                          | Chosen without the measurement the owner direction requires                                                                                                                                        | CONVERGENCE §4.4                                                                                                                                          |
| Object-storage rationale            | —                             | Misleading: delete is missing from our abstraction, not from object storage                                                                                                                        | CONVERGENCE §4.3                                                                                                                                          |
| Body bound arithmetic               | —                             | One 500-unit field omitted                                                                                                                                                                         | FSX candidate: 256 KiB                                                                                                                                    |
| Two-second reconcile per connection | —                             | Potentially redundant polling                                                                                                                                                                      | LWP candidate                                                                                                                                             |
| Frontend package merge              | —                             | Not compared                                                                                                                                                                                       | FSX candidate: original split kept                                                                                                                        |
| Decisions framing                   | —                             | Several decisions were engineering problems passed to the owner                                                                                                                                    | CONVERGENCE §8                                                                                                                                            |

## Pass 2: corrective record and constructed Stories source, 2026-12-06

- **Reviewed:** `main` [`cb38bcaea`](https://github.com/DenisSkulovic/offscreen-rpg/blob/cb38bcaeab1b45b0cb7bf0fe8f1fda319d21efaf/work/designs/committee/first-playable/CONVERGENCE.md) (the R1 correction layer) and `implementation/domain-wave-v` `99bc9b8db` (`packages/domain/stories/src/stories/create-story.ts`, `identity.ts`, `index.ts`).
- **Verdict:** a substantially better response. Do not ratify the six designs, and do not restart all six investigations; let DUR continue. The remaining uncertainty is concentrated in durable execution and financial composition.

| Finding                            | Summary                                                                                                                                                                                                                                                                                                                                                                | Current disposition                                                                |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Incomplete launch identity         | The Stories receipt compares title, profile, direction and references only, not consent, quote, opening policy or settings                                                                                                                                                                                                                                             | CONVERGENCE §2.1: Story Play command receipt with the complete launch intent       |
| Lock ordering                      | The finance lock first does not by itself order later payer, actor and resource locks                                                                                                                                                                                                                                                                                  | CONVERGENCE §2.2: canonical class order made explicit; native proof 10.1           |
| Status recovery                    | `deriveStoryId` is not exported, and deriving an id proves neither admission nor current authority                                                                                                                                                                                                                                                                     | CONVERGENCE §2.2: status reads the command receipt, then current authority         |
| `runTurn` consumes content         | Rebuilding context inside an Activity does not let an unchanged Workflow-hosted loop run on ids only; beware rebuilding Temporal in PostgreSQL                                                                                                                                                                                                                         | DUR candidate §3: per-step ids-only options rejected; native shape with encryption |
| Audit granularity                  | Per-preview-batch audit was reduced to per stream session without approval                                                                                                                                                                                                                                                                                             | DWB candidate: per-batch audit restored                                            |
| Correction layering                | Corrections sat in an override section                                                                                                                                                                                                                                                                                                                                 | Consolidated in place (this revision)                                              |
| Direction-level views on decisions | Home: keep the contract. Accept: restricted dev inspection, draft retention, story-lifetime principle with measured limits for optional evidence, sponsored funding direction (financial design still needed), open-world default for original worlds, temporary deferral of the three mechanics controls with semantics intact, and editorial review of the catalogue | reflected in CONVERGENCE §8 recommendations                                        |

## Review D: starter catalogue, creative and editorial, 2026-12-06

- **Reviewed:** `main` [`18005f5e3`](https://github.com/DenisSkulovic/offscreen-rpg/tree/18005f5e3/work/designs/open/starter-content), `CATALOGUE.md` and the SCP candidate.
- **Reviewer:** a fresh-context design-challenger agent with no authoring context, launched by the coordinator. It is independent of the author's context, not an independent human or a different model vendor.
- **Verdict:** REVISE AND RE-DEFEND. Two High, five Medium, five Low. Nothing was run; every quality claim is editorial judgement.

| Finding | Severity | Summary                                                                                              | Current disposition                                                                                                                                                                                            |
| ------- | -------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | High     | Three profiles had identical typed defaults; the Novelist and Observer were barely separable         | catalogue: values derived from each profile's own sentences, unset where the text does not settle them; a distinguishing-behavior sheet names what each profile owes against its closest neighbour             |
| 2       | High     | `cultivate` silently granted initiative to three profiles, while the text said none granted anything | catalogue: only the Chronicler cultivates; the Novelist keeps its conditional offer as guidance under `respond`; the preamble names initiative as a permission and states that campaign direction overrides it |
| 3       | Medium   | `balanced`, `comic`, `panoramic` not grounded in the prose                                           | removed or replaced by values traceable to the text                                                                                                                                                            |
| 4       | Medium   | Prepared invention recommended at the maximum in all five domains; no locks stated                   | catalogue: per-domain ceiling and recommendation table, `broad` only for characters and history, recommendation one step below; no locks, with the reason                                                      |
| 5       | Medium   | The Absurdist profile embedded the `lagoon-union` premise                                            | example replaced                                                                                                                                                                                               |
| 6       | Medium   | Profile and skill duties overlap; skills lack examples                                               | division of labour stated; one neutral contrast example in `compose-passage` and `offer-intentions`                                                                                                            |
| 7       | Medium   | Stored intentions mixed writer instructions into player commitments                                  | intentions normalized to commitments only                                                                                                                                                                      |
| 8       | Low      | START.md meta slip; tide timing                                                                      | fixed; discriminator recomputed                                                                                                                                                                                |
| 9       | Low      | Intentions all lean toward the mystery                                                               | the third option explicitly declines it                                                                                                                                                                        |
| 10–12   | Low      | Prepared experience has a human caretaker; name collisions unsearched; release machinery weight      | accepted: templates carry non-human subjects; no clearance is claimed (SCP §6); machinery is engineering scope for review B/C                                                                                  |

Re-defence is due on the revised catalogue.

**Re-defence at [`92553581a`](https://github.com/DenisSkulovic/offscreen-rpg/tree/92553581a/work/designs/open/starter-content):** DEFENDED (fresh-context design-challenger, read-only; hashes not verified by the reviewer, recomputed by the coordinator when the discriminator was written). All twelve original findings closed. New: N1 Medium (the Novelist/Observer contrast was asserted beyond the prose) and N2 Medium (Chronicler `cultivate` was not traceable), both resolved by aligning the sheet to the prose and naming `cultivate` an editorial choice; N3 Absurdist initiative left unset; N4 ledger entries classified as history and `inventionPreset: custom`; N6 the second ring is stated as deliberate. N5 (the discriminator does not cover the metadata tables) is accepted: the release identity tuple covers them at publication.

## Review A: first story experience and product library, 2026-12-06

- **Reviewed:** `main` `18005f5e3`, the FSX and PLIB candidates and shared contracts §1–3, §5, §6, against source (read, not run).
- **Reviewer:** fresh-context design-challenger agent, read-only.
- **Verdict:** REVISE AND RE-DEFEND. Two High, eight Medium. The body arithmetic (168,962) and the source anchors were confirmed.

| Finding | Severity | Summary                                                                            | Current disposition                                                                                                                                                                                                                                            |
| ------- | -------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | High     | The POC-only unfiltered archive had no enforcement mechanism                       | PLIB §2.2: routes exist only with `OFFSCREEN_STORY_ARCHIVE=unfiltered-poc`; boot refused with it in production; proof row added                                                                                                                                |
| 2       | High     | A lost PUT left a permanent unknown that blocked Begin                             | shared contracts §2.2: T0 `transaction_timeout` plus a quote expiry checked on the database clock make absence conclusive after a bound; `launch_not_admitted` is the only proving 404; FSX §5.1 one pointer per tab, Begin disabled only until `certainAfter` |
| 3       | Medium   | ownerTag could split across a persisted layout and a fresh page                    | FSX §6: `OwnerScope` keyed by the page's tag; proof row                                                                                                                                                                                                        |
| 4       | Medium   | The 256 KiB parse ran before authentication                                        | FSX §4.2: cookie precheck first; 413-before-full-auth recorded as an accepted deviation                                                                                                                                                                        |
| 5       | Medium   | Unbounded schema strings and unclear request content                               | shared contracts §5.1 bounds; FSX §4.2 overrides only, never `locks`                                                                                                                                                                                           |
| 6       | Medium   | Home's count included a preparing story                                            | FSX §2: it counts; Continue lands on Now with progress                                                                                                                                                                                                         |
| 7       | Medium   | `sessionStorage` vs a 24-hour retention claim                                      | FSX §5.1: Home's server projection is the durable recovery; the pointer covers only the bounded unknown window                                                                                                                                                 |
| 8       | Medium   | The picker passed callbacks across the server/client boundary through an app leaf  | PLIB §2.1: stories-web owns a creation-specific picker over the PLIB read contract                                                                                                                                                                             |
| 9       | Medium   | GET status code, server-only exports, historical publication route                 | FSX §4: 200; `./server` subpath; `/stories/[storyId]/history/[sequence]`                                                                                                                                                                                       |
| 10      | Medium   | Profile-required wording; per-choice consent                                       | FSX §2 wording; choosing is the consent, with the cap on the control                                                                                                                                                                                           |
| Advice  | —        | Simplification candidates: SSE now vs polling first; markdown mode; catalogue tabs | not adopted; listed for the owner in the final report                                                                                                                                                                                                          |

Re-defence is due on findings 1 and 2.

**Re-defence of review A** at `aaad2aa2e` (fresh-context design-challenger, read-only): REVISE AND RE-DEFEND. Both High findings stayed open:

- The archive gate keyed on `NODE_ENV=production`, which is not fail-closed (unset or staging enabled it).
- A `transaction_timeout` cannot bound a commit already in progress. A slow commit could land after the GET answered `launch_not_admitted`.

Dispositions at the next revision:

- The archive is enabled only by an explicit allowlist (`OFFSCREEN_DEPLOYMENT=development-poc`); everything else refuses to boot.
- Absence is proven structurally: a per-command advisory lock is held by T0 before the expiry check on `clock_timestamp()`, and the GET takes the same lock and re-reads the receipt. The timer is only an operational guard.
- Quote TTL config, key rotation, header redaction and the lost-token consequence are stated.
- The "one-use" wording was corrected.
- Mediums 5, 6, 8 and 10 were not independently verified by this pass.

**Second re-defence of review A** at `c0c204db6`: REVISE AND RE-DEFEND. Archive gate CLOSED. Mediums 5, 6, 8 and 10 CLOSED. Launch absence still OPEN: a second quote for the same client-chosen launch id could carry a later expiry (F1, High).
Dispositions at the next revision:

- The launch id is minted by the server inside the quote, one quote per id.
- The GET runs READ COMMITTED on the primary, with separate statements and a 2 s `lock_timeout`.
- Two-int advisory key; every command takes the command-key lock.
- FSX one-use wording and 404 wording fixed; the archive variable is a closed enum.

## Review B: durable execution and shared execution contracts, 2026-12-06

- **Reviewed:** `main` `c0c204db6`, DUR candidate and shared contracts §1, §2, §4, against Usage, Agents, the specimen and object-storage source. The Temporal URLs were not fetched by the reviewer, and the scratch experiments were not re-run.
- **Reviewer:** fresh-context design-challenger agent, read-only.
- **Verdict:** REVISE AND RE-DEFEND. Five High or Medium-High findings, five Medium, two Low.

| Finding | Severity    | Summary                                                                          | Current disposition                                                                                                                                                                                                                              |
| ------- | ----------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1       | High        | Late transaction B accepted versus "old owner permanently fenced": contradictory | DUR §7.2: the Usage physical-attempt state is the fence; late B is accepted while `dispatch_committed`; `failed_known` only when all physical attempts are terminal; race proof 14                                                               |
| 2       | High        | `held` with lost bytes had no exit                                               | DUR §7.2: operator resolution of the Usage incident (provider-reported charge, or the reserved maximum with a reason), reconciler to `failed_known`, effect on slot and allowance stated; shutdown grace exceeds the provider deadline; proof 15 |
| 3       | High        | Content bodies inserted under the global finance lock                            | DUR §7.1: content committed first without the lock, the step row references it in transaction B; `lock_timeout` scope stated in §5                                                                                                               |
| 4       | High        | The claim-check key needed a story id that a codec cannot know                   | DUR §9: story-free keys, 8-day lifecycle expiry, erasure by deleting executions; outage behavior stated                                                                                                                                          |
| 5       | Medium-High | Retry task identity contradictory                                                | DUR §8 and shared contracts §2.3: a retry is a new Usage task with its own envelope under new consent                                                                                                                                            |
| 6       | Medium      | The Usage subpath leaks trusted mutation                                         | DUR §5: import-boundary test, `observeAttempt` restricted to the step module, brand fails closed; the coarse-service alternative recorded for Usage review                                                                                       |
| 7       | Medium      | The fence epoch was redundant                                                    | removed (finding 1)                                                                                                                                                                                                                              |
| 8       | Medium      | Pinned builds and `held`                                                         | `held` is a database state, not a resident Workflow; proof 16. Worker Deployment maturity on the production server is a qualification item                                                                                                       |
| 9       | Medium      | Sponsored allowance underspecified                                               | DUR §10 rule semantics; Usage confirms the wording                                                                                                                                                                                               |
| 10      | Medium      | Command-key lock gaps                                                            | GET lock timeout, two-int key, all commands take it                                                                                                                                                                                              |
| 11–12   | Low         | Retry cost after a budget stop; two-stage transfer kept                          | retry quote states the cost; the transfer stays because it is listed in the dossier's intended capability, specified but not activated                                                                                                           |

## Review C: developer workbench, live progress and evidence, 2026-12-06

- **Reviewed:** `main` `c0c204db6`, DWB and LWP candidates and shared contracts §3, §4, §8, against `execute-generation.ts` and the Administration E1 draft.
- **Reviewer:** fresh-context design-challenger agent, read-only. It did not read the security and HTTP canon or the auth guard.
- **Verdict:** REVISE AND RE-DEFEND. Three High, four Medium, six advice items.

| Finding | Severity | Summary                                                                                    | Current disposition                                                                                                                                     |
| ------- | -------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1      | High     | Today's preview stop conditions (cap, `canDisclose`, stall, failure) abort paid generation | LWP §8: every condition becomes preview off with generation continuing; the Models caps are preview caps; Models-owner test                             |
| B2      | High     | Non-production was not enforced; the Worker could publish previews in production           | DWB §4 and LWP §3: dev routes, the channel and the preview sink exist only under `OFFSCREEN_DEPLOYMENT=development-poc`; publish-time designation check |
| B3      | High     | Partial erasure left copies in revisions, evidence and Temporal                            | shared contracts §3.3 and §4.1: one per-story body store referenced by digest, `eraseContent` tombstone, Temporal executions deleted (DUR §9)           |
| M1      | Medium   | Audit granularity unreconciled with ADM; sensitive reads undefined                         | DWB §4.1: routes enumerated, single DWB store, per-batch kept with its reason, ADM question answered                                                    |
| M2      | Medium   | A read-only workbench carried Start                                                        | DWB: Start moved to the ordinary Now page                                                                                                               |
| M3      | Medium   | Optional versus authoritative content unclassified; bodies stored three ways               | shared contracts §4.1 `class`; single body store                                                                                                        |
| M4      | Medium   | Ordinal allocation versus visibility                                                       | shared contracts §4.1: lock held to commit                                                                                                              |
| A1–A4   | Advice   | Designation constraint; Redis wording; merged reads; diff bound                            | applied                                                                                                                                                 |
| A2, A6  | Advice   | Simplification: PostgreSQL-polled SSE first, Redis only for preview                        | not adopted; listed for the owner                                                                                                                       |
| A5      | Advice   | Retention needs measurement before storage sign-off                                        | already gated (shared contracts §4.4)                                                                                                                   |

## Re-defences at `273c3fa1c`

- **Review A, finding 2 (third pass): DEFENDED.** No High finding. Mediums applied:
  - database preconditions (single fenced primary, synchronous commit, slewed clock) are now stated for the DB owner;
  - a new launch after a lost pointer is stated as a new consented launch;
  - invalid or rotated tokens answer `launch_unknown`.
    Lows applied: a lock-free expiry pre-check with rate limiting, and the duplicate wording.
- **Review B: REVISE AND RE-DEFEND.** The design described Usage's attempt states incorrectly: it omitted `uncertain`, and `definitelyUnsent` is reachable only from `reserved`. It also invented a "settle at reserved maximum" exit that Usage does not have.
  - Disposition: DUR §7.2 was rewritten against `settlement.ts` and `admin.ts`, with the canon (L47) on held unknowns. The provider effect id is recorded at the first header, so `reconcile_attempt` can settle.
  - The unresolvable case (crash before the headers) is raised as owner decision **OD-W6-10**.
  - Orphan content and the lifecycle bounds (24 h run timeout, 8-day blob expiry measured from creation) are stated.
- **Review C: REVISE AND RE-DEFEND.**
  - N1 High: `previewAttempted` changes the retry outcome. Disposition: kept deliberately and stated as a development-only difference; `emit()` stops awaiting.
  - N2 High: erasure fan-out details. Disposition:
    - erasure takes a reference and erases the bytes;
    - the tombstone survives re-insert;
    - LIB withdrawal fans out per consuming story;
    - authoritative class wins;
    - open attempts are not terminated mid-effect;
    - the invoking authority is named.
  - N3–N7: boot refusal for `DEV_INSPECTORS`; a 2 s publish-time window accepted for non-production; the route list aligned to §3; the security-canon exception and reactivation dependency recorded; stale Start text removed.

## Final re-defences at `c3889fa9d`

- **Review B: DEFENDED.** No Critical or High finding.
  - Confirmed against source: the state machine, effect-id recording through the existing `uncertain` observation (no Usage change), the `failed_known` gate, the OD-W6-10 framing, and the lifecycle bounds.
  - Mediums applied: where the effect id is available is now a construction proof (headers or first chunk); the lane effect is stated (no pause, resume blocked only).
  - Lows applied: wording; the `abandoned_held` state for option B.
- **Review C: DEFENDED.** No Critical or High finding. The reviewer reported reading part of the text from the primary checkout, which was behind; a bound verification at the next revision follows. Mediums applied:
  - the `previewAttempted` flag is set on offer, and the text now says so;
  - the handoff's removed stop paths and cleanup bound are stated;
  - erasure wins over `class`, and settlement never depends on bytes;
  - the security-canon edit is a gate before any dev route ships.
    Low applied: the API writes preview-batch audit rows.

## Focused storage review of `3729c7ec8`, 2026-12-06

- **Reviewed:** the reconciliation of CONVERGENCE §3.3, §4.1, §4.3 and §7 and of the WVW-07/08/09 packets to the owner-ratified STOR-INV-1 (`3729c7ec8`, grep snapshot `de4dc6d37`). Fresh-context reviewer, read-only.
- **Verdict: DEFENDED.** No Critical or High finding.
- Mediums applied at `52675fc0d`: M1, an erasure committing after `prepareManagedEdition` could leak erased bytes into `collection_content` (now an in-transaction liveness re-check of sealed digests); M2, WSP E2 still defined a `working_file` body (reconciled in place). Lows L3–L5 applied.
- The six dossier candidates did not change between `cba9fec17` and this review.

## Counterpart and impact reviews of `185d238ce`, 2026-12-06

Four fresh-context reviewers, read-only, each acting for the named owners against source on `implementation/domain-wave-v` `26a3e2d2f` and canon. Corrections are applied in place at the next revision.

| Review                                                        | Verdict                       | High findings and disposition                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Mediums applied                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Usage and Entitlements                                        | ACCEPT WITH CONDITIONS        | (1) DUR claimed the lane keeps serving other users; the lane unique index makes it single-flight, so an id-less attempt blocks the lane: stated in DUR §7.2. (2) OD-W6-10 option B cannot take effect under the single-flight lane: OD-W6-10 reframed and deferred to a Usage lane-concurrency selection (§8). (3) The sponsored allowance needs no new rule type and "refused below spend" contradicted canon L39: now an ordinary `publish_policy` account lifetime rule (DUR §10) | `financeTransaction` mints the handle; new versus existing functions labelled; write-once Run binding column; capacity estimates and T0 lock-hold gate                                                                                                                                                                         |
| Models and Agents                                             | ACCEPT WITH CONDITIONS (both) | none for ratification. Models M1/M2 (`emit()` returning `false`, and cleanup at L502, would still stop or quarantine a paid step) are corrected in LWP §8                                                                                                                                                                                                                                                                                                                            | revocation lets the funded step finish; early effect id via a fetch wrapper off the consumer path; closed `live \| scripted` transport factory; production step adapter is new; Agents `notInvoked` covers mixed, halted and fault paths                                                                                       |
| Storyteller, Stories, Collections                             | ACCEPT WITH CONDITIONS        | F1: Collections has no exact read for managed roots: WVW-08 T05a adds `listDocumentsAt`/`readDocumentAt`. F8: fork copy of managed documents has no owner: fork is out of Wave V/VI scope, and the copy is owned by the future fork Change (§3.3)                                                                                                                                                                                                                                    | STO `creative_defaults` conditions; Stories successor (CHECKs, versioned intent label, `publishPreparedOpening`); `listCollections` parity; Collections withdrawal owned by a future Change                                                                                                                                    |
| Storage and security impact, with review C bound verification | REVISE (narrow, no High)      | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | DWB storage text, decoder outcomes (`erased`, `corrupt`, `busy`) and diff bound; LWP gap display; PLIB unavailable on erased or corrupt. Review C dispositions confirmed present in DWB and CONVERGENCE; LWP lines confirmed by the Models counterpart. Drafted security-canon (OD-W6-3) and CF-8 edits, held for ratification |

## Focused verification of the correction delta `185d238ce..9b77a939d`, 2026-12-06

- **Verdict: REVISE** (no Critical). Confirmed against source: the lane unique index, canon L31, `reconcile_attempt` accepting an operator observation with a found effect id, DUR and CONVERGENCE agreeing on OD-W6-10, and the WVW-08 T05a write scope.
- High 1: the reframe overstated operator resolution; with no unique provider record or affirmative nonexecution proof, canon L47 leaves the lane held indefinitely. Applied: DUR §7.2 and §8 state it and require a named operator runbook before funded activation.
- High 2: the retry follows operator resolution only with incident acknowledgement, and B is moot only while lanes are single-flight. Applied in §8.
- Medium 3: the early-id resolvability is conditioned on the wire proof (applied). Medium 4: LWP already states that an erased row keeps its ordinal. Low 5: DUR README corrected; the provenance clause moved out of §8.

## Owner ratification review of `2a13b78ba` and its verification, 2026-12-06

- **Owner-side review (ChatGPT, relayed by the owner):** favourable to scope-bound ratification after targeted corrections. It accepted the OD-W6-10 reframing (keep A, preserve B for future lane concurrency). Findings:
  - H1: paid-result custody and the erasure race.
  - M1: Temporal erasure was overstated.
  - M2: the T0 pseudocode still used `lockFinance`.
  - The effect-id window wording.
  - Exact canon edits were requested in the delta.
- All were applied at `e36cff07f`, and the CF-8 canon rewrite at `087fbc86e`.
- **Focused verification of `087fbc86e`: DEFENDED.** No Critical or High finding.
  - Medium 1, the `recover-step` treatment of a `dispatched` row, is applied.
  - Low 2: the Campaign design (`campaign/E2-CONSOLIDATED.md` L116, `game-domain-decomposition/E1-REVISED.md` L290) still proposes caller-side `lockFinance` seams. This is outside Wave VI; it is recorded for the Campaign owner to reconcile with `financeTransaction` at its next revision.
  - The canon items the reviewer could not reach went to a separate canon pass (below).
- **Canon pass of `21aa2f37a`: no Critical or High finding.** The four canon files match source and the candidates.
  - Mediums applied: the FSX §6 and DWB §4/CONVERGENCE §3.3 line citations now use anchors.
  - Low applied: FSX §6 gains the malformed or duplicate owner header → 400 case that the canon states.
  - Lows 4 and 5 were confirmed by the coordinator against source: `auth-http.ts` mounts exactly three Better Auth routes, and `identity.controller.ts` and `auth-me-http.test.mjs` exist.

## Owner-side review of `1fabdb956` and its verification, 2026-12-06

- **Owner-side review (ChatGPT, relayed by the owner):** favourable. The six architectures are accepted in direction, the D08 retirement is accepted, and no further broad review is requested. It asked for five narrow corrections:
  - launch ids are server-minted;
  - T2 permit minting happens only after an acknowledged durable commit;
  - a tombstone met on result insertion never blocks settlement;
  - automatic retries are distinguished from fresh consented attempts;
  - staff step-up and terminal pairing intent are kept with their owners.
- All five were applied at `16d688844`.
- **Focused verification: DEFENDED,** with no actionable finding. It was checked against Usage `dispatch.ts` (the permit is minted after the `dispatch_committed` update; `not_reserved` guard) and canon L25. The pinned provenance anchors exist at `2a13b78ba` (checked by the coordinator).
