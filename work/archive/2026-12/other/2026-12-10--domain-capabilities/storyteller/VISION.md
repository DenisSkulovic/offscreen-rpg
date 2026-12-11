# Storyteller | low-resolution replacement vision

**Wave V clarification (2026-12-05):** [Library](../document-collections/PROPOSAL.md) and [Workspace](../workspace/PROPOSAL.md) are separate generic capability investigations. Storyteller composes them, supplies game-specific knowledge interpretation and selected proposals, and cannot publish authoritative state. [DOM-D01](../game-domain-decomposition/PROPOSAL.md) owns the game responsibility map; [FND-D01](../foundation-integration/PROPOSAL.md) coordinates the remaining real-consumer foundation gaps. The merged Wave IV Agents harness is available at bounded scope; Models is private and funded/durable production activation remains held. Historical text below is not proof of runtime readiness or final package ownership.

**Standing (2026-12-03):** Owner-agreed working direction for the domain reset, following the [Library and Workbench vision](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/designs/open/library-and-workbench/VISION.md). This is a conceptual responsibility checkpoint, not a defended technical architecture, implementation commission, deletion authorization or supersession of existing contracts.

## Purpose

The Storyteller is the creative intelligence of Offscreen RPG: an AI-powered writer with a library, a private working desk, creative instructions and knowledge of the current game situation. It collaborates with the player to develop a playable story. It is not the game engine, an immortal chat, a provider adapter or a new agent framework.

## Responsibilities

| Responsibility      | What it means                                                                                                                             |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Missions            | Define a writing assignment and its expected result.                                                                                      |
| Context             | Assemble a small, relevant starting orientation from captured campaign state, player intent, exact knowledge views and creative settings. |
| Agent configuration | Define writer and optional assistant roles, instructions, tools and expected outputs using generic agent execution.                       |
| Tools               | Expose meaningful storytelling capabilities by delegating to the domain that owns each operation.                                         |
| Creative direction  | Interpret voice, themes, rhythm, initiative, storytelling form, world material and effective invention permissions.                       |
| Proposals           | Interpret and validate model output into a structured narrative proposal for Campaign admission.                                          |

A mission may open a story, continue an admitted choice or resolved event, report an already committed outcome, or later maintain memory. Opening and continuation are the recommended initial replacement scope; other missions are future capabilities, not mandatory new pipelines. Reported outcomes cannot be rewritten by narration.

## How the writer works

```text
Campaign facts + player intent + creative settings + pinned Library
                              |
                      Storyteller mission
                              |
             Generic agents + domain tools + Workbench
                              |
           Narration / choices / proposed knowledge changes
                              |
                    Campaign admission and publication
```

A simple continuation may need one model call. A difficult callback may justify additional bounded investigation, exact source reading, draft revision or an optional assistant with a separable research question. These are choices inside the same general capability, not compulsory stages. An admitted quiet routine need not invoke a model at all. No fixed researcher/planner/critic chain, permanent NPC agents, mandatory drama or compulsory ending.

Tools may browse, search and read Library documents; create, edit and inspect private drafts through Workbench; inspect authorized campaign facts; request bounded assistance; or submit a proposal. Tools use trusted application scope and validated model inputs. They delegate actual domain operations; they never grant unrestricted publication, spending or game-state mutation.

Memory comes from exact current campaign facts, persistent Library documents and history, selected mission context, and temporary agent messages. Keep these distinct. Search hits are leads, not proof; a no-match does not establish absence. Prefer current admitted facts and inspect exact historical sources when necessary. Promote meaningful identities or lore selectively and propose only relevant active-scene cues. Private possibilities, attributed beliefs and admitted facts remain distinct. No full-library prompt dump or independent Storyteller persistence engine.

## Ownership and dependencies

| Owner                                            | Responsibility                                                                                           |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Storyteller                                      | Domain mission definitions, context selection, prompts/skills, tool adapters and proposal interpretation |
| Library / Workbench                              | Authorized versioned knowledge and durable private document staging                                      |
| Agents (`@offscreen/agents`)                     | Generic agent iteration, tool execution and execution limits                                             |
| Models (`@offscreen/models`)                     | Authorized model calls, provider adapters, normalized usage and provider recovery                        |
| Commerce                                         | Entitlements, spend authorization and financial settlement                                               |
| Campaign                                         | Authoritative game information, mechanics, progression, admission and canonical publication              |
| Application / worker and workflow infrastructure | Durable execution and composition across owners                                                          |

Storyteller proposes; Campaign decides what becomes authoritative. A choice represents a distinct intention, not a disguised predetermined outcome. Prose cannot award resources, settle checks, advance time, act for a player without admitted permission or establish a private plan as fact. Honor the effective canon-invention ceiling and selected creative profile independently of model tier or spend limits. The writer may propose developments when permitted, but cannot force the player or guarantee an arc. Publish selected descriptive changes and the corresponding scene coherently through Campaign; failed or uncertain publication cannot be treated as success.

The working package direction is `packages/domain/storyteller`. Prefer cohesive ordinary modules for missions, context, agent definitions, prompts, tools and proposals; these are responsibilities, not mandated folders. Reuse generic AI capabilities; do not rebuild their lifecycle, provider retries, accounting, tool dispatcher or workflow runtime here. The current Agents/Models foundations are bounded, not proven production-ready: identify real missing generic capabilities later rather than duplicate them. The diagram is conceptual, not an import graph; exact dependency directions and application composition remain open, without circular package dependencies.

## Deliberately unresolved / next

No exact schemas, TypeScript signatures, agent topology, prompt layout, storage model, execution or recovery protocol, resource limits or implementation packets are selected. Advanced retrieval, multi-agent research and dedicated memory maintenance are not initial prerequisites. Existing permissions, privacy, provenance, durability, financial and correctness guarantees remain mandatory.

Next capture Campaign at the same resolution, then reconcile responsibilities, actual consumers, data/migrations, in-flight work and exact removal scope before separately authorizing deletion. Preserve historical evidence without treating the rejected source or its detailed design as the default replacement blueprint. Refine the first useful playable slice with readable representative code before expanding construction.

## Sources

- Product: [behavior and quality](../../../../../../docs/product/storyteller/behavior-and-quality.md), [memory and continuity](../../../../../../docs/product/storyteller/memory-and-continuity.md), [profiles and settings](../../../../../../docs/product/storyteller/profiles-and-settings.md), [shared concepts](../../../../../../docs/product/foundations/concepts.md).
- Existing [AI family](../../../../../../packages/ai/README.md) and [Agents](../../../../../../packages/ai/agents/README.md) describe current ownership and bounded foundation standing; they are not proof of successor integration.
- The [archived Storyteller Mission E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/3d1c7b381e3695fa0bbcf0a10d042e2837d43f33/work/designs/archive/storyteller-mission/README.md) remains historical acceptance evidence for its exact scope. This checkpoint does not alter its standing or activate a new technical Design.
