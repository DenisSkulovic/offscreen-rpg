# Independent design committee | E4 | pass 01

**Verdict:** DEFENDED. D1–D4, reviewed `7bd3326f862c211745a5853efc1ff7bd1ae1ad96`, 2026-11-29. Zero Critical/High findings. M01 (E2 PD02 recall transfer) and L01 (integration provenance) remain nonblocking planning dispositions. Owner ratification and implementation readiness remain separate. This is the delivered independent review, imported by the custodian; not a new reviewer verdict.

## Delivered review (plain-text export; trailing whitespace normalized)

```text
Independent design review: Technical Knowledge Refoundation E4
Repository: DenisSkulovic/offscreen-rpg
Integration branch: main
Verified review candidate: 7bd3326f862c211745a5853efc1ff7bd1ae1ad96
Review date: 29 November 2026
Review authority: Independent, read-only, design-level review.
1. Candidate and scope verification
Current remote main resolved
Full commit SHA verified

Applicable repository instructions retrieved
AGENTS.md, CHATGPT.md and governing workflow standards

All four E4 design documents retrieved
README, TARGET, SOURCE-LANDSCAPE, ACCEPTANCE

Independent recursive tree inventory
5,194 entries; non-truncated

Technical article census
61 of 61 paths matched; no omissions or duplicates


I independently compared the candidate against the dossier's declared baseline, 191028caebb021807ebcbdc05e802df94fcc2070.

Main has advanced by four commits. The intervening changes concern E4 activation, API Foundation design development, agent-engineering-harness design development and design catalog maintenance. There are no intervening canonical technical article or runtime source modifications in that comparison.

Consequently, the older source baseline does not itself invalidate the E4 proposal. The concurrent design developments remain relevant to its custody and reconciliation requirements.

Sources: AGENTS.md · Candidate dossier · Baseline comparison
2. Independent verification of the 61-article classification
61/61
Canonical technical files accounted for

25

11

7

17




Fresh recomposition

25
41.0%


Focused recomposition or justified no-op

11
18.0%


Narrow reconciliation

7
11.5%


Protected engineering foundations

17
27.9%


Technical index

1
1.6%


Missing paths0

Invented paths0

Duplicate paths0



The census was verified by extracting the proposed paths from SOURCE-LANDSCAPE.md and comparing them programmatically with the recursive Git tree. This establishes path identity, not merely matching totals.

The classification is also structurally sensible:
Domain	Articles	Treatment
Engine	8	Recompose
Storyteller	9	Recompose
Client	8	Recompose
Administration	4	Focused
Application observability	5	Focused
Lab and experiments	2	Focused
Product-facing platform	7	Narrow
Engineering foundations	17	Protected
Technical index	1	Reconstruct
Total	61

Importantly, the scope is not a mandate to rewrite 61 files. It is an inventory of 61 ownership dispositions, with substantial editorial work concentrated in the prototype-era knowledge.
3. Independent verdict on D1–D4
Decision	Verdict	Assessment
D1 · Authority follows meaning	DEFENDED	Correct separation of selected guarantees, implementation and evidence.
D2 · Knowledge partition	DEFENDED	Coherent ownership boundaries; one provenance clarification required during planning.
D3 · Scope and concurrent custody	DEFENDED	Protects independent engineering developments without freezing the repository.
D4 · Staged authoring and cutover	DEFENDED	Reuses the accepted architecture with appropriate isolation and integration safeguards.

D1. Authority follows meaning
The fundamental editorial decision is sound. A technical wiki organized around implementation history will become increasingly misleading as the prototype is replaced.

I independently confirmed two of the dossier's important motivating discrepancies:
Existing documentation claim	Actual inspected source
Agent Core package is absent	packages/ai/agent-core/src/workflow.ts exports executeMission and ExecutionBindings.
Temporal Runtime source exists only on its implementation branch	Its package, native host export and pinned dependencies exist on main.

Sources: Storyteller controller · Agent Core source · Package organization · Temporal Runtime source

These are substantive examples of knowledge drift, not merely unattractive prose.

The preservation of D-0001 is also correctly framed. The selected engine architecture remains a dated selected working target with explicit reconsideration criteria. E4 neither revokes that decision nor converts it into an eternal obligation to retain the existing implementation.

D1 passes.
D2. Technical knowledge ownership
The partition is organized around meaningful responsibilities rather than directories, deployment units or historical projects.
Conceptual knowledge ownership, not a proposed service topology.
The most important ownership boundaries survived examination:
Potential collision	Correct governing distinction
Storyteller vs Game Authority	Creative proposal vs admitted consequence
Library vs recall	Authoritative source identity vs derived discovery
Recall vs cost	Source eligibility vs bounded request construction
Storyteller vs Agent Core	Product-specific creative responsibility vs reusable mission execution
Agent Core vs Worker	Mission behavior vs host composition and lifecycle
Client vs API	Interaction semantics vs transport and admission
Application observability vs native infrastructure	Business evidence vs operational instrumentation

The actual context-and-memory article explicitly declares itself a navigation hub rather than an independent specification. E4 correctly retains that distinction.

Likewise, the inspected API entrypoint composes Story Engine, database, authentication, cache and document storage. Nothing in the source warrants rewriting it as though it were already a thin Temporal admission server.

D2 passes, with M01 below.
4. E2 and E3 semantic conservation
This is one of the highest-risk parts of an otherwise documentation-only evolution. The risk is not breaking compilation. It is accidentally redefining a system that future implementation agents will treat as authoritative.
Inherited guarantee	Review result
Optional mechanics and world neutrality	Preserved
Fictional time requires accepted execution	Preserved
Absence does not grant consent	Preserved
Historical forks retain exact source and semantic identity	Preserved
Derived retrieval does not become truth	Preserved
Private work does not become published canon	Preserved
Unknown provider usage is not zero	Preserved
X1 presentation supersession	Correctly scoped
X2 creative quality without new operational rights	Preserved
F1–F15 frontend engineering contract	Explicitly retained
Living Book POC-specific acceptance	Explicitly retained

Binding chronology dependencies
I verified the actual dependency rows in chronology-and-activities.md.

The two product-facing E2 edges remain present:
Permission to advance
Technical chronology
constrained-by
Pace
Product time and autonomy

Decisions with deadlines
Technical chronology
constrained-by
First playable scope
Product time and autonomy

The same article additionally contains a binding dependency from failure, pause and delivery to spending-window admission. That occurrence must also survive. The design's requirement to conserve every binding occurrence covers it adequately.
E3 presentation policy
The ratified E3 target explicitly supersedes the permanent literal-book product constraint.

It does not supersede the bounded Living Book POC technical contract or the selected frontend architecture.

E4 correctly distinguishes these three things:
Contract	Standing after E4
Permanent physical-book product silhouette	Superseded by X1
Living Book POC geometry and specific tests	Retained within POC scope
F1–F15 frontend engineering requirements	Selected until separately superseded

This distinction is confirmed by the current client architecture and Living Book POC contracts.

No material product-to-technical contradiction was identified within the selected E4 design.
5. Concurrent engineering and foundation preservation
Both concurrent implementation branch heads were independently resolved:
Workstream	Verified standing	E4 disposition
Agent Core	Accepted initial foundation	Protect
Durable Execution	Accepted bounded native E1	Protect
Observability	Accepted bounded dev E2	Protect
Worker Runtime	Selected E1; separate implementation	Protect
Database Foundation	Separate active implementation	Protect
API Foundation	Open architecture investigation	Do not promote
Agent engineering harness	Open redesign investigation	Do not modify

Verified concurrent branch revisions
implementation/worker-runtime

6d6fafcdbb7c3fe80f9bd0da320546ddf230b437

implementation/database-foundation

fddd6f5e166e9437a266e54f0fa71878a292270b

These match the branch observations in the E4 dossier. They do not establish local worktree state or successful implementation qualification.

I also inspected the current canonical Agent Core, Worker, Durable Execution, database infrastructure and native observability owners. Their selected contracts and distinct proof limitations justify their protected classification.

In particular:
- Agent Core package acceptance is not production Storyteller adoption.
- Native Temporal qualification does not establish arbitrary external-effect idempotence, hard-crash recovery or release certification.
- Worker Runtime's selected synthetic workload does not authorize paid inference or public API exposure.
- Database source extraction does not establish migration, backup, failover or occupied-maintenance qualification.
- Observability E2's accepted dev scope does not upgrade release or historical E1 assurance.
D3 assessment
The design correctly uses a moving integration baseline, rather than demanding that protected files remain identical to an increasingly obsolete starting revision.

The three-way comparison of frozen claims, current claims and target claims is sufficient at design level. It avoids two equally undesirable outcomes: overwriting recent engineering decisions, or halting documentation development until every engineering project has finished.

Sources: Agent Core · Worker · Durable Execution · Database · API design

D3 passes.
6. Authoring architecture and cutover
D4 is consistent with the accepted E1 wiki architecture and subsequent E3 realization.
Frozen semantic and source map
Planner-owned

Engine
Exclusive drafts

Storyteller
Exclusive drafts

Client
Exclusive drafts

Staff
Exclusive drafts

Evidence
Exclusive drafts

Platform
Exclusive drafts



Serialized integration
Exact staging inventory and custody

Single canonical cutover
Concurrent reconciliation and dependent repairs

Joint acceptance
Exact integrated revision, then main

Illustrative ownership lanes. Final Change count and dependencies remain planner-owned.The design provides the necessary protections: exclusive draft paths, no parallel canonical writes, a single staging custodian, frozen semantic destinations, exact inventory equality, foreign-file refusal, serialized joins and no incomplete canonical slice published to main.

The existing wiki tooling's path classification is consistent with this approach. I inspected its source, but did not execute a populated-staging retrieval test. That remains an explicit packet preparation and acceptance obligation.

D4 passes.
7. Acceptance quality
The proposed acceptance is sufficiently discriminating for design approval. It goes considerably beyond checking Markdown syntax or searching for expected keywords.
Adversarial failure	Rejected by proposed acceptance
Generated prose commits mechanical truth	Yes
Historical fork uses current parent state	Yes
Search result becomes authoritative evidence	Yes
Unknown charge becomes zero	Yes
SSE notification becomes committed state	Yes
Staff description becomes a permission grant	Yes
Synthetic execution becomes production certification	Yes
New engineering contract is overwritten	Yes
Foreign staging file is removed	Yes
Valid link points to the wrong authority	Yes

The final case is particularly important. A documentation migration can have perfect link integrity and still be semantically wrong.

I support the distinction between authoring Change completion and joint semantic acceptance. Individual articles may be successfully constructed without certifying the complete reconstructed knowledge slice.
8. Findings
Critical0


High0


Medium1


Low1



E4-DR-M01 · Imprecise transferred context/cost provenance
MEDIUM · Nonblocking
Location: TARGET.md, D2; SOURCE-LANDSCAPE.md, Storyteller ownership census.

The dossier refers to E3 transferred context/cost provenance and associates its preservation partly with the request-context-and-cost article.

The actual transferred implementation explanation is explicitly identified as an E2 PD02 transfer in context-selection-and-recall.md, line 149 at the reviewed SHA. Its product counterpart is the Context and cost section of Knowledge and perspective.

This distinction matters because the transfer contains implementation-specific recall restrictions, not merely monetary accounting.

Disposition: At source-map freeze, explicitly assign the PD02 transfer and its provenance to storyteller/context-selection-and-recall.md. Preserve operation budgeting and accounting in their separately established owners. Retain the original product source and accepted transfer provenance.

Durable destination: The existing recall owner and E4 reconciliation map.

This does not block design acceptance because D1 and D2 already require source-grounded, exact ownership reconciliation before authoring. No conflicting architectural decision was selected.

Actual transferred passage
E4-DR-L01 · Clarify final integration provenance
LOW · Nonblocking
The historical baseline descriptions are accurate for their stated inspection points, but later concurrent API and agent-harness dossier developments make them incomplete descriptions of the present integration environment.

Disposition: Record the latest verified integration SHA and concurrent design standing in the shared planning source map. Keep the original inspection revisions as provenance.

Durable destination: Existing E4 planning source map and acceptance record.

Do not start a separate correction Change or design-review iteration for this.
9. What belongs to planning rather than design review
The dossier correctly leaves detailed execution evidence to the subsequent planning phase.
Evidence	Design acceptance	Packet readiness
Coherent article ownership partition	Required, satisfied	Reuse
Complete path census	Required, satisfied	Refresh
Authority and conservation policy	Required, satisfied	Apply
Concurrent custody strategy	Required, satisfied	Make exact
Acceptance discriminators	Required, satisfied	Operationalize
Full material-claim ledger	Not required in full	Required
Exact heading and dependency occurrence map	Not required in full	Required
All affected source and evidence anchors	Representative evidence sufficient	Required
Exclusive draft path manifests	Strategy sufficient	Required
Clean baseline diagnostic identities	Deferred	Required
Populated staging exclusion verification	Deferred	Required
Exact Change tasks and proof commands	Deferred	Required

I would reject an implementation-readiness submission that simply repeated the E4 dossier and commissioned Cursor to discover which technical guarantees should survive.

I would not reject this design for leaving those source-grounded planning obligations to the planner.

That distinction is consistent with the repository's progressive-resolution and delivery-over-procedure policies.
10. Evidence limitations
This review used direct, SHA-pinned GitHub source retrieval and an independent recursive tree comparison. It included representative actual runtime exports, API composition, canonical technical guarantees, inherited E1–E3 decisions, typed dependency occurrences and concurrent branch identities.

I did not perform an exhaustive paragraph-level semantic audit of all 61 articles, a complete backlink graph audit, inspect the owner's local dirty worktrees, or execute repository verification commands. Consequently, the verified 61-file census is stronger evidence than the representative semantic review of every individual article's contents.

No implementation, repository mutation, provider call, deployment or live operation was performed.

These limitations do not prevent the design verdict. They remain relevant to the subsequent implementation-readiness gate.

Final committee verdict
INDEPENDENT DESIGN VERDICTDEFENDED
Technical Knowledge Refoundation E4

D1–D4

4/4 defended

Blocking findings

0

Article inventory

61/61 verified

Further design iteration

Not required

Detailed Change planning

Eligible after ratification


Reviewed candidate SHA7bd3326f862c211745a5853efc1ff7bd1ae1ad96

Technical Knowledge Refoundation E4 is sufficiently coherent, bounded and source-grounded to proceed to detailed Change planning.

I recommend accepting D1–D4 without another design iteration. Carry M01 and L01 into planning, preserve the independently established engineering foundations, and prepare the complete source-grounded Change batch using the existing authoring and cutover architecture.

The independent verdict is delivered, but has not been persisted in the repository. Owner ratification, packet preparation, independent implementation-readiness review and Cursor commission remain separate subsequent steps.

No additional architectural blocker was identified.
```
