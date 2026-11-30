# **PX-D01 | Independent Architecture Committee**

**Player Experience Renewal · Evolution 1**\
Review date: 30 November 2026\
Authority: independent, read-only architectural review

## **1. Verified review identity**

| Reference               | Verified value                                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Repository              | `DenisSkulovic/offscreen-rpg`                                                                                                       |
| Integration branch      | `main`                                                                                                                              |
| Frozen candidate        | [`67bd0236`](https://github.com/DenisSkulovic/offscreen-rpg/commit/67bd0236c134a76669433e56ec33cf6f9c845b43?utm_source=chatgpt.com) |
| Observed remote HEAD    | `67bd0236`                                                                                                                          |
| Candidate ancestry      | Identical                                                                                                                           |
| Divergence              | 0 ahead / 0 behind                                                                                                                  |
| Review authority        | Read-only                                                                                                                           |
| Local uncommitted state | Unobservable                                                                                                                        |

The frozen candidate is verified as the actual observed integration HEAD. The current repository entry instructions and ChatGPT adapter have been retrieved.

The review will preserve the distinction between architectural defense, owner ratification, construction readiness, source acceptance and native qualification. None substitutes for another.

## **2. Architectural assessment**

## **Selected architecture**

Independent reconstruction of the proposed E1 boundary

**Existing authenticated Next.js application**

Owner boundary · authorized SSR · QueryClient

**Home & collection**

/stories

Select, return, switch

**Creation**

/stories/new

Prompt, launch, recovery

**Story route**

/play/:id · story-keyed controller

**Now**

Current prose, choices and operation feedback

**Journal**

Published history and explicit historical fork

Mode switching does not recreate the story command controller.

**Existing guarded transport and story authority**

Snapshots · commands · receipts · SSE · persistence

The architectural problem is not an absence of frontend infrastructure. The repository already has substantial infrastructure for authentication, query ownership, snapshot reconciliation, commands, historical reads and presentation.

The problem is that the current player-facing composition exposes those capabilities through a relatively provisional product structure, while some important command lifetimes are coupled to visual component lifetimes.

The proposed evolution addresses both problems without replacing the underlying application.

### **2.1 Alternatives and economics**

| Alternative                                                  | Independent disposition                                                           |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Restyle the existing Book composition                        | Insufficient. Leaves important lifetime and composition problems unresolved.      |
| Introduce a separate frontend or application host            | Reject. Duplicates established infrastructure and increases integration risk.     |
| Wait for complete First Playable Campaign integration        | Reject. Unnecessarily serializes independently useful work.                       |
| Introduce a global player state and operation manager        | Reject for E1. Creates additional state authority without demonstrated necessity. |
| Feature-local renewal inside the existing authenticated host | **Preferred.** Meaningful product improvement with bounded architectural change.  |

The selected architectural direction is justified. I do not recommend reopening the creative workshop, replacing the frontend stack or enlarging E1 to encompass the entire future player product.

### **2.2 Independent source observations**

The author's central diagnosis is supported by actual source, not merely by the design narrative.

| Observed source behavior                                                                         | Architectural significance                                                          |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `playStageExtras` keys `CampaignPlay` by offer or scene identity                                 | A visual transition can destroy a frozen command envelope.                          |
| `useCampaignCommand` relies partly on render-time mutation state                                 | Admission of overlapping retries requires stronger synchronous protection.          |
| `useStoryLaunch` initially permits an idle phase and awaits hashing before reserving the pointer | Submission and recovery have competing asynchronous lifetimes.                      |
| Launch storage conflates certain storage failures with absence                                   | Absence cannot safely authorize another operation.                                  |
| `useStoryLaunch` clears a pointer following GET 404                                              | A missing observation is incorrectly treated as evidence of non-admission.          |
| Historical fork automatically navigates following a successful response                          | Completion may outlive the initiating historical selection.                         |
| Collection projection contains no current scene, recency or preview metadata                     | Rich story previews cannot truthfully be delivered from the existing list contract. |

These observations substantiate the necessity of the selected renewal. They also establish why this should be treated as architecture and interaction engineering, rather than a cosmetic UI Change.

## **3. Independent committee verdict**

# **REVISE AND RE-DEFEND**

The selected architectural direction is sound. Two material correctness gaps require targeted correction before formal defense and owner ratification.

Critical

# **0**

High

# **2**

Medium

# **7**

Low

# **2**

**Retain the selected product and component architecture.**

Correct launch capability and resource-level read authority.

Ratification and construction remain gated.

Neither blocking finding requires another broad product design exercise. Both arise from existing source behavior that the selected evolution must accommodate correctly.

## **4. Blocking findings**

### **PX-D01-AC-H01 | Accepted launch input exceeds actual publication capability**



HIGH

&#x20;Confirmed source-level contradiction



**Affected scope:** creation, launch recovery, PHYSICAL §3.2, P1/P3/P4.

The architecture explicitly preserves 24,000-character prompt validation. That is the public request limit, but it is not the actual supported limit of the current scripted opening implementation.

Public launch request

# **24,000 characters**

`launchVerbatimPromptSchema`

Durable launch admission and mission preparation

`openingParagraphs()`

Places the entire prompt into one paragraph.

Published passage schema

# **6,000 characters per paragraph**

Longer individual paragraphs are rejected.

Validation failure occurs after durable operation admission on the successful preparation path.

**Direct evidence at the frozen SHA:**

| Source                                                                                                                                                                                                      | Relevant behavior                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [story-launch.ts:5–20](https://github.com/DenisSkulovic/offscreen-rpg/blob/67bd0236c134a76669433e56ec33cf6f9c845b43/packages/story-interface/src/story-launch.ts?utm_source=chatgpt.com#L5-L20)             | Prompt and customized preset prompt permit 24,000 characters.                       |
| [launch-put.ts:121–158](https://github.com/DenisSkulovic/offscreen-rpg/blob/67bd0236c134a76669433e56ec33cf6f9c845b43/apps/game-authority/src/launch-put.ts?utm_source=chatgpt.com#L121-L158)                | The entire supplied prompt becomes one paragraph, parsed into the opening proposal. |
| [writer-mission.ts:361–368](https://github.com/DenisSkulovic/offscreen-rpg/blob/67bd0236c134a76669433e56ec33cf6f9c845b43/packages/storyteller/src/tasks/writer-mission.ts?utm_source=chatgpt.com#L361-L368) | Opening proposal directly consumes `passageContentSchema`.                          |
| [stories.ts:44–48](https://github.com/DenisSkulovic/offscreen-rpg/blob/67bd0236c134a76669433e56ec33cf6f9c845b43/packages/story-interface/src/stories.ts?utm_source=chatgpt.com#L44-L48)                     | Each published paragraph has a maximum length of 6,000.                             |
| [launch-put.ts:337–410](https://github.com/DenisSkulovic/offscreen-rpg/blob/67bd0236c134a76669433e56ec33cf6f9c845b43/apps/game-authority/src/launch-put.ts?utm_source=chatgpt.com#L337-L410)                | Admission and mission preparation precede opening finalization.                     |

Input capability comparison

Request validation

**24,000**

Current single-paragraph implementation

**6,000**

Schema limits, not measured runtime success rates.

**Consequence:** a legitimate prompt between 6,001 and 24,000 characters passes request validation but cannot pass the current opening proposal parser when copied into one paragraph. It can therefore enter durable recovery without a publishable opening.

The renewed conservative recovery policy intentionally retains unresolved operation identity. That is correct for financial and command safety, but it makes this pre-existing capability mismatch particularly consequential for the selected creation journey.

I have verified the deterministic schema contradiction, not executed a native launch or established its final persisted state in a running database.

**Required closure:** select one explicit compatibility policy before construction.

| Resolution                                                                                       | Committee assessment                                                                          |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| Preserve the wire schema but bound the current UI to the actual supported scripted opening input | Smallest safe E1 correction; requires explicit owner acceptance of the temporary restriction. |
| Correct the existing opening construction to support the full admitted prompt range              | Viable, but constitutes separately identified backend work and proof.                         |
| Preserve 24,000 and let recovery handle publication failure                                      | Unacceptable. Recovery does not repair deterministic invalid input.                           |

My preferred resolution for this bounded frontend evolution is the first, provided the restriction is documented honestly and does not truncate or rewrite submitted intent. The committee does not unilaterally select that product decision.

**Closure proof:**

- Exercise 6,000, 6,001, 24,000 and 24,001-character boundaries under the chosen policy.
- Verify that the compatibility path cannot admit an input known to be unpublishable.
- Preserve the exact submitted prompt and operation identity.
- Do not use a mocked ready receipt to prove the actual supported input range.

**Durable owners:** PHYSICAL §3.2, TARGET creation contract, canonical entry and client interaction contracts; later renewed capability adoption through FPC-D07/PX-D05.

### **PX-D01-AC-H02 | Cached successful reads can survive authoritative resource concealment**



HIGH

&#x20;Material read-authority gap



**Affected scope:** Now, Journal, historical fork, resource recovery, P3/P4.

The selected architecture correctly preserves owner-level suspension and retirement. However, an active authenticated owner is not equivalent to continued authorization for every previously observed resource.

The existing guarded transport distinguishes owner denial from ordinary domain-level failures. A resource-level 404 can therefore reach Query without retiring the complete authenticated owner.

Authorized GET succeeds

Story or checkpoint enters Query cache

Subsequent guarded read returns resource-level 404

**Preserved cache**

Old successful data

May still be available to the observer.

**New observation**

Resource unavailable

May mean absence or concealed access.

**Required rule:** previous successful data must not override a newer authoritative refusal concerning that resource.

**Direct source evidence:**

- [web-transport.ts:394–485](https://github.com/DenisSkulovic/offscreen-rpg/blob/67bd0236c134a76669433e56ec33cf6f9c845b43/apps/web/src/shared/api/web-transport.ts?utm_source=chatgpt.com#L394-L485) distinguishes owner change, owner denial, protocol failures and ordinary domain responses.
- [view.tsx:263–335](https://github.com/DenisSkulovic/offscreen-rpg/blob/67bd0236c134a76669433e56ec33cf6f9c845b43/apps/web/src/features/play/view.tsx?utm_source=chatgpt.com#L263-L335) enters full read recovery only when no story data exists. Otherwise, a failed refresh can coexist with the retained story.
- [history.tsx:180–211](https://github.com/DenisSkulovic/offscreen-rpg/blob/67bd0236c134a76669433e56ec33cf6f9c845b43/apps/web/src/features/play/history.tsx?utm_source=chatgpt.com#L180-L211) can render historical checkpoint data and fork controls independently of `historicalQuery.isError`.
- [read-error.ts:42–53](https://github.com/DenisSkulovic/offscreen-rpg/blob/67bd0236c134a76669433e56ec33cf6f9c845b43/apps/web/src/features/recovery/read-error.ts?utm_source=chatgpt.com#L42-L53) explicitly recognizes that resource unavailability can represent lack of access, rather than a temporary outage.

PHYSICAL §3.4 requires distinct unavailable/concealed and transient states, but does not sufficiently resolve the combination of previously successful cached data and a subsequent refusal. Preserving story identity, checkpoint identity and the current owner fence is necessary but not sufficient.

**Consequence:** the renewed composition could present a previously readable but now concealed resource, or continue offering a previously supported historical fork after the relevant checkpoint read has been refused.

This is not evidence that an unauthorized mutation succeeds, nor that the current product supports arbitrary resource-ownership transfer. Server mutation authority remains binding. The defect is the missing deterministic presentation and action-eligibility policy for a refused read.

**Required closure:** specify the precedence of authoritative refusal over cached presentation and command eligibility.

| Observation                                       | Required behavior                                                                                              |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Current authorized successful read                | Render the corresponding authorized resource.                                                                  |
| Temporary interruption                            | Apply existing owner-gate and permitted stale-read semantics.                                                  |
| Resource-level authoritative absence/concealment  | Suppress affected resource content and actionable controls.                                                    |
| Checkpoint refused, chronology remains authorized | Retain independently authorized chronology; suppress refused checkpoint-only information and fork eligibility. |
| Owner suspended or retired                        | Existing outer owner gate dominates all private presentation.                                                  |

Do not treat every transport error as deletion. Do not equate historical checkpoint refusal with revocation of the entire story. Do not introduce a second authorization manager.

**Closure proof:** begin with successfully cached data, then issue a correctly guarded resource-level refusal while retaining the same authenticated owner. Verify that refused content and controls cannot remain visible or initiate mutations. Include late earlier success, subsequent legitimate recovery, and a distinct transient failure case.

The existing snapshot write gate and owner boundary remain indispensable. The correction must not bypass either.

**Durable owners:** PHYSICAL §§3.1/3.4, canonical client state/server boundary and interaction contracts, affected Play/history query owners.

## **5. Nonblocking findings**

These findings must be preserved through planning and closure, but do not require individual corrective committee passes.

| ID            | Severity | Finding and disposition                                                                                                                                                                                                                                                                                                                                               |
| ------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PX-D01-AC-M01 | Medium   | **Failed launch acknowledgement.** PHYSICAL permits `Create another` after verified ready only. Distinguish conclusively settled failure from held or uncertain status and make the recovery/retention limitation explicit. Do not infer safety from a failure label alone. Owner: creation contract and PX-D05/PX-D06.                                               |
| PX-D01-AC-M02 | Medium   | **Checkpoint hash assurance.** The chronology projection does not supply an independently expected checkpoint hash. Schema validation establishes a well-formed hash, not independent equality with historical source authority. Preserve the actual server fork binding; avoid overstated cryptographic proof. Owner: PHYSICAL §3.4 and client interaction contract. |
| PX-D01-AC-M03 | Medium   | **Initial SSR versus mounted partial recovery.** The actual Stories page uses `Promise.all` for initial story/draft reads. An initial refusal can prevent either list from rendering. Test and describe that separately from a mounted Query observer's partial failure. No new read architecture required. Owner: collection route and P1/P3.                        |
| PX-D01-AC-M04 | Medium   | **Neutral Journal paint.** The new frame must prevent current scene palette changes from recoloring an open historical reader. Explicitly test the local neutral Journal roles against inherited CSS variables and shared leaves. Owner: PHYSICAL §3.3 and P2/P5.                                                                                                     |
| PX-D01-AC-M05 | Medium   | **Residual character assumptions.** The actual campaign offer UI contains copy asserting that the player's character's life has not ended. Replacing only the `Character and activities` heading is insufficient to remove every mandatory-character assumption from the selected surface. Owner: VISION, affected player copy, P1.                                   |
| PX-D01-AC-M06 | Medium   | **Route-level error lifetime.** Keying `PlayScene` by story does not itself prove that an enclosing error boundary cannot retain an earlier story's failure state. Include A-error → B navigation in route proof. Owner: Play route composition and P3.                                                                                                               |
| PX-D01-AC-M07 | Medium   | **Normative reading-route economy.** The dossier is considerably larger than normal guidance. Explicit supersession largely resolves authority, but the README and older SCOPE standing descriptions still direct readers through exploratory material. Shorten the mandatory path without destroying evidence. Owner: dossier custodian and canonical promotion.     |
| PX-D01-AC-L01 | Low      | **Undertaking progress descriptions.** Some workshop/next-milestone wording lags the author-defense checkpoint. Reconcile during the normal review-record update. Owner: Player Experience Undertaking overview.                                                                                                                                                      |
| PX-D01-AC-L02 | Low      | **Historical consultation provenance.** The original early consultation receipt remains unavailable according to the dossier register. Preserve its known limitation and provenance; do not imply that the later consultation independently reproduces it. Owner: dossier evidence archive.                                                                           |

M01 does not authorize clearing a still-ambiguous operation. M02 does not require adding a new public DTO field. M04 does not require historical appearance reconstruction.

## **6. Examination of the author's five consequential corrections**

The author identified five High findings during self-defense. I examined their proposed resolution independently.

| Author finding                                         | Independent disposition           |
| ------------------------------------------------------ | --------------------------------- |
| PX-SD-H01: campaign lifetime and retry admission       | Sound correction                  |
| PX-SD-H02: launch receipt and storage custody          | Core mechanism sound; H01 remains |
| PX-SD-H03: presentation and CSS isolation              | Sound correction                  |
| PX-SD-H04: history and fork identity                   | Core mechanism sound; H02 remains |
| PX-SD-H05: collection completeness and navigation cost | Sound correction                  |

These dispositions are architectural judgments. They do not claim implemented fixes.

### **6.1 Command ownership and lifetime**

The proposed separation between story-level command custody and offer-local interaction state is particularly important.

Current composition

**PlayScene**

Offer A

Frozen command A

Offer B

Previous command owner destroyed

Selected architecture

**PlayScene**

Frozen command A

Stable story-level custody

Offer A

Offer B

Only local offer state changes

Publication, offer replacement and command settlement are distinct events.

Moving the actual `useCampaignCommand` owner into `PlayScene` is preferable to preserving it through artificial component keys or introducing application-global operation state.

The synchronous attempt admission, frozen envelope, exact attempt release and post-await fencing are justified by the existing mutation implementation.

Keeping settings and preset saves independent is also appropriate. The repository does not establish a need for a new universal client-side mutex over unrelated operation types.

P4 must examine the actual parent composition. An isolated child test with a mocked command cannot establish that its parent preserves custody across offer replacement.

### **6.2 State authority**

| State                                         | Selected authority                          | Lifetime                    |
| --------------------------------------------- | ------------------------------------------- | --------------------------- |
| Current story and navigation mode             | URL                                         | Route/history               |
| Active authenticated owner                    | Existing owner fence                        | Owner incarnation           |
| Saved current scene                           | Query and W03 write gate                    | Authorized story            |
| Captured campaign command                     | Story controller                            | Mounted story instance      |
| Offer exploration and staged local selections | Offer-local UI                              | Exact offer                 |
| Launch recovery pointer                       | Existing owner-keyed session storage        | Existing retention boundary |
| Selected historical passage                   | Journal-local state                         | Story and owner             |
| New passage reading notice                    | Player frame                                | Mounted story               |
| Scene paint                                   | Resolved appearance and scoped presentation | Exact accepted passage      |

This division is economical and sufficiently cohesive, subject to the blocking corrections.

It avoids the common failure of making the UI state manager an additional owner of domain truth.

## **7. Presentation architecture and accessibility**

The selected integrated reading field is a legitimate architectural choice, not merely an aesthetic preference.

It allows the product to accommodate radically different narrative content while preserving a stable interaction language.

### **Presentation authority hierarchy**

1

**Published scene**

Authoritative prose, available choices and approved appearance

2

**Existing V1 resolver**

Validates and resolves the bounded presentation vocabulary

3

**Player-local paint adaptation**

Maps resolved roles onto actual surfaces and controls

4

**Accessibility override**

Maintains readability, focus, motion and no-art behavior

I support the selected constraints:

- No arbitrary model-authored CSS or production dependency on generated art.
- Exact choice-target binding rather than appearance inferred from choice labels.
- Safe opaque fallback when actual composited contrast cannot be established.
- No mandatory protagonist, avatar, inventory or spatial framework.
- Existing demo and legacy StoryFrame consumers remain compatible.
- Passage arrival does not automatically steal focus or forcibly reposition the reader.

The existing `story-frame.css` contains both contextual selectors and unqualified shared-leaf selectors. Some intention appearances also use inline semantic variables. Consequently, merely adding a new `.player-*` wrapper would not establish isolation.

The proposed explicit paint adapter, preservation of legacy defaults, and real-browser computed-style verification address this correctly at architectural resolution.

One crucial distinction remains: **the design specimen demonstrates potential visual composition, not the complete accessible behavior of the eventual React application.** The actual implementation must establish media fallback, keyboard behavior, forced colors and contrast on the rendered controls.

## **8. Parallel Design integration**

The frozen candidate is six commits ahead of the earlier physical investigation baseline `8d41a7d7`.

The inspected comparison contains dossier, committee, specimen and session-record changes for PX-D01, D06 and D08. It does not show intervening application-source or canonical-contract changes.

The relevant parallel boundaries remain separable.

Dashed connections indicate later integration, not current implemented dependencies or a mandatory sequential Design order.

| Neighbor | Committee seam disposition                                                             |
| -------- | -------------------------------------------------------------------------------------- |
| FPC-D04  | Campaign, publication and domain action authority remain outside PX-D01.               |
| FPC-D05  | No requirement to expose private Storyteller proposal, workbench or mission internals. |
| FPC-D06  | Durable execution state does not become a second public player-status authority.       |
| FPC-D07  | Owns later adoption of renewed player-facing contracts and actual distributed proof.   |
| FPC-D08  | Owns authenticated application edge, request trust and protocol behavior.              |
| FPC-D09  | Owns durable application operation admission, delivery and recovery semantics.         |

In particular, the [D09 convergence document](https://github.com/DenisSkulovic/offscreen-rpg/blob/67bd0236c134a76669433e56ec33cf6f9c845b43/work/designs/open/api-operation-admission-delivery/CONVERGENCE.md?utm_source=chatgpt.com) independently adopts conservative missing-status recovery and authoritative receipt correlation.

That is compatible with PX-D01's correction of the existing launch pointer. It does not establish that the legacy singleton pointer should become the future D09 operation abstraction.

No global counterpart approval barrier is justified. Later shared route and contract adoption must be coordinated at the actual integration boundary.

## **9. Design-for-change assessment**

I independently considered five future change scenarios.

| Future scenario                                                            | Expected architectural impact                                                             | Assessment                                                    |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| A story changes protagonist, perspective or historical era                 | Narrative and authorized choice projection change; route identity survives.               | Sound                                                         |
| A collection obtains authoritative recency and rich previews               | Collection projection and rendering change; no new story command owner.                   | Sound                                                         |
| Several durable operations become observable across stories                | Operation observation and recovery adapter evolve under D09/PX-D06.                       | Sound if the existing singleton remains explicitly temporary. |
| Presentation supports richer images, typography and scene-directed effects | Resolver and paint adaptation evolve; command and persistence authority remain unchanged. | Sound                                                         |
| Renewed backend changes receipt identity and publication projection        | D07 replaces the relevant compatible adapter and requalifies command/read behavior.       | Sound; requires actual semantic integration.                  |

The most valuable design-for-change decision is separating **what the player sees** from **what the player is authorized to do** and **what the system has durably accepted**.

The architectural boundaries survive these scenarios without speculative packages, generic operation registries or mandatory product modules.

### **Safe exclusions**

The following are legitimate successor work, not missing E1 functionality.

| Successor | Deferred capability                                        |
| --------- | ---------------------------------------------------------- |
| PX-D02    | Authoritative collection recognition, recency and previews |
| PX-D03    | Real Storyteller-authored presentation                     |
| PX-D04    | Deeper narrative reading and memory                        |
| PX-D05    | Expanded creation and creative direction                   |
| PX-D06    | Durable Storyteller presence and cross-route recovery      |
| FPC-D07   | Actual renewed distributed campaign adoption               |

The finite Player Experience Undertaking stopping boundary is credible. I find no reason to expand it into authoring, multiplayer, marketplace, complete game mechanics or a universal world-management system.

## **10. P1–P6 acceptance proof assessment**

P1

**Product coherence**

Sufficient direction; correct input capability

P2

**Independent composition**

Adequate bounded evidence strategy

P3

**Supported behavior**

Strengthen refusal and error lifetime proof

P4

**Safety**

Two blocking corrections required

P5

**Accessibility and resilience**

Adequate proposed discriminators

P6

**Handoff and closure**

Adequate, with existing qualification obligations

Assessment of proof design, not executed acceptance results. None of P1–P6 is certified passed.

The proof strategy is generally stronger than a conventional frontend redesign plan because it includes actual caller behavior, deferred responses, request identity, storage effects and browser-visible presentation.

The two High findings require additional discriminators within the existing proof structure. No P7 or additional committee type is necessary.

### **Evidence classification**

| Evidence                                      | Actual standing                                                                  |
| --------------------------------------------- | -------------------------------------------------------------------------------- |
| Earlier standalone browser experiment         | Receipt reports 104 passed assertions.                                           |
| Constrained refinement experiment             | Receipt reports 107 passed assertions.                                           |
| Independent creative consultation             | Advisory product and visual evidence.                                            |
| Source census                                 | Recorded lexical evidence: 293 web paths, 122 matching paths, 24 anchored blobs. |
| Independent committee inspection              | Source and architectural reasoning at the frozen SHA.                            |
| Actual renewed React implementation           | Not implemented or qualified by this review.                                     |
| P1–P6 acceptance                              | Proposed, not executed.                                                          |
| Next.js E1 native C2                          | Existing open qualification obligation.                                          |
| Real distributed campaign and paid generation | Outside this review's authorization and evidence.                                |

The assertion receipts are separate experiments. They must not be aggregated into a claim of 211 passed implementation tests.

I did not independently rerun Chromium, execute repository tests or perform native qualification.

### **C2 preservation**

The accepted Next.js source foundation does not establish full native browser qualification.

In particular, the existing C2 obligation cannot be discharged through visual tests, mocked owner gates or observing that private React components disappear.

Preserve its existing canonical qualification owner and activation conditions. PX-D01 must not introduce new leakage paths or weaken the accepted architecture while that obligation remains open.

## **11. Submission quality**

The dossier is substantial and contains enough explicit ownership to make a focused corrective review practicable.

The appropriate normative reading route is:

1

**README.md**

Identity, standing and entry

2

**TARGET.md**

Selected product composition

3

**PHYSICAL.md**

Authoritative physical and lifetime design

4

**SCOPE.md**

Delivery boundary and stopping rule

5

**DEFENSE.md**

Author objections and proof dispositions

Supporting evidence: VISION, HORIZON, SOURCE-CENSUS, consultation, specimens and their receipts. Superseded HOME, PRODUCT and EMBODIMENT decisions remain historical context.

The dossier's size is a maintainability concern, not independently a blocking finding.

Splitting the current evolution into several separate Designs solely to satisfy document-size guidance would distribute the very command, navigation and presentation relationships that require joint reasoning.

I recommend preserving the cohesive design and improving the distinction between normative contracts and retained investigation.

## **12. Required corrective delivery**

The next authoring pass should be narrowly scoped.

| Finding | Required author decision                                                                                                       | Primary document         |
| ------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| H01     | Decide and defend the actual supported legacy launch input boundary, including the owner-visible trade-off.                    | PHYSICAL §3.2 and TARGET |
| H02     | Establish deterministic precedence of resource refusal over cached content and action eligibility, including late completions. | PHYSICAL §§3.1/3.4       |
| Both    | Extend existing P1/P3/P4 discriminators and record closure evidence.                                                           | DEFENSE and proof matrix |

The corrected candidate should then receive an impact-based independent review of these two findings and any material consequences introduced by their corrections.

There is no justification to reopen the visual workshop, select a different frontend framework, redesign unrelated operation protocols or commission another full architecture investigation.

## **13. Durable disposition and review receipt**

Repository: DenisSkulovic/offscreen-rpg\
Integration branch: main\
Frozen candidate:\
67bd0236c134a76669433e56ec33cf6f9c845b43\
\
Design: PX-D01 E1\
Review: Independent architecture committee, Pass 01\
Verdict: REVISE AND RE-DEFEND\
Critical: 0\
High: 2\
Medium: 7\
Low: 2\
\
Owner ratification: NOT AUTHORIZED\
Construction: NOT COMMISSIONED\
Native qualification: NOT PERFORMED\
Repository mutation: NONE

**Proposed receipt destination:**

`work/designs/open/player-experience-renewal/committee/pass-01.md`

The authorized custodian should persist the complete verdict unchanged, preserve the nonblocking findings under their affected durable owners, and reconcile the existing delivery register.

### **Review limitations**

This review used read-only access to the frozen repository source and documentation. I inspected the principal selected contracts, relevant source and consumer paths, professional guidance, parallel Design convergence records and retained specimen receipts. I did not independently exhaustively read every lexical census match, every historical exploration file or the entire transitive dependency graph. Some retained specimen and consultation material was examined selectively rather than rerendered.

The two blocking findings are grounded in directly inspected source and do not depend on those unexecuted experiments. The review establishes neither their native runtime manifestation in every failure scenario nor exhaustive absence of other implementation defects.

No repository files, canonical contracts, branches or runtime resources were changed.

## **Final committee judgment**

The architecture deserves to survive this review.

The selected composition, state ownership, frontend economics, separation from First Playable Campaign and finite product boundary are all substantially justified.

The remaining problems are not problems of artistic direction or architectural ambition. They are two correctness gaps at the boundary between the proposed frontend and the actual existing application.

**Correct those two boundaries. Retain the architecture. Then return for focused independent defense.**