# Technical documentation

**Owns:** which document types make up the technical documentation, the boundary of each type, the content that belongs elsewhere, and the compliance audit of the technical documentation outside `docs/`. **Does not own:** what `docs/system/`, `docs/architecture/` and `docs/decisions/` must be ([documentation requirements](../../docs/REQUIREMENTS.md#required-behavior)), the requirement-set shape, current-state editing, page structure and source maps, which apply here unchanged ([documentation](documentation.md)), `docs/product/` ([product documentation](product-documentation.md)), placement in general ([repository structure](../../REPOSITORY-STRUCTURE.md)), or the binding laws for code ([architecture boundaries](architecture-boundaries.md)).

Read this before writing, restructuring or reviewing any system requirement, component requirement set, interface specification, architecture description or decision record, and before auditing technical documentation for compliance. An audit applies the rules below; it does not substitute the auditor's own idea of a good document set.

## Three layers, one fact each

Technical knowledge lives in three layers. A fact belongs to exactly one of them:

| Layer           | States                                          | Example                                                                                                                    |
| --------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Requirement** | What must hold, independent of technology       | Accepted work survives the loss of any single process.                                                                     |
| **Design**      | Which structure and technology meet it, and why | Durable execution runs on Temporal ([ADR](../../docs/decisions/README.md)); the architecture description shows the flow.   |
| **Realization** | How it is built and configured                  | Worker registration, the Helm chart, the namespace, the retry setting. Code and configuration are their own documentation. |

**Technology test.** If a sentence would have to change when the technology is replaced while the same guarantee is kept, it is not a system requirement. It belongs to a decision record, the architecture description, or the component that uses that technology.

**Generation rule.** Never write by hand what can be generated from, or read in, the source: schemas, routes, configuration values, chart contents, dependency graphs, command flags. Generate the reference, or link the source file. A prose copy of configuration is a defect.

The [requirements law](../../AGENTS.md#requirements-are-the-authority-code-is-an-artifact) still governs: product requirements constrain system requirements, which constrain component requirements. Design explains how those requirements are met and never establishes a new requirement.

## Document types

Requirement-bearing types (1–3) use the [requirement-set headings](documentation.md#requirement-sets). A component requirement set is written with the [component requirements skill](../skills/component-requirements/SKILL.md). Every document opens with one line naming its type, what it owns and what it does not own. The types below are the complete set; a document that fits none of them is misplaced content or a proposal to change this rule, which the owner decides.

| #   | Type                         | Answers                                                           | Contains                                                                                                                                                                                                                                                                                                        | Must not contain                                                                             | Location                                                                                                                                                |
| --- | ---------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **System requirements**      | What must the system as a whole guarantee?                        | One guarantee concern each (list below): technology-neutral behavior, invariants and bounds that span more than one component                                                                                                                                                                                   | Technology choices, component structure, configuration, a guarantee only one component needs | `docs/system/<concern>.md`                                                                                                                              |
| 2   | **Component requirements**   | What must one unit provide, and which parts is it made of?        | The unit's purpose, required behavior, invariants, bounds, best effort and exclusions, the semantics of its public and persisted contracts, and its [services and files](service-structure.md#the-file-list): each with its job, dependencies and limits. A unit is a package, an app or an infrastructure unit | Repeats of a system guarantee (link it), what is inside one file (private functions, steps)  | The unit root: `REQUIREMENTS.md`, or `## Requirements` in its README ([where requirements live](../../REPOSITORY-STRUCTURE.md#where-requirements-live)) |
| 3   | **Interface specification**  | What exactly does a public or persisted contract look like?       | The machine-readable contract (OpenAPI, AsyncAPI, JSON Schema or the typed schema module) for an HTTP API, event, message or stored format                                                                                                                                                                      | Semantics already stated in the component requirements, implementation notes                 | Beside the providing unit's source, linked from its requirement set                                                                                     |
| 4   | **Architecture description** | How is the system built, and how does that meet the requirements? | The binding design for structure, in the views of the [architecture documentation rule](architecture-documentation.md)                                                                                                                                                                                          | Requirements, configuration values, commands, decision reasoning                             | `docs/architecture/`                                                                                                                                    |
| 5   | **Decision record**          | Why was one option chosen over the alternatives?                  | One consequential choice in the format, lifecycle and statuses of the [decision records rule](decision-records.md)                                                                                                                                                                                              | The normative contract that results (it lives in types 1–3), later edits to the reasoning    | `docs/decisions/NNNN-slug.md`                                                                                                                           |
| 6   | **Component README**         | Where is what in this unit, and how is it built and tested?       | A link to the unit's file list (a source map only while it has none), build and test notes, known gaps ([source-adjacent maps](documentation.md#source-adjacent-retrieval-maps-required-when-ownership-is-complex))                                                                                             | Requirements (they live in type 2), history                                                  | The unit root `README.md`                                                                                                                               |

Runbooks and contributor guides are governed by [operations documentation](operations-documentation.md), including the operating section of an infrastructure unit's README; design proposals and issue records by [WORKFLOW](../../WORKFLOW.md#artifacts).

### System requirement concerns

`docs/system/` has one page per guarantee concern, and the ten concerns are [DOC-21](../../docs/REQUIREMENTS.md#required-behavior). A guarantee that only one unit needs lives in that unit's requirements, and a cross-cutting guarantee lives in exactly one concern ([DOC-24](../../docs/REQUIREMENTS.md#required-behavior)). Adding, merging or renaming a concern is a change to the documentation requirements.

## Content that belongs elsewhere

| Content found in a technical document                                                             | Its home                                                                                                                       |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Technology choice and its reasoning                                                               | A decision record; the architecture description links it                                                                       |
| Configuration values, resource names, chart contents, schema columns, route lists                 | The source file, or generated reference                                                                                        |
| Commands, procedures, preconditions for operating                                                 | A runbook, a guide or the unit README's operating section, per [operations documentation](operations-documentation.md)         |
| Standing: accepted, ratified, defended, pass N, owner closure, pending reconciliation, historical | Review records and issue records under `work/`; demonstrated capability in [STATUS](../../STATUS.md); only `(not built)` stays |
| Evidence: PASS, NOT RUN, receipts, qualification state, source baselines pinned to a revision     | Verification records and evidence; STATUS links them; a source map may name its inspected revision                             |
| Amendment chains: "later text overrides", "supersedes earlier claims", dated closure paragraphs   | Nowhere: rewrite the owning statement in place ([current state](documentation.md#current-state-not-an-edit-log))               |
| Increment scope, construction commissions, what an epic delivers                                  | The epic plan or [ROADMAP](../../ROADMAP.md)                                                                                   |
| Product behavior the user can observe                                                             | [Product specification](product-documentation.md)                                                                              |
| Binding laws for where code lives                                                                 | [Architecture boundaries](architecture-boundaries.md)                                                                          |
| Guarantees of a single unit, or of one infrastructure service                                     | That unit's component requirements                                                                                             |

## Compliance audit

An audit of `docs/system/` checks statements DOC-21 to DOC-24, of `docs/architecture/` DOC-25 to DOC-35 (practice: [architecture documentation](architecture-documentation.md)), of `docs/decisions/` DOC-36 to DOC-46 (practice: [decision records](decision-records.md)), and of all three the every-page statements DOC-7 to DOC-10 and the invariants DOC-63 to DOC-67, in the [documentation requirements](../../docs/REQUIREMENTS.md). `pnpm docs:check` proves the tested statements; the auditor checks those marked `(inspection)`. An audit of the technical documentation outside `docs/` checks every item below. Report each failure as a finding: file, heading, statement ID or item number, the offending text and its target home from this rule. Material content may never be deleted to pass the audit; it moves to its home.

1. **Typed.** Every component requirement set, interface specification and component README is exactly one type, in that type's location; a requirement set names its type in its opening line.
2. **Type fit.** Every paragraph, table row and list item is content its type contains. Content its type must not contain, or content listed under [belongs elsewhere](#content-that-belongs-elsewhere), is a finding.
3. **Shape.** Component requirement sets use the requirement-set headings in order.
4. **One owner.** A component requirement that restates a system requirement instead of linking it is a finding.
5. **Direction.** Component requirements are constrained by system requirements, never the reverse.
6. **Coverage.** Every package with consumers, every app and every infrastructure unit has a requirement set, or a recorded Needs clarification note naming the missing owner decision.
7. **Interfaces.** Every public HTTP, event or message contract and every persisted format has one owning unit. Where a machine-readable specification exists, prose does not restate it.
8. **No hand copies.** No configuration value, resource name, schema or route list is restated where the [generation rule](#three-layers-one-fact-each) applies.

**Search leads** for DOC-10, DOC-21, DOC-23, DOC-65 and DOC-67. Each hit is dispositioned (finding, or a reason it is legitimate). A hit is not itself a verdict, and absence of hits does not prove compliance:

```bash
rg -n -i '\b(ratified|accepted|defended|pass [0-9]+|owner closure|pending reconciliation|historical|supersed|overrides?|amendment)\b' docs/system docs/architecture
rg -n '\b(PASS|NOT RUN|FAIL)\b|receipt|baseline: `?[0-9a-f]{7,40}' docs/system docs/architecture
rg -n '(work/|evidence/|research/|/blob/[0-9a-f]{40}/)' docs/system docs/architecture
rg -n -i '\b(Temporal|Postgres(QL)?|Redis|RabbitMQ|Helm|Kubernetes|namespace|NestJS|Next\.js|Drizzle|S3)\b' docs/system
```

**Result.** The technical documentation is compliant when it has no open finding and every unit in item 6 is covered.
