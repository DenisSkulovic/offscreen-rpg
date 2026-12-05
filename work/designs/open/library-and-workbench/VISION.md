# Library and Workbench | low-resolution replacement vision

**Historical input after 2026-12-05:** The combined package direction is superseded for investigation by [generic Library](../library/README.md) and [generic Workspace](../workspace/README.md). The game-specific vocabulary and joint ownership in the original text below describe consumer expectations, not generic API requirements. Preserve privacy, durability, exact history and atomic publication constraints in the new owner seams; no canonical policy is changed by this note.

**Location:** preserved from `work/designs/open/library-and-workbench/LOW-RESOLUTION-VISION.md` during HOR-ROOT-01 (2026-12-03).

**Standing (2026-12-03):** Owner-directed working vision for the domain reset. Capture the intended responsibilities of Library, Storyteller and Campaign before dismantling rejected implementations. This is the current starting point for new Library design discussion, not a defended technical architecture, implementation commission, deletion authorization or change to existing production guarantees.

## Purpose

Give the Storyteller a persistent, organized collection of story knowledge and a private place to work on changes. Think of a writer's document library with version history and a working area. Reuse the existing document-versioning, database and storage capabilities rather than build another version-control system.

## Library

A Library is an organized collection of versioned documents. Documents may describe characters, places, history, published passages, memories, rules, writing guidance or private possibilities. These are primarily documents with content and metadata, not separate technical subsystems for each category. A document has stable identity, exact revision and meaningful metadata (including role, visibility and provenance); folders and paths help navigation, not authorization.

The Library provides capabilities to create and organize collections; browse, read and find permitted documents; inspect earlier revisions; and access explicitly selected reference libraries. The precise search technique and internal representation remain open.

A campaign has its own evolving Story Library and may consult independently versioned, read-only world/rule reference libraries pinned to exact editions. Multiple campaigns may share those references without sharing their private or evolving knowledge. A newer reference edition must not silently change existing campaigns or historical scenes. A reference mount does not itself grant access. The current selected product scope is one Story Library and up to four direct reference libraries; do not extend it implicitly.

## Workbench

The Workbench is a private working area for one Storyteller mission, based on a specific knowledge view. It is durable across retries and process restarts, not a player-facing editor or a second canonical library.

It supports opening a workspace, drafting new documents, editing existing documents, staging removal from the new view, inspecting differences, keeping research notes, selecting changes for publication, and discarding provisional work. Scratch and unselected changes do not become canon. A staged removal never means destroying historical revisions.

The Storyteller proposes; Campaign authorizes and publishes the selected descriptive changes together with the corresponding scene in one coherent outcome. If admission refuses or the commit fails, no new canonical scene or Library state may become visible. An uncertain commit outcome must be resolved rather than guessed. Previously admitted knowledge remains historically accessible. Private possibility, attributed belief and admitted fact must not be conflated.

## Ownership and dependencies

```text
Storyteller (creative decisions, agent tools)    Campaign (game state, admission)
                     |                              |
                     +---------- Library -----------+
                                 | Workbench
                                 v
                 Document versioning / Database / Storage
```

| Owner | Responsibility |
| --- | --- |
| Library | Collections, document membership, metadata, pinned reference views, authorized access |
| Workbench | Private provisional document changes and their lifecycle |
| Document versioning | Exact document revisions and generic versioning behavior |
| Database / Storage | Transactions and generic persistence primitives / content bytes |
| Storyteller / Agents | Context choices, creative reasoning, agent tools and model execution |
| Campaign | Authoritative game state, scene progression and the publication decision |

Working package direction: keep Library and Workbench together in `packages/domain/library`, as cohesive internal responsibilities. No new service or mandatory new package. Library is independent of LLMs, prompts, agent execution, provider spend and game mechanics. A CLI or administrative consumer should be able to use it without initializing an agent. Markdown does not settle mechanical state, clocks, resources or financial effects. Authorization, privacy, exact historical views and transactional correctness remain mandatory.

## Deliberately unresolved

No tables, public TypeScript signatures, file layout, receipt/recovery protocols, resource limits, search/index algorithm, branching/merging mechanism, detailed authorization implementation or implementation packets are selected by this vision. Existing limits and safeguards are not waived by leaving their successor implementation unresolved. Advanced retrieval, collaborative editing and generalized history manipulation are not prerequisites for the initial replacement.

## Next step and design discipline

Finish similarly small Storyteller and Campaign visions; settle their boundaries and inventory actual consumers, dependencies and data/migration obligations before a separately authorized removal. Preserve Git history and necessary evidence, not rejected active source merely for reference. Review affected existing technical contracts and in-flight work before explicitly superseding them. Do not copy the existing implementation or the previous replacement proposal as the new architecture by default.

After the domain boundaries are clear, refine only the next useful slice: concrete product behavior, data and interfaces, representative readable TypeScript/SQL, then proportionate correctness and security review. Inspect actual code before expanding construction. Prefer ordinary vocabulary and existing capabilities; every new abstraction must have a concrete reason. Do not trade safety for smaller files or split complexity merely to improve line counts.

## Sources and status

- [Library and Workbench product intent](../../../../docs/product/storyteller/library-and-workbench.md) and [shared concepts](../../../../docs/product/foundations/concepts.md) retain authority for intended behavior.
- Previous detailed replacement proposal: recover at pre-demolition SHA `8e337b2eeac313f990cd15f4e53374b700c7523d` as `work/designs/open/library-and-workbench/REPLACEMENT-DESIGN.md` (historical input, not a requirement).
- The existing E1 ratification, applicable freezes, runtime proof status and authority boundaries are not changed by this checkpoint. No source, schema, deployment or provider operations are authorized.
