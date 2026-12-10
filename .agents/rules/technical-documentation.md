# Technical documentation

**Owns:** which document types make up the technical documentation, the boundary of each type, the content that belongs elsewhere, and the compliance audit. [Documentation](documentation.md) owns the requirement-set shape, current-state editing, page structure and source maps; it applies here unchanged. [Product documentation](product-documentation.md) owns `docs/product/`. [Repository structure](../../REPOSITORY-STRUCTURE.md) owns placement in general, and [architecture boundaries](architecture-boundaries.md) owns the binding laws for code.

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

Requirement-bearing types (1–3) use the [requirement-set headings](documentation.md#requirement-sets). Every document opens with one line naming its type, what it owns and what it does not own. The types below are the complete set; a document that fits none of them is misplaced content or a proposal to change this rule, which the owner decides.

| #   | Type                         | Answers                                                           | Contains                                                                                                                                                                                              | Must not contain                                                                                     | Location                                                                                                                                                |
| --- | ---------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **System requirements**      | What must the system as a whole guarantee?                        | One guarantee concern each (list below): technology-neutral behavior, invariants and bounds that span more than one component                                                                         | Technology choices, component structure, configuration, a guarantee only one component needs         | `docs/system/<concern>.md`                                                                                                                              |
| 2   | **Component requirements**   | What must one unit provide to its consumers?                      | The unit's purpose, required behavior, invariants, bounds, best effort and exclusions, and the semantics of its public and persisted contracts. A unit is a package, an app or an infrastructure unit | Repeats of a system guarantee (link it), internal structure, source maps                             | The unit root: `REQUIREMENTS.md`, or `## Requirements` in its README ([where requirements live](../../REPOSITORY-STRUCTURE.md#where-requirements-live)) |
| 3   | **Interface specification**  | What exactly does a public or persisted contract look like?       | The machine-readable contract (OpenAPI, AsyncAPI, JSON Schema or the typed schema module) for an HTTP API, event, message or stored format                                                            | Semantics already stated in the component requirements, implementation notes                         | Beside the providing unit's source, linked from its requirement set                                                                                     |
| 4   | **Architecture description** | How is the system built, and how does that meet the requirements? | The views below, each labelled current or target, with Mermaid diagrams                                                                                                                               | Requirements (_must_ statements), configuration values, commands, rationale beyond a link to its ADR | `docs/architecture/`                                                                                                                                    |
| 5   | **Decision record**          | Why was one option chosen over the alternatives?                  | Context, decision, alternatives considered, consequences, revisit trigger, status (`accepted` or `superseded by` a link)                                                                              | The normative contract that results (it lives in types 1–3), later edits to the reasoning            | `docs/decisions/NNNN-slug.md`                                                                                                                           |
| 6   | **Component README**         | Where is what in this unit, and how is it built and tested?       | Source map, build and test notes, known gaps ([source-adjacent maps](documentation.md#source-adjacent-retrieval-maps-required-when-ownership-is-complex))                                             | Requirements (they live in type 2), history                                                          | The unit root `README.md`                                                                                                                               |

Runbooks and contributor guides are governed by [repository structure](../../REPOSITORY-STRUCTURE.md) and the [docs router](../../docs/README.md); design proposals and issue records by [WORKFLOW](../../WORKFLOW.md#artifacts).

### System requirement concerns

`docs/system/` has one document per concern, and only these:

| Concern                            | Covers                                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------- |
| `identity-and-access.md`           | Authentication, authorization, sessions, tenant and user isolation, staff access             |
| `security-boundaries.md`           | Trust boundaries, untrusted input, secrets, dependency and supply-chain integrity            |
| `privacy-and-data-lifecycle.md`    | Personal data, retention, export, erasure, redaction in telemetry                            |
| `data-integrity.md`                | State authority, transactions, concurrency, idempotency, ordering, consistency across stores |
| `durability-and-recovery.md`       | Loss tolerance, retries, ambiguous outcomes, backup and restore, recovery objectives         |
| `financial-integrity.md`           | Provider spending, charges, entitlements, limits, accounting of uncertain costs              |
| `performance-and-capacity.md`      | Latency and throughput bounds, resource limits, workload assumptions                         |
| `observability-and-operability.md` | Correlation, health, diagnosability, operator control, alerting obligations                  |
| `compatibility-and-delivery.md`    | Contract versioning, migrations, rollout and rollback safety, environment parity             |
| `engineering-environment.md`       | Reproducible builds, local environments, verification and quality-gate obligations           |

A guarantee that only one unit needs lives in that unit's requirements, not here. A cross-cutting guarantee lives in exactly one concern; another concern that relies on it links it. Adding, merging or renaming a concern is a change to this rule.

### Architecture description views

`docs/architecture/` follows an arc42-lite outline with C4 views. Each view is a heading or a file:

| View                     | Holds                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Context and scope        | The system, its users and external systems (C4 level 1)                                                                         |
| Solution strategy        | The few fundamental design choices, each linking its decision record                                                            |
| Building blocks          | Apps, packages and infrastructure units and their dependencies (C4 levels 2–3), linking each unit's README                      |
| Runtime views            | The consequential flows, each with its normal and failure path                                                                  |
| Deployment view          | Environments and what runs where, linking the infrastructure source                                                             |
| Cross-cutting concepts   | The shared patterns (identity propagation, transactions, error handling, telemetry) and which system requirement each satisfies |
| Threat model             | Assets, trust boundaries, threats and the mitigations, each linking the requirement it satisfies                                |
| Risks and technical debt | Known architectural limitations, each with its consequence and owner                                                            |

**Current and target.** Every view says whether it shows the current source or a target. A target view is shown only when an accepted decision record or an accepted design selects it, and it links that authority. Retired architecture is not described; Git is its history.

## Content that belongs elsewhere

| Content found in a technical document                                                             | Its home                                                                                                                       |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Technology choice and its reasoning                                                               | A decision record; the architecture description links it                                                                       |
| Configuration values, resource names, chart contents, schema columns, route lists                 | The source file, or generated reference                                                                                        |
| Commands, procedures, preconditions for operating                                                 | [Runbooks](../../docs/runbooks/README.md) or [guides](../../docs/guides/README.md)                                             |
| Standing: accepted, ratified, defended, pass N, owner closure, pending reconciliation, historical | Review records and issue records under `work/`; demonstrated capability in [STATUS](../../STATUS.md); only `(not built)` stays |
| Evidence: PASS, NOT RUN, receipts, qualification state, source baselines pinned to a revision     | Verification records and evidence; STATUS links them; a source map may name its inspected revision                             |
| Amendment chains: "later text overrides", "supersedes earlier claims", dated closure paragraphs   | Nowhere: rewrite the owning statement in place ([current state](documentation.md#current-state-not-an-edit-log))               |
| Increment scope, construction commissions, what an epic delivers                                  | The epic plan or [ROADMAP](../../ROADMAP.md)                                                                                   |
| Product behavior the user can observe                                                             | [Product specification](product-documentation.md)                                                                              |
| Binding laws for where code lives                                                                 | [Architecture boundaries](architecture-boundaries.md)                                                                          |
| Guarantees of a single unit, or of one infrastructure service                                     | That unit's component requirements                                                                                             |

## Compliance audit

An audit of technical documentation, or of one technical document, checks every item below and reports each failure as a finding: file, heading, the item number, the offending text and its target home from this rule. Material content may never be deleted to pass the audit; it moves to its home.

1. **Typed.** Every technical document is exactly one type, named in its opening line, in that type's location. The routers `docs/system/README.md` and `docs/decisions/README.md` are the exception and only route.
2. **Concerns only.** `docs/system/` holds only the listed concern documents and its router. A document organized by technology, service or package is a finding.
3. **Technology-neutral.** No system requirement fails the [technology test](#three-layers-one-fact-each).
4. **Type fit.** Every paragraph, table row and list item is content its type contains. Content its type must not contain, or content listed under [belongs elsewhere](#content-that-belongs-elsewhere), is a finding.
5. **Shape.** Types 1 and 2 use the requirement-set headings in order.
6. **One owner.** No guarantee is stated in two places. A component requirement that restates a system requirement instead of linking it is a finding, and so is a concern that restates another concern.
7. **Direction.** System requirements are constrained by product requirements and never by a component; component requirements are constrained by system requirements. Architecture and decision records cite requirements and add none.
8. **Coverage.** Every package with consumers, every app and every infrastructure unit has a requirement set, or a recorded Needs clarification note naming the missing owner decision.
9. **Interfaces.** Every public HTTP, event or message contract and every persisted format has one owning unit. Where a machine-readable specification exists, prose does not restate it.
10. **Decision records.** Each has context, decision, alternatives, consequences, revisit trigger and status; its reasoning is not edited after acceptance; a superseded record links its successor.
11. **Architecture labels.** Every view is labelled current or target, and every target view links the accepted authority that selects it.
12. **No hand copies.** No configuration value, resource name, schema or route list is restated where the [generation rule](#three-layers-one-fact-each) applies.

**Search leads** for items 2, 3, 4 and 12. Each hit is dispositioned (finding, or a reason it is legitimate). A hit is not itself a verdict, and absence of hits does not prove compliance:

```bash
rg -n -i '\b(ratified|accepted|defended|pass [0-9]+|owner closure|pending reconciliation|historical|supersed|overrides?|amendment)\b' docs/system docs/architecture
rg -n '\b(PASS|NOT RUN|FAIL)\b|receipt|baseline: `?[0-9a-f]{7,40}' docs/system docs/architecture
rg -n '(work/|evidence/|research/|/blob/[0-9a-f]{40}/)' docs/system docs/architecture
rg -n -i '\b(Temporal|Postgres(QL)?|Redis|RabbitMQ|Helm|Kubernetes|namespace|NestJS|Next\.js|Drizzle|S3)\b' docs/system
```

**Result.** A document is compliant when it has no open finding. The technical documentation is compliant when every document is, `docs/system/` holds exactly the listed concerns, and every unit in item 8 is covered.
