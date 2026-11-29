# Storyteller

Offscreen RPG treats the Storyteller as a **writer with persistent knowledge**, not as the game's authority and not as an immortal chat. You read for prose, consequence, and continuity; the application decides what becomes mechanically true, what may be spent, and what enters canon. This hub maps the product contract as selected: where craft lives, how memory and profiles shape a turn, how the Library and Workbench feed investigation, and where epistemic rules and spend boundaries sit outside the writer's voice.

If you already know tabletop play, the split is familiar: the Storyteller may propose richly; **admission** is the gate that publishes one coherent outcome. What follows routes the **current selected contract** documented in the sibling articles and in [Gameplay and Storyteller concepts](../foundations/concepts.md)—not a superseded proposal from an earlier doc generation.

## How the Storyteller works

A Storyteller **mission** (also called a task in technical contracts) begins from a small **pinned orientation**: exact source roots and situation facts the turn may treat as starting evidence. From those roots the writer may inspect the versioned **Library**, compare revisions, load **writing skills**, keep notes on a reconstructable **Workbench** (product vocabulary for the private technical Workdesk, not a player-visible workspace), revise drafts, and—when the turn needs it—delegate a **bounded** research or editorial question to an optional assistant. The mission ends in a **proposal**: scene text, offers or intentions, and any source changes that should accompany them. **Game Authority** runs **admission**; refused or amended material never silently becomes fact.

Nothing in this hub is a runtime graph. The diagram below is **conceptual**: it shows how product meaning flows from evidence to publication, not which service calls which API today.

```mermaid
flowchart LR
  subgraph pinned["Pinned roots"]
    L[Library revisions]
    S[Scene / branch state]
    P[Profile & campaign pins]
  end
  subgraph writer["Storyteller craft"]
    W[Investigate & draft]
    D[Optional bounded delegate]
  end
  subgraph gate["Authority"]
    R{Admission}
  end
  L --> W
  S --> W
  P --> W
  W --> D
  D --> W
  W -->|proposal| R
  R -->|publish| C[Playable continuity]
  R -->|refuse or amend| X[No new canon]
```

**Craft**—voice, initiative, ordinary life, falsifiable principles—is owned by [Behavior and quality](behavior-and-quality.md). **Memory**—branch truth, promotion, retrieval versus creative exploration—is owned by [Memory and continuity](memory-and-continuity.md). **Taste and permission to invent**—eight distinct control meanings, canon invention domains, changes mid-campaign—live in [Profiles and settings](profiles-and-settings.md). **Authored knowledge and private preparation**—Library shelves, prepared experiences, skills, proposal-to-publication boundaries—live in [Library and workbench](library-and-workbench.md).

**Authority and spend** stay split from voice. The writer does not award mechanical results, reroll checks, spend past policy, or treat model franchise memory as supplied canon. Provider rounds and tool use are bounded by explicit policy; details sit in [Behavior and quality](behavior-and-quality.md#authority-limits) and the technical [provider and budget boundary](../../technical/storyteller/operation-and-controller.md#provider-and-budget-boundary). **Epistemic rules**—what counts as branch truth, belief, evidence, and possibility—are shared with gameplay in [Knowledge and perspective](../gameplay/knowledge-and-perspective.md#context-and-cost); the Storyteller must not collapse those distinctions when retrieving or promoting lore.

### Illustrative positive (not demonstrated)

*Illustrative specimen only—not live acceptance or a guaranteed code path.*

Months earlier, play **admitted** a fisherman’s promise: exact wording in a published passage, a promoted identity, and a thread cue on the active scene. The player returns on a quiet morning with no new model call while a prepared routine finishes. When the next **continuation mission** runs, pinned roots include the branch’s current relationship facts and the Library revision that still carries the promise text. The writer opens the exact source, paraphrases only as a lead, and drafts a scene where the debt surfaces in dialogue—not because the router “remembered,” but because **admission-backed evidence** and selective retrieval routes in [Memory and continuity](memory-and-continuity.md#selected-retrieval-routes) support that shape. Publication still passes through admission; the promise does not become canon from draft prose alone.

### Negative

**Do not** treat the application’s retrieval or context **router** as its own product policy: a separate layer that guarantees recall, ranks truth, or replaces the articles above. **Do not** read investigative tooling, optional delegation, or bounded memory questions as a **general agent** that already runs every turn with fixed rounds, a permanent NPC cast, or autonomous publication. Those are failures of the selected contract, not shortcuts around [Behavior and quality](behavior-and-quality.md#investigative-writing-revision-and-delegation) and [Gameplay and Storyteller concepts](../foundations/concepts.md#the-storyteller-and-game-authority).

## Find the governing knowledge

Use this table as a **question-led map**. Each row points at the owner of the answer; this page does not restate executable rules.

| If you are asking… | Start here |
| --- | --- |
| What may the writer invent, refuse, or delegate? | [Behavior and quality](behavior-and-quality.md) |
| What must stay true on this branch, and how is history inspected? | [Memory and continuity](memory-and-continuity.md) |
| How do profile, campaign direction, and canon invention interact? | [Profiles and settings](profiles-and-settings.md) |
| Where do sources, drafts, skills, and publication boundaries live? | [Library and workbench](library-and-workbench.md) |
| What do shared terms (mission, admission, Library, Workbench) mean? | [Gameplay and Storyteller concepts](../foundations/concepts.md) |
| What is true, believed, evidenced, or merely possible—and what does recall cost? | [Knowledge and perspective](../gameplay/knowledge-and-perspective.md) |
| What is implemented, partial, or still unproved? | [STATUS](../../../STATUS.md) |

**Technical contracts** (routes only—guarantees stay in those documents): [Storyteller operation](../../technical/storyteller/operation-and-controller.md), [generation and publication](../../technical/storyteller/generation-and-publication.md), [context and memory](../../technical/storyteller/context-and-memory.md), [canonical documents and packages](../../technical/storyteller/canonical-documents-and-packages.md), [context selection and recall](../../technical/storyteller/context-selection-and-recall.md#storyteller-facing-memory-tools).

Distinguish three kinds of material you will meet across those links:

- **Selected target** — product meaning selected for the product; may exceed what STATUS lists as realized.
- **Illustrative specimen** — dated offline rehearsals, proposed evaluation families, or labeled examples that show a shape without certifying live play.
- **Source and evidence** — committed behavior described in STATUS, focused test receipts, and technical pages that record scope and negatives.

## Evidence and limits

Sustained multi-turn creative quality and long-horizon memory remain **unproved** in [STATUS](../../../STATUS.md). The Storyteller row there still describes legacy exploratory work and partial durable execution—not an accepted creative experience or a generic agent. Scoped fake-provider and replay evidence is valuable **source**; it is not a waiver of the product limits above.

When you need proof boundaries rather than philosophy, read [supported behavior and evidence limits](../../technical/storyteller/operation-and-controller.md#supported-behavior-and-evidence-limits) and the evaluation section of [Behavior and quality](behavior-and-quality.md#evaluation-and-evidence). Multi-day narrative acceptance families stay **proposed and blocked**; remembered-promise and quiet-breakfast rehearsals are **dated offline specimens**, not demonstrations of production play.

This hub is a **route map**. It does not introduce a new runtime, a router-as-policy, or a standing general agent. For player-facing promises—entry, play, return—use the [Experience hub](../experience/README.md). The Storyteller articles own writer craft and continuity, not the whole reader shell.