# Campaign | low-resolution replacement vision

**Wave V clarification (2026-12-05):** The responsibility inventory below is product input, not a mandate to keep one umbrella package. [DOM-D01](../game-domain-decomposition/PROPOSAL.md) will discover and recommend game package boundaries; [CAM-D01](PROPOSAL.md) investigates the cohesive Campaign slice in parallel. Generic [Library](../document-collections/PROPOSAL.md) and [Workspace](../workspace/PROPOSAL.md) are independent. Retain existing publication/history/authority constraints; exact ownership and future supersession require design convergence and owner acceptance.

**Standing (2026-12-03):** Owner-agreed working direction for the domain reset, alongside [Library and Workbench](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/designs/open/library-and-workbench/VISION.md) and [Storyteller](../storyteller/VISION.md). This is a conceptual responsibility checkpoint, not a defended technical architecture, implementation commission, deletion authorization or supersession of existing contracts.

## Purpose

A campaign is a persistent playable story with configuration, history, a current situation, knowledge and opportunities for player participation. The story is the central entity, not a character. A campaign may follow an individual, ensemble, institution, place or changing viewpoint. No mandatory protagonist, character sheet, inventory, combat, map, precise clock or compulsory ending.

## Responsibilities

| Responsibility           | What it means                                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------------------- |
| Campaign management      | Create, list, open, configure and finish stories; manage identity, ownership and lifecycle.               |
| Configuration            | Effective creative settings, player participation, pinned world/rule references and enabled capabilities. |
| Scenes and history       | Current published situation and exact inspectable history of committed publications.                      |
| Decisions                | Offer distinct intentions, accept the authorized current choice and prevent stale or duplicate actions.   |
| Game state and mechanics | Maintain authoritative fictional state and resolve supported executable rules where enabled.              |
| Publication              | Admit narrative proposals and selected Library changes as a coherent game outcome.                        |

## Core gameplay loop

```text
Player intent -> Campaign accepts a valid decision
                  | authoritative context / applicable settled facts
                  v
              Storyteller <-> Library / Workbench
                  | narrative proposal
                  v
              Campaign validates and publishes
                  | new committed situation and available intentions
                  v
                Player
```

Opening starts with a verbatim Story Prompt or a prepared experience instead of a prior choice. A choice is a meaningful intention, not a disguised predetermined outcome. Campaign owns authorization and admission; Storyteller proposes, not settles protected state. Where mechanics are supported, distinguish offered intent, admitted work, committed outcome and narration; no prose-only mechanical mutation. The exact ordering of future timed or mechanical work is not selected by this diagram.

A dramatic scene may span multiple turns and publications. Do not invent a mandatory start/end state machine or require a fixed number of choices. A published boundary retains the narration, relevant choices, effective pins, exact Library view and applicable game-state checkpoint needed to reconstruct history as it was. History inspection is not live play: no provider call, reroll, fictional time advance or inference spend. Future forks start from an exact committed boundary with independent later state, not from mixed historical/current facts or copied external jobs.

Publication must preserve the admitted relationship between scene, selected descriptive changes and authoritative state. Pending, refused or uncertain operations cannot replace the last committed passage or be reported as success. Duplicate submissions cannot produce duplicate effects. Historical offers cannot execute. Preserve the existing selected E1 rule that a terminal rejected admitted operation retains its consumed boundary; no implicit regeneration, alternative choice or silent reroll. Explicit repair/retry experience and implementation remain to be designed.

## Initial playable replacement

Recommend the existing narrative-only solo milestone: custom or prepared creation, opening, current scene, continuation by exact offered intention, durable history, reload/resume, approved Library changes and ownership enforcement. Preserve the full supported 24,000 UTF-16 code-unit prompt/customization without truncation. No compulsory model call for ordinary reads or idle time. Solo means one human participant, not a permanent one-character ontology.

Defer precise clock, dice, combat, typed inventory, economic simulation, autonomous activities, scheduled world events, historical forking, multiplayer, free-text gameplay actions and advanced campaign migration. Optional mechanics must not become prerequisites for narrative play. Add concrete supported capabilities when needed, not a hypothetical universal mechanics framework. When enabled in a later scope, rules and time are authoritative; unsupported operations refuse rather than improvise. Precise clock participation is independent of real-time pace. Descriptive Markdown never settles protected resources, rolls or clocks.

## Ownership and dependencies

| Owner                           | Responsibility                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------------- |
| Campaign                        | Game meaning, ownership, configuration, decisions, state, history, admission and publication |
| Storyteller                     | Creative assignments, context selection, domain tools and proposals                          |
| Library / Workbench             | Versioned knowledge, exact access and private provisional edits                              |
| Application / worker / Temporal | Cross-owner orchestration and durable asynchronous execution                                 |
| Agents / Models / Commerce      | Generic agent execution, provider calls, spend authorization and settlement                  |
| Database / Documents / Storage  | Generic persistence, versioning and transaction capabilities                                 |

Working package direction: one cohesive `packages/domain/campaign` for the core game domain, with ordinary modules for lifecycle, settings, scenes, decisions and publication; optional mechanics grow when justified. These are responsibilities, not mandated directories. Campaign should not become a generic workflow engine, job scheduler, provider recovery layer or second Library. The disposition of current story-execution and other domain packages remains an investigation, not an accepted removal list. Avoid circular package dependencies; application composition and exact imports are open.

## Next step and limits

All three core visions are now captured at low resolution. Next reconcile actual domain packages and supporting owners, consumers, data/migrations, historical contracts, in-flight work and safety obligations. Decide exact removal scope separately before deleting rejected active implementations. Preserve Git history and necessary evidence, not incidental old machinery. No new tables, signatures, state machines, execution protocols, migration plans, implementation packets or runtime activation are authorized by this checkpoint. Refine the smallest playable slice using readable representative code before expanding construction.

## Sources

- [Product vision](../../../../../../docs/product/foundations/vision.md), [shared concepts](../../../../../../docs/product/foundations/concepts.md), [play and decisions](../../../../../../docs/product/experience/play-and-decisions.md).
- [Continuity](../../../../../../docs/product/gameplay/continuity.md), [rules](../../../../../../docs/product/gameplay/rules.md), [actions and commitments](../../../../../../docs/product/gameplay/actions-and-commitments.md), [time and autonomy](../../../../../../docs/product/gameplay/time-and-autonomy.md).
- Existing D04 narrative-only ratification and technical contracts retain their standing pending explicit supersession; no claim of replacement realization or qualification.
