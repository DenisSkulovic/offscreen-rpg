# WIKI-D01 | E1: readable, truthful living knowledge

**Standing:** Proposed investigation draft, 2026-12-04; not ratified, not Ready, no implementation commission. Baseline `main` / `a2b201ef75e0c94b403b613b0e841d3f8299a4fc`. [Assignment](README.md) · [Corpus inventory and evidence](INVENTORY.md). Local checkout/worktrees/dirty state unobserved. Remote reads only. This draft owns no new product behavior or technical contract.

**Pass 2 refinement (2026-12-04):** [Product coherence and historical recovery](SEMANTIC-REVIEW.md), source baseline `401769bf71762bb4b2f15bf09c29372d4db32c2a`. Product blobs unchanged; actual 36-article locator census, recovered historical owner decisions, refined F03/F05 and new F13–F16, scoped pilot and skeptical check. Read this supplement for the current review scope; the initial corpus census below stays bound to its original revision.

## Decision in brief

Keep the current docs-as-code geography. Improve the epistemic reliability of existing articles before investing in new discovery machinery. Use ordinary Markdown with explicit claim standing and localized maintenance annotations. Current truth should be reachable in at most a few meaningful links from the existing hubs; history should be reachable through immutable provenance, not be ranked beside active authority. Do not copy accepted specs into work folders or build an encyclopedia over all files.

The proposed first evolution is **trust recovery + a small semantic pilot**, not a comprehensive new product design. The corpus inventory is complete by zone and includes all 96 docs path names; semantic reading is targeted, not exhaustive. Deeper semantic passes are required before approving broad article rewrites.

## Governing sources and professional baseline

The existing `AGENTS.md`, `CHATGPT.md`, `REPOSITORY-STRUCTURE.md`, `.agents/rules/documentation.md`, `.agents/references/documentation-navigation-standard.md`, `.agents/rules/target-driven-renewal.md`, `.agents/rules/review-policy.md`, `.agents/rules/architecture-boundaries.md` and `.agents/knowledge/README.md` already specify one canonical home per claim, differentiated authority, historical provenance, triggered maintenance, and review/ratification. The current assignment and auxiliary-foundations selection entry authorize investigation only. Preserve those laws, do not add another selection mechanism. The earlier whole-wiki integration E5 is useful historical design evidence, not current validation.

Professional sources consulted 2026-12-04:

- [Wikipedia cleanup template index](https://en.wikipedia.org/wiki/Wikipedia:Template_index/Cleanup) and [Clarify template](https://en.wikipedia.org/wiki/Template:Clarify): maintenance requests at article, section and inline scope. Borrow localized problem labels and reasons; do not adopt MediaWiki template infrastructure or encyclopedic governance.
- [GitHub Markdown syntax](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax): relative links, heading anchors, native blockquotes and alerts. Alerts are exceptional, not an article-wide color system.
- [GitHub Code Search syntax](https://docs.github.com/en/search-github/github-code-search/understanding-github-code-search-syntax): normal repository/path/content search. Local `git grep` and editor search also work without a new index.
- [GitLab documentation style guide](https://docs.gitlab.com/development/documentation/styleguide/) and [folder structure](https://docs.gitlab.com/development/documentation/site_architecture/folder_structure/): authoritative explanations, links instead of replicated text, purposeful organization.
- [Diataxis](https://diataxis.fr/start-here/) distinguishes explanation/reference from tutorials and task instructions. Apply to reader needs inside existing geography: product explanation, technical contract/reference, operational how-to. Do not create four parallel directory trees.

Knowledge receipt: native docs-as-code vs dedicated wiki platform vs maintained docs site vs current custom retrieval stack. Constraints: Git-based exact provenance and review, cheap agent reads, offline use, concurrent owners, many retired source references, no new framework mandate. Prefer Markdown + native search + one maintained structural checking surface, keeping existing valuable semantics and guards pending audit. Reverse the renderer/search decision only if measured human/agent retrieval needs cannot be met with ordinary navigation/search and a bounded maintained tool. Minimum evidence is blind question-based navigation, negative historical/authority cases, and a real link/provenance pass, not a graph count alone.

## Product synthesis and concept map

```mermaid
flowchart TD
  S[Story / campaign] --> A[Admitted participation]
  S --> M[Optional mechanics]
  S --> T[Optional precise clock and pace]
  S --> L[Library: exact permitted knowledge]
  L --> W[Storyteller: creative mission]
  W <--> B[Private Workbench]
  W --> P[Narration and proposed changes]
  A --> G[Campaign admission]
  M --> G
  T --> G
  P --> G
  G --> H[Committed publication / history]
  H -. future .-> F[Independent fork from exact boundary]
```

This is a conceptual map, not source architecture or execution ordering. `docs/product/foundations/vision.md`, `concepts.md`, `gameplay/continuity.md`, `gameplay/actions-and-commitments.md`, `gameplay/time-and-autonomy.md`, `storyteller/library-and-workbench.md`, and the three December 3 `work/designs/open/{campaign,library-and-workbench,storyteller}/VISION.md` establish the shared core:

1. Story is the continuing entity; viewpoint, actors, participation, mechanics and clock need not be the same dimension. Narrative-only is a legitimate product, not a broken mechanically incomplete RPG.
2. Scene means dramatic/perceptual context; committed scene means a published boundary. Several turns, passages or decisions can inhabit one scene. No chapter or artificial scene lifecycle needed merely for versioned history.
3. Offer is not admission. Admitted decision/work and committed outcome precede authoritative consequences; a report does not grant effects. Clock-enabled unattended work is finite and admitted; absence, model delays and reading history do not advance time. Explicit player permissions, provider budgets and creative initiative are distinct.
4. The Storyteller can be creative and investigate, but its proposal is not the game's authoritative state. Library roles and visibility distinguish fact, belief, intent, private possibilities and published history; Workbench is private mission staging. Exact references support history; search and summaries are not proof.
5. A fork is a new independent continuation from the original committed tuple, without later parent state or parent operation identities. It is an eventual capability, not a first replacement prerequisite.

The December 3 campaign working vision recommends a narrative-only solo first replacement: prepared/custom creation, opening, exact offered intention, durable history, reload/resume, admitted Library changes and ownership. It explicitly defers precise clock, dice, combat, inventory, economy, autonomous activities, scheduled events, historical forking, multiplayer and free-text gameplay actions. That is a working scope proposal rather than automatic supersession of prior selected first-playable oracle (Harbor and return). Retain the full supported 24,000 UTF-16 prompt/customization requirement and all existing safety constraints; neither a lower-resolution vision nor a wiki cleanup can waive them.

### Concept owners (existing homes, not new files or registries)

| Concept | Detailed home | Closely related routes |
| --- | --- | --- |
| Story/campaign, participation, horizon | `docs/product/foundations/vision.md` | concepts; campaign working vision; rules |
| Shared vocabulary (scene, commitment, mission, report) | `docs/product/foundations/concepts.md` | actions; continuity; Library; Storyteller |
| Intent, offers, decision, activity, settlement | `docs/product/gameplay/actions-and-commitments.md` | time; rules; play-and-decisions |
| Clock, pause, absence, bounded plans | `docs/product/gameplay/time-and-autonomy.md` | vision; rules; commitments; journal |
| Committed history, exact forks | `docs/product/gameplay/continuity.md` | Library; memory; return-and-journal |
| Mechanics, enabled packages, compatibility | `docs/product/gameplay/rules.md` | worlds-and-characters; actions; time |
| Knowledge/actor perspective | `docs/product/gameplay/knowledge-and-perspective.md` | memory-and-continuity; continuity; vision |
| World/actor capabilities | `docs/product/gameplay/worlds-and-characters.md` | rules; possessions; space |
| Library roles, Workbench, evidence | `docs/product/storyteller/library-and-workbench.md` | continuity; memory; Library working vision |
| Creative behavior, intervention, choice quality | `docs/product/storyteller/behavior-and-quality.md` | profiles; vision; Storyteller working vision |
| Creative settings and canon invention | `docs/product/storyteller/profiles-and-settings.md` | entry; Library; behavior |
| Current vs historical recall | `docs/product/storyteller/memory-and-continuity.md` | knowledge; continuity; Library |
| Player journeys and UX guarantees | `docs/product/experience/README.md` and exact journey articles | acceptance-scenarios; concepts |
| Concrete evaluation oracle | `docs/product/gameplay/acceptance-scenarios.md` | vision; play; actual proof only via STATUS |

## Prioritized semantic findings

Severity uses existing review policy; priority concerns the wiki trust recovery, not blocking unrelated construction. High applies to affected documentation relying on wrong authority; not a blanket freeze. No Critical exposure observed in this read-only sample.

| ID | Severity / evidence | Issue and consequence | Disposition and decision owner |
| --- | --- | --- | --- |
| WIKI-F01 | High / confirmed | `STATUS.md` opening and Nov 27 maturity baseline call cancelled First Playable Campaign active; many missing evidence and source refs. Reset record explicitly retires programme, research and evidence. Fresh agent can infer old runtime qualification on current main. | Current STATUS orientation must be repaired before relying on it; preserve dated rows as historical, inspect current main source and exact owner evidence. STATUS custodian + foundation owners. No fabricated capability matrix. |
| WIKI-F02 | High / confirmed mixed standing | `library-and-workbench.md:5,25,65,75,98` mixes selected product guarantees with D04 publication owner, trie/hash shape, live SQL ownership and removed technical pages. December 3 working vision explicitly leaves implementation open. | Annotate obsolete realization and trace accepted guarantees individually; preserve max 4 direct refs, roles, privacy, exact versions and atomic publication. Library/Campaign owners decide current technical shape; WIKI does not delete old guarantees. |
| WIKI-F03 | Medium / ambiguous wording (refined in pass 2) | `concepts.md:26` says Workbench player-facing name, `library-and-workbench.md:7,18,47,53` denies player-facing editor; December 3 Library vision confirms private mission workspace. Could trigger unnecessary UI. | Clarify whether “player-facing” meant product vocabulary only. Proposed interpretation: writer-private, public terminology not a player UI. No evidence of selected player editor; editorial clarification remains proposed. |
| WIKI-F04 | Medium / confirmed missing paths | Initial 10-document sample recorded 57 per-source distinct missing paths. Pass 2 separately measured all 36 product files: 104 missing article-to-path references across 33 articles; 101 located at exact pre-demolition paths, three require alternate trace. | Verify historical headings/claims, not mere path existence; use pinned historical links or actual current successor. See [pass 2](SEMANTIC-REVIEW.md#1-corpus-and-recovery-result). |
| WIKI-F05 | High for milestone selection / tension, not a contradiction | `acceptance-scenarios.md:9,70-151` names Harbor and return as selected first solo milestone, requiring richer timed/mechanical journey. Recovered Dec 1 FPC-D04 ratification selects an isolated narrative-only component, not a whole-product roadmap. Dec 3 campaign vision recommends narrative-only first replacement and defers those mechanisms. | Product owner must clarify sequence: recommend Harbor retained as later integrated oracle, narrative-only as immediate replacement milestone; do not change accepted oracle silently. Only the affected sequencing decision gates canonical milestone changes and dependent construction. |
| WIKI-F06 | Medium / semantic risk | `concepts.md:34-35,50,63-75`, `continuity.md:43-49`, `vision.md:44-48` distinguish dramatic scene from committed publication yet use “scene” in both meanings. | Keep distinction; use “committed publication” as explanatory alias, not forced rename. Example: two consecutive choices in one conversation create two publications, not necessarily two dramatic scenes. Product owner confirms vocabulary. |
| WIKI-F07 | Medium / design seam | Clock-enabled bounded autonomy (`time-and-autonomy.md:30,48,90,108-110`) coheres with agency; clockless play and retrospective/multi-viewpoint narration (`vision.md:23-38`) raise questions about who authorizes a cutaway and what remains an open decision. | Preserve no implied consent. Later participation/clock policy must define whose decision is open, eligibility, transition and consequences. Do not invent one simulation algorithm; ordinary narrative scene changes need not move a clock. |
| WIKI-F08 | Medium / design seam | Exact fork tuple (`continuity.md:43-53`; `actions-and-commitments.md:5`; `time-and-autonomy.md:30`) retains active admitted commitments but not timers, leases or provider attempts. | Later Campaign fork design must specify whether and how remaining eligible duration, capacity, unresolved decision/response windows and external operations are re-established. Negative: child must not replay parent payment or resurrect parent job. No fork algorithm selected here. |
| WIKI-F09 | Medium / architecture-overreach risk | World neutrality and abstract protagonists (`vision.md:3,34-42,125`, `worlds-and-characters.md:17,63`) plus full activity/capacity semantics could lead to universal capability ontology. | Preserve optionality and sparse identity. Prove one concrete optional mechanical experience later; no universal simulation layer from speculative examples. Owner chooses next actual consumer. |
| WIKI-F10 | Medium / observed historical realization drift | `rules.md:105`, `entry-and-onboarding.md:59-75`, `play-and-decisions.md:69-78`, `return-and-journal.md:40-52`, `profiles-and-settings.md:120-128` refer to earlier runtime/POC proof. | Label factual prior revision and limitations; link current STATUS, not raw current-tense proof from old implementation. Keep UX requirements. |
| WIKI-F11 | Medium / tooling source and historical measurement | Existing router uses path defaults, text classifiers and ranking; E5 results in tooling README show weak complete top-five recall, compound 0%. Custom `wiki-core/change-guard.mjs` ~47.7 KB; `model.mjs` ~39.8 KB; `route.mjs` ~36.6 KB. | Preserve safety/contract-impact checks until native/equivalent proof; compare ordinary Markdown and grep with existing retrieval. Remove redundant semantic guessing only after consumer/dependency review and MONO agreement. |
| WIKI-F12 | Medium / unresolved technical-to-product boundary | `memory-and-continuity.md:43-57` specifies 1–2 ordinary-language questions, exact `ask_memory`/`read_memory` handles, deterministic stable identity candidates; Storyteller December vision leaves search technique open. | Retain accepted user/domain semantics (authorized exact retrieval, no guessed identity or no-match absence); determine which particular interaction/tool names/counts were selected implementation vs enduring product requirements with Storyteller/AI-D01. No automatic removal of cap. |

No proof of corpus-wide semantic consistency. Pass 2 reads additional Admin, spatial/economy, benchmark and UX authority statements and records all 36 article dispositions; exact paragraph-level review remains necessary before later edits. New F13 (Admin candidate-vs-accepted hub mismatch), F14 (closed-browser travel contradiction), F15 (narrative scope language) and F16 (stale realization) are documented in [pass 2](SEMANTIC-REVIEW.md#3-refined-semantic-judgments). Priority questions remain with their actual product/design owners, not defects solely because deferred.

## Proposed conventions (owner decision pending)

### A. Separate authority, editorial condition and realization

Use ordinary standing language rather than a new metadata schema: **Accepted/Selected** (owner-selected intent/guarantee), **Candidate/Proposed** (unratified proposal/working direction); **Historical**, **Observed** and **Illustrative** describe documentary/evidence standing rather than ways to confer authority. A historical decision may still constrain a successor if not superseded; a historical proof never certifies current source. Existing article vocabulary may remain; explicitly label mixed-standing claims only where needed. No page-wide label can promote unaccepted sections. Existing placement rules continue: unratified new choices primarily in Design, not canon; an accepted article can link to open questions and say a capability is deferred without selecting their answers. Authority labels are not a substitute for provenance or existing ratification process.

Use a small searchable vocabulary for maintenance:

| Literal label | Trigger | Required reason |
| --- | --- | --- |
| Needs clarification | Ambiguous wording/definition | What plausible readings differ? |
| Needs tracing | Missing provenance, source, successor, owner | What reference is missing; where to trace? |
| Needs design | Unresolved genuine choice | Which decision, owner and boundary? |
| Needs rework | Valuable content is hard to use or logically confused | Which content survives and what is wrong? |
| Potential contradiction | Incompatible or apparently incompatible claims | Link both exact claims and counterexample |
| Outdated | Obsolete observation/route/representation | What superseded it or what date makes it historical? |

One annotation format, no YAML registry or custom rendering: `> **Wiki: Needs clarification.** <short reason>. See [owner/question](relative-path).` Put below page title for page-wide concern, below section heading for section scope, or immediately after the affected paragraph. For a single inline claim use `**[Needs tracing]**` as readable linked text or nearby note with the same reason; do not invent nonportable template syntax. Prefer `Wiki:` block note for a search-discoverable maintenance issue; avoid inline notes without a discoverable owner/reason. Link to the exact governing heading or dossier, not a shadow ticket. Existing selected product claims don't all need banners. Resolved annotations disappear in an authorized editorial Change with review/provenance retained in Git; historical material is not retroactively made current.

Use simple blockquotes for maintenance, native warning alerts only if misunderstanding would cause serious harm. No mandatory per-paragraph IDs, date stamps, badges, frontmatter, generated backlinks in every file, automatic semantic classifier or special editor. Search terms are discoverable using `git grep -n -F 'Wiki:' -- docs` and GitHub content search; search is discovery, not authority or new work selector. Only existing QUEUE selects global work.

### B. Navigation, ownership and provenance

- Retain `docs/README.md` as one entry; `docs/product/README.md`, `docs/technical/README.md`, `docs/runbooks/README.md`, and `docs/architecture/README.md` are distinct reader routes. Root README remains orientation. No new permanent concept index if the existing Concepts article and hubs suffice.
- Every major concept gets one owning heading and ordinary relative links to its definition on first consequential use. Keep local summaries if they answer a different reader question; not every mention is a backlink. Explicitly cross-link decisions/risks at real semantic seams; use descriptive link labels. Prefer anchors that survive ordinary edits; verify anchors when moving sections. Existing article-level `Owns:` first-screen convention can remain; no universal banner tax.
- Backlinks: hand-maintain only useful conceptual bidirectional links (e.g. Continuity -> Library roles; Library -> Continuity exact forks); derive complete inbound paths on demand from source search or maintained structural tool. No tracked reverse-edge manifest. At a rename/rework inspect inbound link and semantic mentions, not only exact Markdown hrefs. Use `git grep -n -F 'continuity.md' -- '*.md'` as cheap starting point, not comprehensive proof.
- Provenance: current owner links relative to current branch. Historical links use exact full SHA/path/anchor verified at that tree; retain original evidence environment and claim limit. Never replace a deleted exact contract with a generic technical index unless it truly owns the same claim. Source proof has revision/environment and negative boundary; no hidden evidence duplication.
- Unresolved questions are discovered by explicit annotations linking existing open Design or canonical owner. Keep genuine blockers with owner and trigger. No second findings ledger or queue. This dossier is temporary investigation, not a permanent source of product truth; after ratification promote only accepted convention to existing documentation rule/navigation standard and accepted clarifications to actual owners.

## Before/after specimens (not edits)

Original excerpts are from the baseline; proposed treatments demonstrate what to preserve. None is approved for direct application. The pilot can annotate unchanged original wording first. Only the actual owner may resolve selected meaning.

### 1. Paragraph-level terminology: `docs/product/foundations/concepts.md:26`

Before (table row):

```markdown
| Workbench | The player-facing name of the Workdesk: the reconstructable research and draft workspace for one mission | Durable across mission retries; provisional, not canon |
```

Proposed annotated treatment (retain original row until owner resolution; place after the table):

```markdown
> **Wiki: Needs clarification.** “Player-facing name” in the Workbench row
> describes terminology, while [Library and Workbench](../../open/storyteller/library-and-workbench.md#workbench-and-private-preparation)
> denies a player-facing editor. The December 3 working vision also describes
> private mission staging. Confirm terminology with the Library owner.
```

If owner confirms, replace only “The player-facing name of the Workdesk: the” with “The writer's”; keep durable across mission retries, provisional, not canon. No UI, storage or permission change.

### 2. Mixed-standing paragraph: `docs/product/storyteller/library-and-workbench.md:75`

Before:

```markdown
Markdown and descriptive documents do not by themselves move counted resources, settle rolls, or advance clocks. Live mechanical state and receipts still have transactional SQL owners today; the selected structured-document migration in [one owner per kind of truth](../../technical/storyteller/canonical-documents-and-packages.md#one-owner-per-kind-of-truth) names future ownership without inventing a new protocol on this page.
```

Proposed specimen (not final wording):

```markdown
**Accepted product constraint:** Markdown and descriptive documents do not by themselves move counted resources, settle rolls, or advance clocks.

> **Wiki: Outdated; Needs tracing.** The following implementation observation predates the December reset. It does not choose the new Campaign persistence or publication mechanism. Preserve the original wording and trace its historical technical owner before relocation.

**Historical implementation observation:** Live mechanical state and receipts had transactional SQL owners in the earlier design. The structured-document migration was a selected direction at that baseline, not an implementation instruction for the replacement. See the [reset record](../../../work/undertakings/open/human-ownership-renewal/RESET-RECORD.md).
```

In real editing, recover the specific technical owner and preserve a verified full-SHA link or keep the original text with explicit trace note. A generic reset link is context, not a replacement for the missing technical claim. Do not silently drop prior selected obligations. Campaign/Library owners reconcile applicability; WIKI only separates standing.

### 3. Page-level historical proof: `STATUS.md` opening

Before: “the engineering platform has bounded native foundations; the renewed, authenticated playable campaign is not demonstrated. The [First Playable Campaign](work/undertakings/open/first-playable-campaign/OVERVIEW.md) is the active convergence programme.”

Proposed first-screen treatment:

```markdown
**Current orientation (post-reset):** The former game implementation and First Playable Campaign programme were retired. See [Human Ownership Renewal](work/undertakings/open/human-ownership-renewal/OVERVIEW.md) and its [reset record](work/undertakings/open/human-ownership-renewal/RESET-RECORD.md). No renewed playable campaign is demonstrated here.

> **Wiki: Outdated.** The November capability baseline below describes the earlier repository and historical proof. It must not be used as evidence of current-main implementation or qualification. Current foundation maturity must be reconciled with source and the actual owners' receipts.
```

A STATUS custodian must verify current branches/source before adding per-capability statements. Preserve old rows, repair references to verified immutable proof. Do not replace old PASS with fabricated NOT RUN at its old revision, or imply old PASS on current main.

### 4. Section-level unresolved scope: `docs/product/gameplay/acceptance-scenarios.md:9,70-151`

Before: Harbor and return is the selected concrete first tested solo milestone, authored oracle not logged run.

Proposed appended note:

```markdown
> **Wiki: Needs design.** The December 3 [Campaign working vision](../../../work/designs/open/campaign/VISION.md#initial-playable-replacement) recommends a narrower narrative-only replacement before time/dice/forks. Preserve this Harbor oracle; the owner must decide its sequence relative to that replacement milestone. Neither article records a new acceptance run.
```

No deletion or narrowing of the Harbor scenario; later product ratification can move the milestone designation without changing the historical oracle. This annotation illustrates a real unresolved seam, not a claim that the earlier accepted oracle was wrong.

## Tooling disposition (proposal to MONO-D01)

Root manifest at baseline has eight `wiki:*` commands plus `repo:docs-health`; `scripts/check_docs.py` is another link checker. Source evidence: `wiki-health.mjs` calls `buildWikiModel` and returns NOT-RUN if parser dependency missing; graph export uses same model. `wiki-core/model.mjs` mixes Markdown parsing, graph edges, authority path classification and source knowledge-coverage heuristics. `route.mjs` has section authority/realization classification, custom token matching and ranking; `wiki-find.mjs` presents route results with scores. `wiki-content-health.mjs` scans docs/.agents and AGENTS/STATUS by default, optionally changed files; not whole-corpus semantic review. `wiki-core/change-guard.mjs` enforces planned/actual impact and shape receipts, not just links. `docs-health.mjs` also contains lifecycle/knowledge and lean omission checks. `check_docs.py` has custom heading/path logic. No tool was executed at current HEAD; exact consumers, CI call graph and current performance not verified.

The historical tools README reports E5 Nov 30 complete top-five retrieval 33.33% on 30 original questions and 20% on 10 derived paraphrases; primary-owner recall 66.67% and 30%, compound status 0% complete. These are dated outcomes, not current measurements or independent held-out proof. There is no evidence that growing the ranking engine will improve wiki reliability more than editing the source knowledge.

| Surface | Proposed disposition (not removal authorization) | Preserve / prove first |
| --- | --- | --- |
| `wiki:health`, `wiki:graph` | Keep useful structural link/path/anchor and on-demand inbound graph during pilot; later consolidate structural checks | scope, case/anchors, missing dependency NOT RUN, historical vs live route; no mandatory tracked graph |
| `wiki:content-health` | Advisory only; review duplicate checks and exact false positives before reduction | targeted changed-file warnings; no auto authority or prose rewrite |
| `wiki:find`, `wiki:read` | Optional legacy retrieval; compare against native search + hubs, then retire/consolidate only if equivalent useful result | exact heading retrieval, historical lane isolation, bounded agent reads; no false canon classification |
| `wiki:bench:static` | Preserve historical benchmark inputs and results as reference; no tuning treadmill | fresh blind held-out evaluation before any new ranking system, distinguish paraphrases from independent questions |
| `wiki:change-guard` | Keep existing admission/reconciliation guarantees initially; simplify only through separate reviewed policy+tool Change | affected claim ledger, negative proof, authority boundaries, source coverage, migrations and deletion safeguards; don't delete to reduce script count |
| `repo:docs-health`, `scripts/check_docs.py` | Inspect overlap; select one maintained structural link/anchor surface with MONO; may keep distinct lifecycle check | current CI consumers, accepted negative cases, baseline failures and clear NOT RUN. Never silently disable a safety guard |

Alternatives: separate GitHub Wiki (extra publication/history surface and separate clone, rejected for E1); MediaWiki/Obsidian-specific syntax (new dependency/format and portability issues, rejected as mandatory); MkDocs/Docusaurus-style site (possible later if human preview/search demand proven, not E1); semantic retrieval service (no measured need, rejected E1); existing custom retrieval as-is (keep available during transition, not default source of truth). Established native tools plus human concept navigation are enough for the pilot. Do not write a replacement parser/search framework.

### Coordination contract

MONO-D01 owns root script names, task graph/CI, dependency and tool migration. WIKI owns the editorial standing, annotation/links, structural checking requirements and semantic acceptance examples. DEV/INFRA and current technical owners own runbook correctness and their commands. Proposal: WIKI gives a small requirements/negative fixture list; MONO enumerates actual consumers and selects one shared tooling writer; jointly review before any root manifest/CI/tooling mutation. No coordination response or agreement from counterpart yet; no write to their dossier. WIKI will not retire tools independently.

## Staged cleanup proposal and proof

| Wave | Scope / exact candidate homes | Proof and stop conditions |
| --- | --- | --- |
| E1.0 trust recovery | STATUS, docs entry/product/technical hubs; recover exact historical citations, classify missing successors. Dossier review first. | Current baseline and source owners verified; historical date/revision preserved. If authority/meaning uncertain annotate, don't rewrite. No current maturity claim without proof. |
| E1.1 small annotated semantic pilot | concepts, library-and-workbench, acceptance-scenarios, continuity, actions/time; preserve selected constraints. Update existing documentation rule/navigation standard only after ratification. | Owner confirms terminology and milestone sequence; otherwise leave unresolved annotations. Inspect before/after claim ledger, not just diff/link. Negative: no new UI or gameplay permission, clockless narrative not forced to have mechanics, no unaccepted fork design. |
| E1.2 product depth | Remaining 36 product article set after pilot; batches by actual concept ownership (vision/gameplay, Storyteller, experience, admin). Preserve examples, eliminate only genuine duplicates with exact source/successor. | Read complete affected article pair and adverse examples; owner resolves conflict. Explicit article dispositions and inbound referrers; no semantic edits based on count/age. |
| E1.3 technical/runbook reconciliation | 22 technical platform articles + 28 runbooks, adjacent READMEs with current capability owners. | Each owner verifies actual current source/commands/limits; old test evidence remains historical. No operational execution without separate authority. Preserve auth, finance, data safety and provider gates. |
| E1.4 checks and discovery | Joint MONO proposal for existing tools, no second wiki or CI writer. | Inspect every consumer and current scripts; compare baseline with proposed maintained approach; verify link/anchor and negative authority fixtures. Keep existing guards until equivalent protection proven. |
| Later authorized retirement | Candidate duplicates/historical artifacts only after unique meaning/evidence and inbound refs proven, exact full SHA and owner permission. | Review retention/privacy and recovery, no age/broken-link-only deletion, no new shadow work index. |

Pilot retrieval exercise (proposal, not run): fresh reviewers answer six questions using Markdown hubs/native search, then existing `wiki:find` if available, record exact owning heading(s), correct standing and elapsed reading/search effort, not just hit rank: (1) Does clockless narrative require dice? (2) Can a Workbench draft become player-visible canon? (3) Can absence accept a new action? (4) Does a fork copy later parent state or jobs? (5) Which current-main capabilities have proof after reset? (6) Is Harbor or narrative-only the next milestone, and which claim remains unresolved? Include two unannounced historical distractors/questions for independent review. Reject any answer treating obsolete proof as current, asserting an unratified option as accepted, or losing consent/atomicity/fork isolation. Require correct authority and substantive answer on all six safety-relevant prompts before considering pilot navigation sufficient; no performance claim until measurement. Structural check `pnpm wiki:health`, `pnpm wiki:content-health`, `pnpm repo:docs-health`, `python scripts/check_docs.py` are candidate local commands, not PASS; verify current invocations/scope with MONO. Baseline missing links may fail; classify and repair targeted failures, don't suppress preexisting findings wholesale. No behavioral/full suite needed for this draft-only addition.

## Next gate

Proposal is deliberately evolutionary and preserves existing authority/placement. Pass 2 supplies a bounded skeptical check and pilot scope. Obtain independent evolutionary semantic review of this exact published dossier before owner ratification; do not claim a formal committee is needed solely because there is a Design. If actual scope becomes substantial new knowledge architecture or replacement of enforced authority, mandatory independent design committee per target-driven-renewal before ratification. No self-review labeled independent. Owner decisions before promotion: annotation/authority convention, private Workbench wording clarification, first-playable milestone order, and bounded editorial scope. A milestone-order decision does not commission construction; canonical promotion and implementation planning follow ratification, implementation commission separate. Technical tooling implementation gated by MONO coordination and separate packet. No new permanent rule, queue, scripts, CI, application code, moves or deletions in this handoff.
