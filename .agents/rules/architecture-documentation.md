# Architecture documentation

**Owns:** what the architecture description in `docs/architecture/` is, its authority, its views, element and diagram conventions, how it is kept current, and its compliance audit. [Technical documentation](technical-documentation.md) owns the other technical document types and the three layers (requirement, design, realization). [Documentation](documentation.md) owns current-state editing and page structure. [Architecture boundaries](architecture-boundaries.md) owns how agents enforce the architecture in plans, code and reviews.

Read this before writing, restructuring or reviewing the architecture description, before a change that alters the system's structure, and before auditing `docs/architecture/` for compliance. An audit applies the rules below; it does not substitute the auditor's own idea of good architecture documentation.

## What the architecture description is

The architecture description (ISO/IEC/IEEE 42010) records the fundamental structure of the system: its elements, their relationships and responsibilities, and the principles that govern its design and evolution. Its outline follows arc42; its diagrams follow the C4 model.

- **It is the binding design for structure.** The selected decomposition, the ownership of state, the dependency direction and the trust boundaries bind construction. Code that contradicts it is a defect, or the description is stale; either way it is repaired, not tolerated.
- **It states no requirements.** It explains how the design meets the [system requirements](../../docs/system/README.md) and links them. A _must_ about required behavior belongs to a requirement set.
- **It changes through decisions.** A change to a principle or a fundamental choice needs an accepted decision record or an accepted design, which the view then links. Describing what the current source already does needs no decision.
- **It describes the current source.** A target appears only as described under [current and target](#current-and-target).

## Views

Each view exists because a reader has a concern it answers. A concern without a view is a gap; a view that answers no listed concern is clutter. The views below are the complete set; changing it is a change to this rule.

| File                    | Reader and concern                                                                 | Contains                                                                                                                                                                                                                                                      | Must not contain                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `README.md`             | Everyone: what is in scope, which view answers my question?                        | Scope, stakeholders and their concerns mapped to views, the top three to five quality goals each linking its system requirement, the index                                                                                                                    | Requirements, standing, history                                                                  |
| `context.md`            | New engineer, security reviewer: what surrounds the system?                        | The system, its users, external systems and providers, and what crosses each boundary (C4 level 1)                                                                                                                                                            | Internal structure                                                                               |
| `solution-strategy.md`  | Designer, reviewer: what principles and fundamental choices shape everything?      | The architecture principles (decomposition, dependency direction, placement of logic, state ownership, public surfaces), each naming its automated check or "review only"; the fundamental technology and structure choices, each linking its decision record | The decision reasoning itself (it lives in the record), engineering conduct such as coding style |
| `building-blocks.md`    | New engineer, designer: what are the parts and what does each own?                 | Apps, datastores and infrastructure services (C4 level 2); package families and consequential packages (C4 level 3); each element's responsibility, linking its unit README                                                                                   | Code-level structure (classes, files, functions)                                                 |
| `information.md`        | Designer, reviewer: where does each kind of data live, and who is its authority?   | Each kind of data: authoritative unit, store, lifecycle, derived copies and caches, and who may read or change it                                                                                                                                             | Schemas and columns (link the source)                                                            |
| `runtime/<flow>.md`     | Designer, operator: how does a consequential flow behave, including when it fails? | One flow each: participants, the normal path and the failure paths, as sequence diagrams, linking the requirements the flow must keep                                                                                                                         | Trivial request/response flows, configuration                                                    |
| `deployment.md`         | Operator: what runs where?                                                         | Environments and the mapping of building blocks to infrastructure units, linking the infrastructure source                                                                                                                                                    | Resource names, configuration values, commands                                                   |
| `concepts/<concept>.md` | Designer, reviewer: how does a cross-cutting mechanism work everywhere?            | One mechanism each (identity propagation, transactions, durable execution, error handling, telemetry, cost control…): how it works across units and which system requirement headings it satisfies                                                            | A mechanism used by one unit only (it belongs to that unit)                                      |
| `threat-model.md`       | Security reviewer: what is protected, from what, and how?                          | Assets, trust boundaries, threats, and the mitigation for each, linking the requirement it satisfies                                                                                                                                                          | Unmitigated threats without an owner (they go to risks)                                          |
| `risks-and-debt.md`     | Owner, designer: what is known to be weak?                                         | Each known architectural limitation or risk: its consequence, its owner, and the work item or decision that addresses it, if any                                                                                                                              | Ordinary defects and per-package gaps (they live in the unit README)                             |

Quality scenarios are the bounds in the system requirements and are not repeated here. A constraint chosen by the owner is a decision record; a constraint imposed from outside (a provider's terms, regulation) is a system requirement.

## Elements and diagrams

- **One model, many views.** An element has the same name in every view and maps to a real unit: an app, a package or package family, an infrastructure unit, or an external system. A target element maps to the accepted authority that selects it.
- **Every element states** its name, type, technology and responsibility, in the diagram or in the table beside it, and links its unit README.
- **Level of detail.** Views stop at C4 level 3. Inside a unit, its README source map and the code take over. Never draw code-level diagrams.
- **Diagrams are Mermaid,** so they render in Git and change in the same diff as the text. Each diagram has a title, shows one level and one concern, and stays readable (about twenty elements at most). A notation that is not obvious gets a legend.
- **Diagram and text agree.** A relationship in a diagram is explained in the text or the element table; a diagram is never the only statement of a responsibility or a trust boundary.

## Current and target

- **Current** describes the source on `main`. It is the default; an unlabelled view is current.
- **Target** is shown only when an accepted decision record or an accepted design selects it. The view or element is labelled _Target_, links that authority, and links the epic or issue that carries the transition. A target without a transition owner is a risk entry, not a view.
- **Retired** architecture is not described. Git is its history.

## Keeping it current

- **Same change.** A change that adds, removes or moves a building block, changes state ownership, a dependency direction, a trust boundary, a consequential runtime flow or a deployment mapping updates the affected views in the same change. Its absence is incomplete work, not a later documentation task.
- **Fitness functions.** A principle that can be checked automatically names its check (for example dependency direction through `pnpm lint:deps`). A principle that cannot be checked is marked review only and is checked by [architecture boundaries](architecture-boundaries.md) during review.
- **Traceability.** Every system requirement concern is addressed by at least one concept, runtime flow or the threat model, or listed in risks with its owner.

## Content that belongs elsewhere

The [technical documentation table](technical-documentation.md#content-that-belongs-elsewhere) applies. In particular: requirements go to their requirement set, reasoning to the decision record, configuration and schemas to the source, commands to runbooks, standing and evidence to work records and STATUS, and planned increments to the epic plan or ROADMAP.

## Compliance audit

An audit of `docs/architecture/` checks every item below and reports each failure as a finding: file, heading, the item number, the offending text and its target home. Material content may never be deleted to pass the audit; it moves to its home.

1. **View set.** Exactly the files listed under [views](#views) exist (`runtime/` and `concepts/` hold one file per flow or mechanism), and each opens by naming its view and concern.
2. **Concern coverage.** The README maps every listed concern to its view, and every view answers a listed concern.
3. **Type fit.** No view holds content its row excludes, or content listed under [belongs elsewhere](#content-that-belongs-elsewhere). No _must_ statement about required behavior appears.
4. **Correspondence.** Every element maps to a real unit or an accepted target, has one name across views, states its type, technology and responsibility, and links its unit README.
5. **Level.** No view goes below C4 level 3.
6. **Labels.** Every target view or element is labelled, links its accepted authority and its transition owner. No retired architecture is described.
7. **Principles.** Every architecture principle lives in the solution strategy and names its automated check or "review only". No other document restates a principle; it links it.
8. **Traceability.** Every concept, runtime flow and threat mitigation links the system requirement headings it satisfies, and every system requirement concern is addressed or listed in risks.
9. **Agreement with source.** For each building block, information and deployment entry, the named unit, dependency or store exists in the current source (or the entry is a labelled target). Spot-check at least the building blocks against `pnpm-workspace.yaml`, the package manifests and `infra/`.
10. **Diagrams.** Every diagram is Mermaid, titled, at one level, readable, and agrees with its text.

**Search leads** for items 3 and 6. Each hit is dispositioned; a hit is not itself a verdict, and absence of hits does not prove compliance:

```bash
rg -n -i '\b(must|shall|never)\b' docs/architecture
rg -n -i '\b(target|planned|future|retired|historical|former|previous)\b' docs/architecture
rg -n '(work/|evidence/|research/|/blob/[0-9a-f]{40}/)' docs/architecture
```

**Result.** The architecture description is compliant when it has no open finding.
