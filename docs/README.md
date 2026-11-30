# Documentation

Find the answer in its owning article, not in a second copy of the rule. The wiki describes the game and its engineering contracts; the source and dated evidence describe realization.

| I want to understand… | Start here |
| --- | --- |
| The game and player rights | [Product](product/README.md) · [Gameplay concepts](product/gameplay/README.md) |
| System guarantees and ownership | [Technical contracts](technical/README.md) |
| The big picture, visually | [Architecture Atlas](architecture/README.md) · [human tour](architecture/00-human-tour.md) |
| What actually exists and has been proved | [STATUS](../STATUS.md#2026-11-27--capability-maturity-baseline) · [evidence](../evidence/README.md) |
| The next real game milestone | [First Playable Campaign](../work/undertakings/open/first-playable-campaign/OVERVIEW.md) |
| Running a local checkout | [Runbooks](runbooks/README.md) · [owned developer environments](architecture/10-developer-environments.md) |
| How we develop and maintain it | [Engineering tour](../ENGINEERING.md) · [workflow](../WORKFLOW.md) · [repository structure](../REPOSITORY-STRUCTURE.md) |
| Planning or implementing a Change | [AGENTS](../AGENTS.md) · [work selection](../work/QUEUE.md) |

**Authority is not evidence.** Selected product behavior and technical invariants remain binding; a proposed design is not a norm. Implementation does not establish playability, affordability, live permission or acceptance. Consent, authoritative mechanical truth where enabled, and refusal of duplicate effects still apply. `wiki:find` labels headings individually; follow the actual owner and its exceptions rather than treating a search hit, proposal or status summary as permission.

For a cross-system or ambitious mechanic, check STATUS and the dated [product-reality claim register](../research/product-reality/CLAIM-REGISTER-2026-11-18.md). The latter is historical research, not a current census or policy. Missing evidence calls for an appropriately scoped test or design decision, not an implementation assumption.

## Storyteller evolution | fastest authoritative routes

Permanent owners distinguish selected targets, proposals and realization. [STATUS](../STATUS.md) and dated evidence describe actual coverage; integration alone does not prove acceptance.

| Question | Permanent owner |
| --- | --- |
| How does a player start? | [Entry and onboarding](product/experience/entry-and-onboarding.md#creation-information-architecture) |
| What is the Storyteller now? | [Product behavior](product/storyteller/behavior-and-quality.md#investigative-writing-revision-and-delegation) · [technical controller](technical/storyteller/operation-and-controller.md#two-loops) |
| What is the Library and exact source identity? | [Canonical documents and packages](technical/storyteller/canonical-documents-and-packages.md#product-commitment) |
| What tools, skills, Workdesk and assistants exist? | [Prompts and tools](technical/storyteller/prompts-and-tools.md#selected-compilation-and-tool-contract) |
| How does context stay small across long stories? | [Context selection and recall](technical/storyteller/context-selection-and-recall.md#what-source-enters-this-task) |
| What exactly is a published scene? | [Generation and publication](technical/storyteller/generation-and-publication.md#scene-publication-fence) · [engine state](technical/engine/authority-and-transitions.md#a-minimum-state-ledger) |
| How does an active scene fork? | [Lifecycle and compatibility](technical/engine/lifecycle-and-compatibility.md#forked-continuities) |
| What owns fictional time? | [Chronology and activities](technical/engine/chronology-and-activities.md) |
| What remains current legacy/runtime evidence? | [STATUS](../STATUS.md) |

## Visual introduction: follow a decision through the software

The [Architecture Atlas](architecture/README.md) separates three pictures: selected game authority, actual foundations and exploratory source, and First Playable convergence. Its detailed legacy click journeys cover [login](architecture/11-visitor-and-session.md), [creation](architecture/12-creating-a-story.md), [playing and forking](architecture/13-playing-and-forking.md) and [Admin](architecture/14-admin-tour.md). They are dated source maps, not the new application topology. The [historical distributed-turn audit](https://github.com/DenisSkulovic/offscreen-rpg/blob/76e28a45dbddbbc551c7a3efb35691e7ba23c379/work/designs/archive/distributed-turn-poc/POC-READINESS-AUDIT-2026-11-19.md) and [proposed zero-provider chaos experiment](architecture/09-chaos-and-zero-token-play.md) retain their own evidence and limitations.

Start here, then open the owner. Two steps should be enough for a scoped question.

| Question | Owner |
| --- | --- |
| How and why is this software developed with AI coding agents? | [Engineering System Tour](../ENGINEERING.md) · [Agent harness](../.agents/HARNESS.md) · [Change standard](../.agents/references/change-work-unit-standard.md) |
| What is the game, in one place? | [Vision](product/foundations/vision.md) |
| What exists today, and how mature is each area? | [STATUS maturity baseline](../STATUS.md#2026-11-27--capability-maturity-baseline). Maturity and proof are separate from selection |
| What is the generic execution foundation, and what is still unqualified? | [Agent Core](technical/platform/agent-core.md) · [native Temporal host](technical/platform/execution-and-delivery.md#native-temporal-host-foundation-durable-execution-e1) · [Agent Worker](technical/platform/agent-worker.md). Bounded proof and source acceptance, not a real campaign consumer |
| What is selected for the first Living Book POC, and what is not yet built? | [Historical POC record](../research/player-experience/README.md#living-book-poc-record) · [POC client boundary](technical/client/living-book-poc.md) · [status](../STATUS.md). Historical evidence, not current universal product architecture. No POC code is implied by these specs |
| What visual-system contracts are selected? | [Product requirements](product/experience/design-system-and-expression.md) · [Semantic design system](technical/client/semantic-design-foundation.md) · [Conditional scene production](technical/client/scene-direction-production.md) |
| Where is the broader creative and player-experience work? | [Deferred player-experience renewal](../work/designs/backlog/player-experience-renewal/README.md) · [historical research and specimens](../research/player-experience/README.md). No implementation authorization |
| Which developer-agent search and knowledge-graph tools were tried and declined? | [Retrieval experiments and decisions](../research/agent-practice/RETRIEVAL-EXPERIMENTS-2026-11-17.md) · [Cognee findings](../research/agent-practice/COGNEE-EVALUATION-2026-11-17.md). **Historical research, not product authority**; use `wiki:find --include-historic` for detailed searching |
| When does fictional time move, and what if I do nothing? | [Pace](product/gameplay/time-and-autonomy.md#pace) |
| Does a fictional deadline, such as the goblin scene, select a delegated choice? | [First playable scope](product/gameplay/time-and-autonomy.md#first-playable-scope) · [What it must not do](product/storyteller/behavior-and-quality.md#authority-limits) · [Decisions with deadlines](technical/engine/chronology-and-activities.md#decisions-with-deadlines). The scene is illustration. An unanswered decision stays open. A timed fallback stays Proposed/Blocked |
| Who may change dice, items and commitments? | [Rules](product/gameplay/rules.md) |
| What may the Storyteller invent, and what must it refuse? | [Behavior and quality](product/storyteller/behavior-and-quality.md) |
| What should the player see on return, and what is still a draft? | [Return and journal](product/experience/return-and-journal.md) · [shared play](../work/designs/backlog/shared-play/README.md) · [player replay](../work/designs/backlog/player-replay/README.md) |
| What engine are we building toward, and why not a chat that writes truth? | [Selected engine](technical/engine/selected-architecture.md) · [decision](decisions/D-0001--modular-engine.md) |
| Is the Kubernetes laboratory the game engine? | [Distributed learning target](technical/platform/topology.md#distributed-learning-target). Selected educational target. The engine remains [D-0001](decisions/D-0001--modular-engine.md). This index does not deploy the laboratory |
| Does the model have a bounded loop, and when must it stop? | [Controller](technical/storyteller/operation-and-controller.md) · [prompts and tools](technical/storyteller/prompts-and-tools.md) |
| What may staff see or change, and what is only proposed? | [Authority](product/admin/authority-and-governance.md) · [Player 360](product/admin/player-360-and-support.md) · [LiveOps](product/admin/gameplay-and-liveops.md) |
| What is a forensic turn, and what was the model shown? | [Turn capsule](technical/observability/identities-and-evidence.md#turn-evidence-capsule) |
| Is a proposed raw-artifact retention window already mandatory? | [Retention owner map](technical/observability/retention-and-access.md#owner-map). Unratified recommendation. A 90-day or 180-day candidate is not a production or legal grant |
| Where do hydration, cache and commands live? | [State and server boundary](technical/client/state-and-server-boundary.md) |
| How do I run a Chamber test without paying a model? | [Chamber fixtures](technical/lab/chamber-and-fixtures.md) · [local development](runbooks/local-development.md) |
| How do I operate the portfolio locally? | [Runbooks](runbooks/README.md) |
| Which source package owns a behavior? | [Package map](../packages/README.md) · [API routes](../apps/api/README.md#find-the-request-route) · [Story Engine operations](../packages/story-engine/README.md) · [Game mechanics](../packages/game/README.md#find-the-owning-rule). A product proposal is not a source owner |
| Is a selected product target already feasible? | [STATUS](../STATUS.md) · [product-reality claims](../research/product-reality/CLAIM-REGISTER-2026-11-18.md). Selection is not proof. The claim register adds no rule |
| What has been demonstrated, and which Change may be implemented? | [STATUS](../STATUS.md) · [strategy](../ROADMAP.md) · [work selection](../work/QUEUE.md) · [Change catalog](../work/changes/README.md) · [Tasks](../work/tasks/README.md) |

Subject maps: [product](product/README.md), [technical](technical/README.md), [runbooks](runbooks/README.md). Open policy that is not accepted lives under [work/designs](../work/designs/README.md). Dated observations live under [evidence](../evidence/README.md). Coding-agent rules live under `.agents/`, separate from in-game provider cost ([spending](technical/platform/spending-and-entitlements.md)).

Historical Change dossiers stay in `work/changes/archive/`. They are not the first place to read the current contract.
