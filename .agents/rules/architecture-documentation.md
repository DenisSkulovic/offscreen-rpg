# Architecture documentation

**Owns:** what the architecture description in `docs/architecture/` is for, its authority, how to choose and draw views, how it is kept current, and how to audit it. **Does not own:** what `docs/architecture/` must hold ([documentation requirements](../../docs/REQUIREMENTS.md#required-behavior), DOC-25 to DOC-35 and DOC-69), the other technical document types and the three layers ([technical documentation](technical-documentation.md)), current-state editing and page structure ([documentation](documentation.md)), or how agents enforce the architecture in plans, code and reviews ([architecture boundaries](architecture-boundaries.md)).

Read this before writing, restructuring or reviewing the architecture description, before a change that alters the system's structure, and before auditing `docs/architecture/` for compliance. An audit applies the rules below; it does not substitute the auditor's own idea of good architecture documentation.

## What the architecture description is

The architecture description (ISO/IEC/IEEE 42010) records the fundamental structure of the system: its elements, their relationships and responsibilities, and the principles that govern its design and evolution. Its outline follows arc42; its diagrams follow the C4 model.

- **It is the binding design for structure.** The selected decomposition, the ownership of state, the dependency direction and the trust boundaries bind construction. Code that contradicts it is a defect, or the description is stale; either way it is repaired, not tolerated.
- **It states no requirements.** It explains how the design meets the [system requirements](../project/PROJECT.md#places) and links them. A _must_ about required behavior belongs to a requirement set.
- **It changes through decisions.** A change to a principle or a fundamental choice needs an accepted decision record or an accepted design, which the view then links. Describing what the current source already does needs no decision.
- **It describes the current source.** A target appears only as described under [current and target](#current-and-target).

## Views

Each view exists because a reader has a concern it answers. A concern without a view is a gap; a view that answers no listed concern is clutter. The views, their readers, and what each contains and excludes are [DOC-25](../../docs/REQUIREMENTS.md#required-behavior); changing the set is a change to the documentation requirements.

Quality scenarios are the bounds in the system requirements and are not repeated here. A constraint chosen by the owner is a decision record; a constraint imposed from outside (a provider's terms, regulation) is a system requirement.

## Elements and diagrams

The obligations are [DOC-25 to DOC-27, DOC-29, DOC-30 and DOC-69](../../docs/REQUIREMENTS.md#required-behavior). In practice:

- **One model, many views.** Name an element once and reuse the name everywhere; a reader follows it from context to building blocks to a runtime flow.
- **Stop at C4 level 3.** Inside a unit, the [services and folders](service-structure.md#the-folder-list) of its requirement set and the code take over. Never draw code-level diagrams.
- **Mermaid,** so diagrams render in Git and change in the same diff as the text. A notation that is not obvious gets a legend. A diagram is never the only statement of a responsibility or a trust boundary.

## Current and target

Current is the default and describes the source on `main`; a target needs the labelling of [DOC-31](../../docs/REQUIREMENTS.md#required-behavior). A target without a transition owner is a risk entry, not a view. Retired architecture is not described: Git is its history.

## Keeping it current

- **Same change.** A change that adds, removes or moves a building block, changes state ownership, a dependency direction, a trust boundary, a consequential runtime flow or a deployment mapping updates the affected views in the same change. Its absence is incomplete work, not a later documentation task.
- **Fitness functions.** A principle that can be checked automatically names its check (for example dependency direction through the [dependency rules](../project/PROJECT.md#commands)). A principle that cannot be checked is marked review only and is checked by [architecture boundaries](architecture-boundaries.md) during review.
- **Traceability.** [DOC-33 and DOC-34](../../docs/REQUIREMENTS.md#required-behavior): every concept and flow links the system pages whose guarantees it keeps, and every system page is linked from a view other than the README.

## Content that belongs elsewhere

The [technical documentation table](technical-documentation.md#content-that-belongs-elsewhere) applies. In particular: requirements go to their requirement set, reasoning to the decision record, configuration and schemas to the source, commands to runbooks, standing and evidence to issues and verification records, and planned increments to the epic or its milestone.

## Compliance audit

An audit of `docs/architecture/` checks statements DOC-7 to DOC-10, DOC-25 to DOC-35 and DOC-69 and the invariants DOC-63 to DOC-67 of the [documentation requirements](../../docs/REQUIREMENTS.md), and reports each failure as a finding: file, heading, statement ID, the offending text and its target home. The [document check](../project/PROJECT.md#commands) proves the tested statements; the auditor checks those marked `(inspection)`, spot-checking DOC-35 at least for the building blocks against the list of workspaces, the package manifests and the infrastructure source. Material content may never be deleted to pass the audit; it moves to its home.

**Search leads** for DOC-26 and DOC-31. Each hit is dispositioned; a hit is not itself a verdict, and absence of hits does not prove compliance:

```bash
rg -n -i '\b(must|shall|never)\b' docs/architecture
rg -n -i '\b(target|planned|future|retired|historical|former|previous)\b' docs/architecture
rg -n '(evidence/|research/|/blob/[0-9a-f]{40}/)' docs/architecture
```

**Result.** The architecture description is compliant when it has no open finding.
