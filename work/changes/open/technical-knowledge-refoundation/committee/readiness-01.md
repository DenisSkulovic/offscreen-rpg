# Independent implementation-readiness review | E4 | pass 01

**Verdict:** 01–09 READY; 10 PLANNER-BLOCKED (H01); 11 READY (dependency-gated). Reviewed `8254aaa166ccfba6b76afb1eabaa4346fd2a0057`, 2026-11-29. Zero Critical, one High and two Medium findings. Owner ratification, guard results and commission remain separate. Original delivered independent review follows; trailing whitespace normalized.

````text
Independent implementation-readiness review | Technical Knowledge Refoundation E4
Repository: DenisSkulovic/offscreen-rpg
Review date: 29 November 2026
Integration and planning branch: main
Candidate: 8254aaa166ccfba6b76afb1eabaa4346fd2a0057
1. Review baseline
Repository identity verified

Remote main HEAD matches candidate

Read-only review boundary established


Candidate commitplan(docs): prepare E4 technical knowledge refoundation changes

The remote repository confirms the supplied SHA as current main HEAD. The review is therefore against the intended integration candidate, not a stale planning snapshot.

The current AGENTS.md and CHATGPT.md establish the governing principles:
- Only Critical and High findings block materially affected scope.
- Independently ready Changes must not be held behind unrelated blockers.
- Planning readiness, owner ratification, commission, implementation and joint acceptance are distinct gates.
- Unrun implementation checks must not be represented as passed.
- D1–D4 and the accepted documentation architecture are not being reopened.
2. Independent structural inventory
Canonical technical articles61/61
Actual Git tree matched
Frozen article blob drift0
All 61 match candidate main
Heading identities in evidence798

Missing named task source paths0



Canonical disposition




41 replacements

3 no-ops

17 protected


The repository census agrees with the shared source map and the persisted preflight evidence.

I also independently counted the actual task headings across all eleven TASKS.md files:
PWR-E4-01


4

PWR-E4-02


4

PWR-E4-03


4

PWR-E4-04


5

PWR-E4-05


3

PWR-E4-06


5

PWR-E4-07


5

PWR-E4-08


5

PWR-E4-09


2

PWR-E4-10


3

PWR-E4-11


4


Authoring assignments

40

Cutover assignments

4


The decomposition is structurally sound. There is no artificial dependency chain between the ten authoring Changes, and none exceeds the repository's seven-task default. Exclusive per-article staging paths and a serialized canonical cutover are appropriate for this evolution.

These checks establish inventory correctness and the existence of named source paths. They do not, by themselves, establish the sufficiency of the semantic mappings or the correctness of every source claim.
3. Implementation-readiness verdicts
Batch verdict
PARTIALLY READY
9
Ready authoring Changes
1
Planner-blocked Change
1
Dependency-gated cutover


Critical findings

0

High findings

1

Medium findings

2

Design reopening required

No


All verdicts below are bound to 8254aaa166ccfba6b76afb1eabaa4346fd2a0057.
Change	Tasks	Verdict
01 Engine authority and lifecycle	4	READY
02 Mechanics and chronology	4	READY
03 Storyteller execution	4	READY
04 Library, recall and cost	5	READY
05 Client architecture	3	READY
06 Presentation and accessibility	5	READY
07 Staff and trust	5	READY
08 Application observability	5	READY
09 Chamber and experiments	2	READY
10 Platform boundaries	3	PLANNER-BLOCKED
11 Canonical cutover	4	DEPENDENCY-GATED

READY here means sufficiently specified for the bounded documentation authoring assignment, subject to the existing authority and dispatch gates. It does not establish that the future rewritten articles are semantically correct.

37 of the 40 authoring tasks can proceed without waiting for the blocking correction.
4. Semantic conservation assessment
4.1 Section-level mapping
The principal planning question is whether the planner has actually determined what must survive or merely delegated semantic investigation to the implementation agents.

The candidate passes this distinction in its general approach.

The shared conservation policy and article-specific maps establish an unusually conservative transformation:
Frozen original article

Exact blob, original section boundaries, heading identities, existing claims and authority


Planner-selected transformation

Preserve every material claim and its authority. Apply only explicitly authorized semantic corrections.


One exclusively owned staged article

Same governing destination, same headings, no discretionary transfer or deletion


Independent joint acceptance

Original-to-final semantic comparison, graph conservation and reader journeys


A separate database of every sentence is not necessary when all original material claims remain explicitly binding, their destinations remain unchanged, and exceptions are narrowly identified.

This is appropriate for D1–D4. It would not be sufficient for a destructive consolidation involving discretionary deletions or authority transfers.

The indexed authority classification must nevertheless be treated as diagnostic metadata. An article classified as selected technical authority can contain historical realization evidence, proposed extensions and unimplemented acceptance requirements. Its heading-level classification does not promote all those statements.
4.2 Heading and dependency conservation
Replacement article headings546
543 authoring + 3 index

Protected and no-op headings252
Preserved by byte identity

Binding dependency occurrences42/42
Verified against original rows

Inbound dependency rows298
Captured in owner preflight


I independently compared all 42 binding dependency records with their original article rows. Relations, destination anchors and rationales match. There were no mismatches in that comparison.

The three elements of identity are particularly important:
- The governing source and destination anchors.
- The actual relationship and rationale, not merely the existence of a hyperlink.
- The occurrence multiplicity, including repeated relationships.
The proposed acceptance correctly preserves all three.

The 298 inbound rows are persisted preflight evidence. I did not independently regenerate the entire wiki graph.
5. Individual Change assessment
PWR-E4-01 · Engine authority and lifecycle
READY
The packet preserves the distinction between mechanical authority, operation admission, lifecycle compatibility and actual source realization.

The original engine architecture and lifecycle articles remain governing owners. The packet does not authorize another engine extraction, migration or capability selection.
Review dimension	Assessment
Authority and state transitions	Conserved
Historical architecture evidence	Retained with scope
Fork and lifecycle semantics	Retained
Concurrency and failure behavior	Conserved
Write ownership	Four exclusive drafts

The existing unratified-canonical diagnostic in the concurrency article is addressed as an authority-label problem, not by falsely ratifying the underlying proposal.

No blocking finding.
PWR-E4-02 · Mechanics, chronology and simulation
READY
The mechanics, chronology, calendar and tick owners remain distinct.

The conservation instructions preserve numerical bounds, deterministic mechanics, exact chronological interpretation and the difference between selected rules and future capabilities. They do not invite the author to simplify a mechanical guarantee into a narrative convention.

The original chronology dependency occurrences are present in the frozen map.

The packet does not grant Storyteller authority over deterministic game state.

No blocking finding.
PWR-E4-03 · Storyteller execution and publication
READY
The planner-selected Agent Core correction is justified.

Actual source at the candidate includes:
export { executeMission, type ExecutionBindings }
  from './runtime/execute.js';


Source: packages/ai/agent-core/src/workflow.ts.

The original assertion of Agent Core absence must therefore not survive as a current fact. Equally, its existence does not establish production Storyteller migration.

The packet maintains the necessary boundaries:
Existing source or evidence	Does not establish
Generic Agent Core package	Migrated production Storyteller
Writer mission rounds	Published game scenes
Persisted provider response	Current publication authorization
Durable replay	Permission to resend uncertain paid attempts
Synthetic native qualification	Production adoption

The two historical generation/publication test references under the removed Application package receive scoped provenance treatment rather than fabricated current source paths.

No blocking finding.
PWR-E4-04 · Library, recall, settings and cost
READY
The PD02 provenance handling is correct.

The original context-selection-and-recall article, line 149 explicitly identifies the transfer from the former product continuity page.
PD02 ownership conservationProduct: Knowledge and perspective / Context and cost
 Technical implementation explanation
Context selection and recall

storyteller-facing-memory-tools

Optional provider-gated recall, evidence verification and recorded provenance


Separate technical owner
Request context and cost

Operation budgets, reservation, settlement, limits and unknown liability


The packet preserves this distinction. Ordinary one-shot execution does not acquire memory exploration tools.

It also explicitly conserves numerical and financial boundaries, including the scoped WR10 limits of 64 KiB request body and 32 KiB serialized wire/result, fake-provider evidence, single-use preparation and uncertainty treatment.

One nonblocking provenance precision finding, M01 below.
PWR-E4-05 · Frontend architecture and interaction
READY
All fifteen original F1–F15 acceptance heading identities remain covered.

The selected frontend architecture retains TanStack Query, server/client ownership, cache and command behavior, transport, error handling, forms, security and diagnostics.

The packet explicitly prevents accidental adoption of the concurrent Next.js Foundation Design.

This is the correct distinction between an accepted engineering obligation and a later proposed implementation mechanism.

No blocking finding.
PWR-E4-06 · Presentation, accessibility and POC
READY
The E3 X1 supersession is correctly scoped against the ratified E3 target.
Obligation	E4 treatment
Permanently literal book silhouette	Superseded by X1
Original bounded Living Book POC	Preserved
POC-specific geometry and navigation	Preserved within POC scope
Semantic presentation principles	Preserved
F1–F15	Preserved
Accessibility obligations	Preserved
Human and browser qualification	Not promoted

The original POC retains its concrete acceptance boundaries, including viewport and zoom ranges, text limits, navigation, choices, focus behavior and human verification requirements.

The packet correctly forbids both undesirable interpretations: treating the historical book implementation as a permanent requirement for every world, or treating X1 as permission to erase the POC's existing guarantees.

No blocking finding.
PWR-E4-07 · Administration, trust and spending
READY
Authorization, investigation, administrative command execution, trust and financial authority are kept distinct.

The privacy lifecycle correction is properly grounded in the actual backlog owner. Historical rights-matrix evidence remains historical, while the current mandatory reactivation obligation is correctly retained.

The two narrow no-ops are justified:
No-op owner	Reason
identities-and-access.md	Selected/observed boundaries already appropriately separated
spending-and-entitlements.md	Entitlement, funding, recipe, dispatch and accounting already distinct

Actual terminal authentication source confirms the five-minute pairing TTL and seven-day token TTL. No editorial replacement is needed to change those facts.

No blocking finding.
PWR-E4-08 · Application observability and evidence
READY
The principal risk is evidence inflation. The candidate appropriately distinguishes durable game evidence from telemetry, selected future forensic architecture from existing persistence, and native infrastructure qualification from production application instrumentation.

The proposed correction to the original blanket no-checkpoint statement is justified: scene checkpoint storage and reconstruction now exist within bounded source scope.

That does not establish:
- Universal committed-transition forensic capture.
- General player replay.
- Ratified retention policy.
- Complete application OpenTelemetry coverage.
- Production operational qualification.
The article-level negatives preserve these distinctions.

No blocking finding.
PWR-E4-09 · Chamber and experiment semantics
READY
The original C01–C16 acceptance contract remains in its governing article. Laboratory experiments, scripted proofs, connected evidence and paid-provider evidence remain different proof tiers.

The source route correction is justified by the actual createLabApp composition in tools/api-lab, which imports and installs the Chamber controllers. The sandbox guard remains an explicit authority boundary.

The packet does not normalize laboratory operations into ordinary player API behavior.

No blocking finding.
PWR-E4-10 · Product-facing platform boundaries
PLANNER-BLOCKED
The general boundary is coherent. The notifications no-op is also justified: internal committed-view invalidation already has a distinct owner from proposed external delivery and unratified Web Push.

However, T01 contains a material omission in the authorized persistence correction.

See H01 below.
PWR-E4-11 · Canonical cutover and joint acceptance
READY · DEPENDENCY-GATED
The packet's own design is implementable. Its publication tasks necessarily wait for all ten construction lanes and the correction of H01.

It establishes appropriate ownership for the shared preparation step, technical index, full publication, seven external README repairs, staging retirement and final acceptance.

The pre-publication proof uses actual repository discovery and parser mechanisms rather than an invented parallel wiki scanner.

The negative case for foreign staging content is appropriately discriminating. A correct count alone cannot satisfy it.

One nonblocking proof-strengthening finding, M02 below.
6. Consolidated findings
E4-IR-H01 · Incomplete scope of the v2 fork realization correction
HIGH
PWR-E4-10 / T01
Affected article: docs/technical/platform/data-and-persistence.md

The T01 source map authorizes correction of universal v2 refusal in two sections only:
Original location	Existing stale refusal	Covered?
#story-snapshot-and-chronology, L183	v2 fork still refused until later Change	No
#scene-checkpoint-v2-storage, L205	Non-v1 checkpoint refused	Yes
#mutable-field-inventory, L221	v2 object refused	Yes

The first occurrence is material. It sits inside the governing checkpoint completeness explanation and remains outside the narrowly authorized semantic correction.

Original article, lines 179–186.

Actual forks.ts and fork-v2-reconstruct.ts contain guarded v2 reconstruction rather than universal rejection.
Actual source boundary
Historical v2 checkpoint

Prepared reconstruction

Exact source identity, authorized owner, child identity, settings and representable state

Valid

Guarded reconstruction and matching post-state



Invalid

Refuse unsupported or mismatched reconstruction





Why this blocks: following the packet literally could produce an article containing contradictory current technical instructions. Alternatively, the author must exceed the explicitly bounded narrow-edit scope to resolve the contradiction.

Neither is acceptable.

Required correction:
1. Expand the authorized realization correction in T01 and its SOURCE-MAP to include #story-snapshot-and-chronology, specifically the final sentence of original line 183.
2. Preserve the selected future completeness requirement, v1 historical behavior, existing storage limits, publication fence and original evidence.
3. Align all three locations with the same guarded v2 reconstruction boundary already selected by the planner.
4. Explicitly distinguish source-observed reconstruction from broader native, release or arbitrary active-work qualification.
5. Include a targeted acceptance assertion that no universal current v2 refusal remains in these three locations.
Relevant actual source: forks.ts and fork-v2-reconstruct.ts.

This is a packet correction. It does not require reopening D1–D4 or redesigning historical forks.
E4-IR-M01 · Freeze the exact WR10 historical destination
MEDIUM · NONBLOCKING
Scope: PWR-E4-04, request-context-and-cost.

The packet directs the author to replace the broken WR10 open-packet link with an immutable archived reference but does not provide the complete replacement URL in that instruction.

I located the archived packet in the actual candidate tree:

WR10 Private Writer Round Protocol.

Freeze that exact destination in the source map rather than spending implementation-agent context on rediscovering it.

No separate review cycle warranted.
E4-IR-M02 · Strengthen exact cutover proof
MEDIUM · NONBLOCKING
Scope: PWR-E4-11, joint proof.

Two small improvements would make existing acceptance requirements more mechanically discriminating:
Current check	Improvement
Heading ID sequence	Compare original parser tuples of heading ID, text and depth
git diff --check on clean committed candidate	Also compare the committed E4 delta against reconciled main

Different heading text or depth can produce the same slug. The conservation policy already requires original heading identity and structure, so the stronger comparison directly implements an existing obligation.

Similarly, an ordinary working-tree diff check on a clean committed candidate may be vacuous. Use the actual commit range for final whitespace validation.

No new guard, package or validation framework is justified.
7. Concurrent engineering reconciliation
The frozen article baseline remains valid for planning. All 61 original technical article blob identities match the candidate.

However, the concurrent branch observations must not be mistaken for permanently frozen integration standing.
Concurrent work	E4 disposition
API Foundation	Preserve independent Design authority
Worker Runtime	Refresh observed branch and qualification standing
Database Foundation	Preserve its separately owned contracts
Next.js Foundation	Do not prematurely adopt
Agent Engineering Harness	Outside E4 implementation scope
Accepted Agent Core and Durable Execution	Preserve exact bounded standing

I independently resolved the Worker Runtime branch at:

f81341694dc7412d42facf3df28073eb7bb3eafc

This is newer than the persisted preflight observation.

Database Foundation remained at:

fddd6f5e166e9437a266e54f0fa71878a292270b

The comparison from the frozen source baseline to the candidate identified ten intervening commits. The changes outside work/ concern .agents/HARNESS.md, not the technical articles or runtime source.

The existing L01 reconciliation obligation is sufficient. There is no reason to stop disjoint authoring work because another engineering evolution advanced.
8. Diagnostic baseline and cutover qualification
Captured preflight
Wiki errors69


Wiki warnings3


Content warnings21


Strict checker diagnostic lines68



These are the persisted owner-operated baseline results, not newly executed reviewer results.

Four existing broken-path errors in replacement articles fall directly within E4 correction scope:
Article	Original line
Persistence	181
Security and trust	78
Security and trust	105
Request context and cost	242

The packet appropriately requires identity-based diagnostic comparison, rather than simply comparing error counts.

Existing unrelated documentation debt does not block E4. New regressions, displaced governing claims or false authority promotion do.
Cutover proof assessment
Obligation	Planning assessment	Actual execution
Exact 42-file staging manifest	Sufficient	NOT RUN
Populated staging discovery exclusion	Sufficient	NOT RUN
Foreign file and symlink refusal	Sufficient	NOT RUN
Exact 41 canonical replacements	Sufficient	NOT RUN
Three byte-identical no-ops	Sufficient	NOT RUN
Seventeen protected owners	Sufficient	NOT RUN
Seven external README repairs, 17 substitutions	Anchors verified	NOT RUN
Binding dependency conservation	Sufficient	NOT RUN
Diagnostic identity reconciliation	Sufficient	NOT RUN
Seven semantic reader journeys	Sufficient	NOT RUN

The seven external README files contain the specified old replacement substrings, each with exactly one occurrence. This supports the proposed bounded mechanical edits.

Final qualification must still inspect the actual rewritten content. A green parser, valid links and unchanged heading counts are insufficient substitutes for semantic acceptance.
9. Commissionable execution topology
Authority and shared preparation
Record ratification, READY verdicts, actual plan guards and commission

01 · Engine
Ready

02 · Mechanics
Ready

03 · Storyteller
Ready

04 · Library
Ready

05 · Client
Ready

06 · Presentation
Ready

07 · Staff
Ready

08 · Evidence
Ready

09 · Chamber
Ready


10 · Platform
Resolve H01, then author independently

Serialized source joins
Exclusive draft paths and custodian integration

11 · Canonical cutover
Exact inventory, publication, semantic acceptance, owner acceptance

The ten authoring Changes are logical independent lanes. That does not imply launching ten expensive concurrent coding sessions.

I recommend using three or four active Change parents, each delegating one bounded article task at a time. The integration custodian serializes joins and retains exclusive control of shared staging and lifecycle artifacts.

There is no need for children to reread the entire preflight JSON, all eleven packets or all 61 technical articles.
10. Review completeness and evidence limits
Readiness dimension	Result
G0 · Repository and baseline	PASS
G1 · Source and realization grounding	FAIL, localized H01
G2 · Defended decisions and compatibility	PASS
G3 · Bounded task specifications	PASS except affected T01
G4 · First dispatch and parent custody	PASS
G5 · Concurrency and dependencies	PASS
G6 · Assigned proof boundaries	PASS with nonblocking M02
G7 · Closure and execution economy	PASS

I inspected the eleven packet structures, their actual task cards, article-specific maps, proof contracts, defended Design and persisted preflight. I retrieved the replacement article originals and examined relevant governing passages, source identities, named corrections and selected implementation symbols.

Limitation: this is not an exhaustive line-by-line audit of every runtime file named in the packets, nor an independently executed local full-checkout qualification. My positive verdicts rely on the conservative no-semantic-deletion contract, verified article identities, examined material boundaries and mandatory final semantic comparison. They must not be represented as proof that future authored articles already satisfy those requirements.

No repository mutation, implementation, provider call, browser test, build, deployment or live operation was performed.

11. Final committee disposition
Independent implementation-readiness decision
READY in independently commissionable scope

PWR-E4-01–09

READY

PWR-E4-10

BLOCKED · H01

PWR-E4-11

DEPENDENCY-GATED


Reviewed candidate8254aaa166ccfba6b76afb1eabaa4346fd2a0057
Owner ratification and commission remain separate outstanding authority gates. Review delivered; repository persistence not performed.
Required next step: one focused corrective planning pass resolving H01, incorporating M01 and M02 opportunistically, and refreshing concurrent standing. Persist the independent verdict and record explicit owner ratification separately.

The subsequent re-review should be limited to the H01 correction, changed affected packet sections and their downstream cutover implications.

Do not repeat the complete eleven-Change review. Do not reopen the E4 Design. Do not delay the nine unaffected authoring lanes solely because of the persistence correction.
````
