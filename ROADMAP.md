# Roadmap

**Owner strategy, not a work selector.** The label [`selected`](https://github.com/DenisSkulovic/offscreen-rpg/issues?q=is%3Aopen+label%3Aselected) on a GitHub issue holds the selection, and each [issue](https://github.com/DenisSkulovic/offscreen-rpg/issues) holds its plan and dependencies. [STATUS](STATUS.md) distinguishes demonstrated maturity from this direction.

## Current direction | first increment of Storyhand

Storyhand is story co-creation with a writer, the Storyteller ([product specification](docs/product/README.md)). The first increment proves one continuing story for one participant, not another disconnected infrastructure demo. The earlier first-playable programme is retired ([STATUS](STATUS.md)); this section is the scope that replaces it, and the label `selected` selects the work.

**In the first increment** (narrative only, one participant per story):

- A story begins from one Story Prompt of up to 24,000 characters, kept without truncation; a story preset can fill it with a ready-made prompt.
- The participant reads the current passage, continues it by choosing one of the offered options, and reopens the same history after a reload or on return.
- The Storyteller works from the story's Library, and its admitted changes to the Library are kept with the passages they produced. Only the story's owner reaches it.
- A failed step can be retried explicitly, and a blocked opening restarted without regenerating what was already prepared; a retry never produces a second continuation or a second charge.
- The first journal is modest: history in pages, newest first, with **Load older** until direct seeking exists, no generated synopsis, and an explicit way back to the current passage.
- The Storyteller works with one profile per story. The opening and each continuation are separate steps, and each passage offers between two and five distinct options (a count for this increment, not a product rule). There is no free text, no automatic ending, and nothing is generated while the participant is away.
- One story Library plus up to four mounted reference Libraries form the Storyteller's exact sources. Automatic source upgrades, public editing, branching and semantic retrieval are not part of this increment.

**What it should demonstrate.** A visitor reaches a first passage quickly, makes a meaningful choice and returns to a coherent continuation; a fact remembered from long ago changes a later passage ([long callback](docs/product/scenarios/long-callback.md)). The aim is a hosted link from a CV or portfolio that shows sound abstraction, persistent state, background execution, model orchestration, context management and cost control through the story itself. Reading the repository is optional. No provider spend follows from this page.

**Not in the first increment:** a story clock, dice, combat, inventory, an economy, autonomous activities, scheduled events, forks, several participants, steering in a participant's own words, a visual overhaul, hosted release and payments.

**Later, unscheduled.** Co-op stories with a small group are the next ambition: not cancelled, not built and not required by the first increment. Clock-based story life, large shared worlds, the operator back office and rules families are [put off](https://github.com/DenisSkulovic/offscreen-rpg/issues?q=is%3Aopen+label%3Alater).

## Selected and still binding

- Product intent and technical contracts govern the design; code and tests show realization. No passing fixture or diagram is general product acceptance.
- Retain sound, evidenced mechanisms; evolve or replace exploratory implementations only through the selected contracts and actual source review. The modular-monolith choice in [D-0001](docs/decisions/0001-modular-engine.md) has a revisit rule; the standing authority restriction survives changes of process/package shape. [D-0002](docs/decisions/0002-react-next-client.md) records the client choice; its current [client owner](.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages) owns subsequent selected boundaries.
- Separate commands, events and Workflow execution from authoritative committed facts. Keep privacy, authorization, concurrency, idempotency, durable recovery, migration and financial integrity throughout. Do not use a green Pod count as evidence of a playable story.
- Maintain documentation as part of material Changes. E1–E5 wiki renewal is accepted and closed; [E5](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/whole-wiki-integration/README.md) is archived and was never a First Playable dependency. Neither documentation nor a roadmap authorizes a live operation.
- The owner aims to understand the responsibilities, failure modes, alternatives and proof of every system introduced. Use scoped experiments and real evidence proportionate to risk; expand infrastructure only for a demonstrated or selected need. Coding-agent spend and Storyteller provider spend are separate permissions.
- Chamber remains a developer fixture/rehearsal environment, not a participant feature. Public hosting, real customer data, production Support/raw prompt grants and live inference require their own authority.

## Current owner priority | 2026-11-19: distributed architecture laboratory

**Historical strategy, superseded as the active focus by First Playable.** The [original November 19 roadmap](https://github.com/DenisSkulovic/offscreen-rpg/blob/21e133837603bc44cffe87eb5d40b3c9aaeca157/ROADMAP.md#current-owner-priority--2026-11-19-distributed-architecture-laboratory) records infrastructure learning, service separation, service/event ownership, bounded resilience experiments and the earlier documentation pause. Retain the rationale and negative scope, not its obsolete execution order. The [system requirements](docs/system/README.md) remain the contract route; the [verification catalog](infra/verification/CAPABILITIES.md) records actual capability evidence. [ARCH01](https://github.com/DenisSkulovic/offscreen-rpg/blob/34e2b4fd8d9d9967e13311da3a938460b1a02244/work/changes/archive/2026-11/architecture/2026-11-19--arch01-distributed-target-contract/CHANGE.md), [ARCH02](https://github.com/DenisSkulovic/offscreen-rpg/blob/34e2b4fd8d9d9967e13311da3a938460b1a02244/work/changes/archive/2026-11/architecture/2026-11-19--arch02-service-ownership-and-event-contracts/CHANGE.md) and [ARCH03](https://github.com/DenisSkulovic/offscreen-rpg/blob/34e2b4fd8d9d9967e13311da3a938460b1a02244/work/changes/archive/2026-11/architecture/2026-11-19--arch03-branch-scoped-storyteller-knowledge/CHANGE.md) retain historical decision context, not a new commission.

## Distributed turn POC | gap-to-implementation program

[Original POC programme framing](https://github.com/DenisSkulovic/offscreen-rpg/blob/21e133837603bc44cffe87eb5d40b3c9aaeca157/ROADMAP.md#distributed-turn-poc--gap-to-implementation-program) and [dated source audit](https://github.com/DenisSkulovic/offscreen-rpg/blob/76e28a45dbddbbc551c7a3efb35691e7ba23c379/work/designs/archive/distributed-turn-poc/POC-READINESS-AUDIT-2026-11-19.md) are historical. [TURN03](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/changes/archive/2026-11/distributed/2026-11-19--turn03-full-distributed-forkable-turn-proof/CHANGE.md) was cancelled on 2026-11-27, not qualified; its architecture-specific proof is retired, not an active gate. [K8S10](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/changes/backlog/platform-operations/2026-11-19--k8s10-distributed-fault-and-load-harness/CHANGE.md) remains deferred. The First Playable programme owns the renewed integration and proof boundary. No paid or live work follows from this page.
