# WIKI-D01 | E1 corpus inventory (investigation draft)

**Standing:** Proposed triage, not a normative document, approved disposition or deletion list. Inspected `main` at `a2b201ef75e0c94b403b613b0e841d3f8299a4fc` (2026-12-04). [Design assignment](README.md). [E1 proposal](E1-DRAFT.md). Source paths and line numbers below refer to that immutable revision, unless explicitly noted. All links written as code paths are locators, not claims that a missing link works.

## Census and coverage

GitHub recursive tree for `a2b201ef75e0c94b403b613b0e841d3f8299a4fc`: not truncated, 2,282 entries (including directories), 640 `.md`/`.mdx` blobs. The Markdown inventory is exhaustive at **zone/count level**, not article-level semantic certification. Other document formats and untracked work were not enumerated semantically. No local checkout, CLI execution or complete backlink/heading validation available. Path counts are measured; proposed dispositions are judgment, not accepted work. No current `research/` or `evidence/` blob at all.

| Zone | Markdown files | Authority/purpose | Disposition / next owner |
| --- | ---: | --- | --- |
| Root | 10 | orientation, policies, current proof, workflow, roadmap | Retain entry points; reconcile STATUS and retired routes first |
| `.agents/` | 79 | governing rules, references, skills, portable expertise | Retain canonical rules; reconcile stale retrieval/guard references in scoped changes; audit knowledge packs separately, no wholesale rewrite |
| `.claude/`, `.cursor/`, `.github/` | 30 + 11 + 1 | client-specific adapters | Preserve thin adapters; compare repeated authority with `.agents/`, MONO owns shared enforcement |
| `apps/`, `packages/`, `infra/` | 3 + 21 + 17 | source-adjacent contracts/maps, run guides | Capability owners refresh exact source/guarantees and preserve proof limits; not WIKI's technical decisions |
| `content/` | 16 | authored experience/fixtures | Preserve source material and provenance; do not treat in-world fiction as repository requirements |
| `scripts/`, `tools/` | 1 + 3 | tools and operator references | MONO and local owners reconcile commands; do not execute arbitrary scripts |
| `docs/` | 96 | see article groups below | Selective editorial repair, not another docs hierarchy |
| `work/` | 352 | current planning, raw inputs, history | Keep scoped work lifecycle; current work selector remains QUEUE; preserve terminal history via exact SHA; not a second wiki |
| `research/`, `evidence/` | 0 + 0 | absent after reset | Recover unique historical references from pre-demolition history; do not resurrect entire corpus |

Root names: `AGENTS.md`, `CHATGPT.md`, `CLAUDE.md`, `ENGINEERING.md`, `NOTICE.md`, `README.md`, `REPOSITORY-STRUCTURE.md`, `ROADMAP.md`, `STATUS.md`, `WORKFLOW.md`. NOTICE is not editorial cleanup authority.

### Work breakdown

| Path | Count | Triage |
| --- | ---: | --- |
| `work/designs/open/` | 92 | live design custody; do not overwrite or infer acceptance |
| `work/designs/archive/` | 28 | historical; exact SHA, preserve unique proof |
| `work/designs/backlog/`, `committee/`, `ledger/`, catalog | 2 + 6 + 2 + 1 | deferred/current review/historical locator, distinct roles |
| `work/changes/open/` | 27 | proposed/commissioned lasting diffs; preserve custody and lifecycle |
| `work/changes/archive/`, backlog, ledger, catalog | 55 + 1 + 2 + 1 | historical/deferred/status-specific; no age-based removal |
| `work/sessions/entries/`, index | 110 + 1 | immutable episode history, not authority |
| `work/tasks/` | 9 | 6 open + 1 archive + catalog + template; operational not product truth |
| `work/undertakings/` | 11 | 6 open + 1 each archive/backlog/ledger/catalog/template |
| `work/` direct | 4 | implementation roadmap, QUEUE, README, taxonomy |

### Complete `docs/` path-group inventory and proposed triage

Names in each row are actual tracked paths relative to the indicated directory; append `.md` to each basename. Group dispositions apply provisionally to every named file; do not infer each page was read end-to-end. Priority P0 = immediate trust defect; P1 = core semantic pass; P2 = owner-coordinated reconciliation; P3 = preserve/inspect later. Review priorities, not severity classifications.

| Directory | Files (basenames) | Count | Proposed disposition |
| --- | --- | ---: | --- |
| `docs/` | README | 1 | P0 retain; entry already warns of reset; add navigation and warning routes only after review |
| `docs/architecture/` | README | 1 | P2 reconcile with current foundation owners; no speculative topology |
| `docs/decisions/` | README, D-0001--modular-engine, D-0002--react-next-client | 3 | P2 preserve decision rationale; check supersession and canonical successors |
| `docs/Denis_stuff_dont_delete/` | what_does_a_nextjs_app_look_inside_1, what_does_nestjs_app_look_like_inside_1, what_does_worker_app_look_like_inside_1, what_does_worker_app_look_like_inside_2 | 4 | P3 protected owner material; retain, classify as reference only after consultation; no removal |
| `docs/product/` | README | 1 | P0/P1 retain hub, fix broken provenance and route first playable scope |
| `docs/product/foundations/` | concepts, vision | 2 | P1 primary concept/vision owners; clarify scene vocabulary, participation, stale technical pointers |
| `docs/product/gameplay/` | README, acceptance-scenarios, actions-and-commitments, continuity, knowledge-and-perspective, long-life-benchmark-playthroughs, possessions-and-exchanges, rules, space-and-movement, time-and-autonomy, worlds-and-characters | 11 | P1 retain behavior and adverse examples; separate long horizon, concrete solo oracle and retired realization. Long-life examples are evaluation inputs, not mandatory feature scope |
| `docs/product/storyteller/` | README, behavior-and-quality, library-and-workbench, memory-and-continuity, profiles-and-settings | 5 | P1 retain role, knowledge and creative contracts; isolate exact obsolete mechanisms and terminology; coordinate domain owners |
| `docs/product/experience/` | README, design-system-and-expression, entry-and-onboarding, navigation-and-stories, play-and-decisions, presentation, return-and-journal, settings-and-accessibility | 8 | P1 keep player promises and scope, label previous PX/POC proof and terminal realization as historical; review actual user journeys |
| `docs/product/admin/` | README, ai-engineering-and-investigation, authority-and-governance, charter-and-personas, command-center-and-insights, commercial-and-trust, gameplay-and-liveops, operator-workflows, player-360-and-support | 9 | P2 preserve trust/privacy/security requirements and admin vision; not mandatory first playable. Deeper semantic reading deferred |
| `docs/runbooks/` | README, chatgpt-design-snapshot, content-package-authoring, dev-worktree-stacks, fresh-clone-bootstrap-acceptance, fresh-clone-bootstrap-design-history, fresh-clone-bootstrap, kubernetes-content-bootstrap, kubernetes-developer-ui, kubernetes-document-access, kubernetes-fault, kubernetes-gateway, kubernetes-lab, kubernetes-object-storage, kubernetes-observability, kubernetes-postgres, kubernetes-rabbitmq, kubernetes-redis, kubernetes-skeletons, kubernetes-temporal, local-development-platform, local-development, local-integration-tests, provider-free-game-tests, redis-native-baseline, release-restore-readiness, uncertain-work-recovery, workstation-observability | 28 | P2 retain current operator routes under DEV/INFRA/capability owners; historical acceptance and design history not executable instructions. Do not follow unverified commands |
| `docs/technical/` | README | 1 | P0 retain explicit reset boundary; identify live owners and stale contracts |
| `docs/technical/platform/` | agent-core, agent-worker, database-infrastructure, database-operations, deployment-and-compatibility, developer-environments, http-api-and-client-contracts, identities-and-access, inference, infrastructure-operator-experience, local-developer-platform, object-storage-infrastructure, observability-native-infrastructure, persistence-and-caching, rabbitmq-native-infrastructure, redis-native-infrastructure, security-and-trust-boundaries, spending-and-entitlements, temporal-infrastructure, topology, verification-programmes, workstation-observability | 22 | P0/P2 separate selected guarantees from retired realization. Five explicitly deferred application contracts in technical index: agent-worker, HTTP API, identity, security, topology. Owners retain applicable safety guarantees; WIKI does not prescribe replacement architecture |

Total 96. Product total 36 (1 + 2 + 11 + 5 + 8 + 9). Product admin and peripheral UX remain path-level triage only. No content-level assertion that all duplicates or contradictions were found.

## Selected article-level evidence and disposition

| Source / exact locator | Observed claim and standing | Inbound/related route sampled | Proposed action |
| --- | --- | --- | --- |
| `docs/README.md` reading boundaries | Reset warning; product retained, some technical links retired | root entry / product and technical hubs | Retain; add current orientation only if necessary |
| `STATUS.md` opening and Nov 27 baseline | Old First Playable Campaign called active; old qualification/current maturity with missing evidence | product README, vision, technical index | P0: new current post-reset top section under STATUS owner; label dated baseline historical, retain exact evidence; do not claim new qualification |
| `docs/product/foundations/vision.md:3-38,44-48,95-125` | Story-centric, optional mechanics/time/agency, exact history future, bounded autonomy | product hub; concepts; time; continuity | Keep selected semantics; cross-link current working replacement visions as such; old lifecycle link trace |
| `docs/product/foundations/concepts.md:21-55,61-77` | vocabulary plus specific storage/execution names; Workbench player-facing name | vision, Library article | clarify Workbench; distinguish dramatic scene vs publication boundary, Storyteller turn vs model round; relocate old internal labels to pinned historical context |
| `docs/product/gameplay/actions-and-commitments.md:5,28-70,74-100` | offers != permission, identity/progress, outcome != report | time, continuity, rules | keep; test cross-article contract examples; mark old runtime statement at 64 as historical trace |
| `docs/product/gameplay/time-and-autonomy.md:25-30,44-64,88-110` | precise clock only where enabled; admitted finite intervals; absence no standing consent | vision, actions, UX waiting | keep core; distinguish clockless telling from wall time pace; no universal scheduler |
| `docs/product/gameplay/continuity.md:25-53` | canonical identity vs prose; exact fork tuple, no parent external jobs | concepts, Library, memory, journal | retain; further design of pending commitment restoration; old technical links trace |
| `docs/product/storyteller/library-and-workbench.md:3-7,17-19,25-47,63-98` | selected Nov 30 E1, up to 4 direct references; role/visibility; private Workbench; obsolete D04/trie/SQL claims | concepts, campaign and Library working visions | preserve accepted constraint and coherent publication; split product guarantees from old implementation, mark source locators historical. Do not relax max refs or publication safety |
| `docs/product/storyteller/memory-and-continuity.md:13-23,35-71` | branch scoping, current vs history, selected bounded retrieval route | Library, continuity, behavior | keep semantic obligations; distinguish old tool names from generic future capability, AI/Storyteller owners review |
| `docs/product/gameplay/rules.md:19-43,103-113` | narrative-only support and optional packages; observed rehearsal claim | vision, actions, worlds | preserve optionality; historical implementation status; defer exact supported combination matrix |
| `docs/product/gameplay/worlds-and-characters.md:9-17,33-81` | sparse world, no mandatory humanoid template, shared play unsettled | rules, concepts, vision | preserve; concrete first target not a universal simulator |
| `docs/product/experience/play-and-decisions.md:69-78` | terminal as second presentation, terminal package old evidence | product hub, current source absent package path in cited campaign reference | label historical source evidence; future terminal priority owner decision |
| `docs/product/experience/return-and-journal.md:32-52` | long-term fork/review separated from narrow POC | continuity, vision | preserve target; rebind old proof to immutable revision, no requalification |
| `docs/product/experience/entry-and-onboarding.md:59-75` | explicit current POC section | product hub, campaign vision | historical standing, preserve player journey |
| `docs/product/storyteller/profiles-and-settings.md:100-128` | profile changes, locked campaign restrictions, implementation notes | vision, library, narrative settings | retain product authority; annotate historical status and defer conversion |
| `docs/product/gameplay/acceptance-scenarios.md:9,44-64,70-151` | authored Harbor oracle and wider scenarios, not logged runs | product hub, vision | preserve as richer oracle; do not replace narrower December narrative-only working milestone without owner decision |
| `work/designs/open/campaign/VISION.md` | Dec 3 low-resolution working direction: narrative-only first replacement, defer clock/dice/fork | Library/Storyteller visions, prior product owners | preserve as working direction, reconcile proposed scope explicitly; not promoted automatically |
| `work/designs/open/library-and-workbench/VISION.md` | Dec 3 private workspace, exact versioned views, max 4 refs, atomic publication | older Library article, Campaign vision | preserve, resolve terminology; interfaces remain design work |
| `work/designs/open/storyteller/VISION.md` | Dec 3 simple call when sufficient, optional assistance, proposes not commits | Campaign, Library, AI-D01 | preserve, no mandatory pipeline; reconcile future retrieval techniques with owner |
| `work/undertakings/open/human-ownership-renewal/RESET-RECORD.md` | pre-demolition SHA `8e337b2eeac313f990cd15f4e53374b700c7523d`; retired first playable, removed research/evidence, preserved raw visions and obligations | docs hub, current renewal | canonical recovery map for historical links; do not treat it as current implementation evidence |
| `work/designs/archive/whole-wiki-integration/README.md` | prior E5 editorial acceptance 2026-11-30; old architecture and route work | tooling README | preserve as historical research; not proof after reset |

Coverage: exact selected paragraphs and/or headings in listed product articles, three working vision drafts, indexes, reset record, and relevant rule/tool source excerpts. Remaining product paragraphs, all admin articles, detailed runbook execution contracts, per-file work/archive review and code-adjacent technical correctness require bounded follow-up. Duplicate *claim* observations: exact fork semantics repeated in vision/concepts/continuity/Library; consent/time rules in vision/time/actions; authority split in concepts/vision/library/Storyteller. Keep concise summaries for orientation, designate one detailed owner and link rather than erase useful context. No exact duplicate-content census performed.

## Broken-path sample (not a link-check PASS or exhaustive list)

Read 10 files at the inspected SHA and matched simple inline relative Markdown link paths against the recursive Git tree, excluding fragment-only links, external URLs and absolute paths. This is path existence only (no heading parsing, no reference-style links, no external verification); 57 per-source distinct missing paths across this sample (35 across 9 product articles, 22 in STATUS). All reviewed product articles in this sample have missing paths. Examples and dispositions:

| Origin | Missing distinct destinations | Representative actual missing paths (repository relative) |
| --- | ---: | --- |
| `docs/product/foundations/vision.md` | 2 | `docs/technical/engine/lifecycle-and-compatibility.md`, `work/designs/backlog/shared-play/README.md` |
| `docs/product/foundations/concepts.md` | 5 | `research/authored-scenarios/execution-language.md`, `docs/technical/storyteller/canonical-documents-and-packages.md`, `docs/technical/storyteller/request-context-and-cost.md`, `docs/technical/storyteller/operation-and-controller.md`, `docs/technical/engine/chronology-and-activities.md` |
| `docs/product/gameplay/time-and-autonomy.md` | 6 | `docs/technical/engine/chronology-and-activities.md`, `docs/technical/engine/ticks-and-tags.md`, `docs/technical/engine/calendars-and-world-time.md`, `docs/technical/storyteller/versioned-settings.md`, `docs/technical/engine/authority-and-transitions.md`, `docs/technical/engine/mechanics-and-capabilities.md` |
| `docs/product/storyteller/library-and-workbench.md` | 7 | `docs/technical/storyteller/canonical-documents-and-packages.md`, `work/designs/open/library-and-workbench/OWNER-ACCEPTANCE.md`, `docs/technical/storyteller/generation-and-publication.md`, `docs/technical/storyteller/operation-and-controller.md`, `docs/technical/storyteller/context-selection-and-recall.md`, `docs/technical/storyteller/prompts-and-tools.md`, `docs/technical/storyteller/context-and-memory.md` |
| `docs/product/gameplay/continuity.md` | 2 | `docs/technical/storyteller/canonical-documents-and-packages.md`, `docs/technical/engine/lifecycle-and-compatibility.md` |
| `docs/product/storyteller/memory-and-continuity.md` | 4 | `docs/technical/storyteller/context-and-memory.md`, `docs/technical/storyteller/context-selection-and-recall.md`, `research/product-reality/ECONOMICS-2026-11-18.md`, `docs/technical/storyteller/canonical-documents-and-packages.md` |
| `docs/product/experience/play-and-decisions.md` | 3 | `packages/domain/campaign-authority/README.md`, `work/changes/archive/2026-11/experience/2026-11-22--cl01-terminal-player-client/CHANGE.md`, `docs/technical/client/presentation-runtime.md` |
| `docs/product/gameplay/actions-and-commitments.md` | 2 | `docs/technical/engine/authority-and-transitions.md`, `docs/technical/engine/mechanics-and-capabilities.md` |
| `docs/product/README.md` | 4 | `research/product-reality/CLAIM-REGISTER-2026-11-18.md`, `research/player-experience/README.md`, `work/designs/backlog/shared-play/README.md`, `work/designs/backlog/player-replay/README.md` |
| `STATUS.md` | 22 | includes `work/undertakings/open/first-playable-campaign/OVERVIEW.md`, `evidence/README.md`, `evidence/runs/2026-11-29-durable-execution-e1.md`, `docs/technical/platform/execution-and-delivery.md`, `evidence/runs/2026-11-30-document-versioning-e1.md` |

Recovery rule: for a still-applicable authority, link its verified present owner; for historical rationale/proof, verify the specific path/anchor exists at a full SHA before converting to an immutable URL; if no successor is selected, keep an explicit trace/design note rather than invent a replacement. The reset record identifies `8e337b2eeac313f990cd15f4e53374b700c7523d` and docs entry identifies `a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3` as recovery candidates; individual historical paths have not all been checked. No deletion authorization.
