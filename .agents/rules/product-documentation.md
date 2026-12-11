# Product documentation

**Owns:** how to write product documents: how the document set is decided, where misplaced content belongs, how to write a product requirement, and how to audit `docs/product/`. What `docs/product/` must be (its types, their locations and content, the router and the scenario shape) is stated by the [documentation requirements](../../docs/REQUIREMENTS.md#required-behavior), statements DOC-11 to DOC-20, with DOC-7 to DOC-10 for every page. [Documentation](documentation.md) owns the requirement-set shape, current-state editing, page structure and editorial craft; it applies here unchanged. [Repository structure](../../REPOSITORY-STRUCTURE.md) owns placement outside `docs/product/`.

Read this before writing, restructuring or reviewing any product document, and before auditing `docs/product/` for compliance. An audit applies the requirements and the practice below; it does not substitute the auditor's own idea of a good document set.

## What the product specification is

`docs/product/` is the **living product specification**: the owner-accepted target behavior of the product as its users experience it (stakeholder requirements, ISO/IEC/IEEE 29148 StRS). It is edited in place, describes one coherent target, and is what product behavior is built and judged against.

- **Accepted target only** ([DOC-16](../../docs/REQUIREMENTS.md#required-behavior)). A statement not yet built carries `(not built)` ([requirement sets](documentation.md#requirement-sets)).
- **Not an initiative PRD.** A document that proposes, argues for or scopes one change is a design proposal under `work/`. On acceptance its requirements are written into the specification and the proposal retires.
- **Not a plan, status report or rationale.** Which requirements an increment delivers, what has been demonstrated, and why a choice was made each have their own home ([content that belongs elsewhere](#content-that-belongs-elsewhere)).
- **Moving content out never deletes intent.** Unaccepted content moves to a backlog design proposal; accepted meaning moves to its owning document. Removing an owner-intended capability needs the owner.

## How the document set is decided

A document type exists when one combination of these four properties is genuinely needed. Two kinds of content that differ in any of them do not share a document:

| Property            | Question                                                                                                                                            |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Question and reader | Which reader opens it, with which question?                                                                                                         |
| Authority           | Who approves a change to it?                                                                                                                        |
| Lifecycle           | Is it edited in place (specification), recorded once and superseded (decision), dated and never edited (evidence), or planned and finished (scope)? |
| Force               | Does it bind the implementation (requirement) or explain or check it (definition, scenario)?                                                        |

**Boundary test.** For any fact: if it changes, exactly one document changes and one authority approves it. If two documents must change, or two authorities could approve, the boundary is wrong.

**Partitioning.** Within a type, one document covers one stable capability area of the product: an area of the story model, a user-facing surface or flow, an area of Storyteller behavior, a cross-cutting policy, a scenario. Never partition by epic, increment, release, proof of concept, team or implementation package. Split by meaning, not size.

**New types.** The types of [DOC-11](../../docs/REQUIREMENTS.md#required-behavior) are the complete set. A document that fits none of them is either misplaced content or a proposal to change the documentation requirements, which the owner decides.

## Document types

The eight types, their locations and what each contains and excludes are [DOC-11](../../docs/REQUIREMENTS.md#required-behavior); the opening line every page shares is DOC-7, the singletons DOC-12, the requirement-set headings DOC-13, the scenario shape DOC-14, the router DOC-20. Requirement-bearing headings are stable: scenarios, roadmap entries, system and component requirements reference product requirements by heading link, so rename one only together with its referrers.

**One product, several user classes.** Operators are a user class of the same product, with their own trust boundary. Their surfaces are experience specifications under `experience/`, their authority is a product policy under `policies/`, and their jobs and context of use are in the one stakeholders page. A page's name says which user class it serves when that is not obvious (`operator-investigation.md`).

**Illustration.** Examples, diagrams and sample prose help a reader when labelled as examples in the text ([DOC-19](../../docs/REQUIREMENTS.md#required-behavior)); put the rule they illustrate in the requirement text first.

## Content that belongs elsewhere

| Content found in a product document                                                                       | Its home                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Increment or release scope: what a milestone, first playable, proof of concept or epic includes or defers | [ROADMAP](../../ROADMAP.md) or the epic plan, linking requirement headings                                                                   |
| Standing: selected, proposed, ratified, accepted, activated, demonstrated, historical                     | Demonstrated capability in [STATUS](../../STATUS.md); unaccepted proposals in `work/`; only `(not built)` stays                              |
| Rationale: why a behavior was chosen, alternatives considered                                             | [Decision records](../../docs/decisions/README.md) (product decisions included) or the design proposal                                       |
| Evidence: acceptance verdicts, runs, POC records, claim registers, historical links                       | Verification records and evidence; STATUS links them                                                                                         |
| Mechanism: receipts, keys, leases, queues, schemas, packages, APIs, providers, technology names           | [System requirements](../../docs/system/README.md) or the component requirement set; the product keeps only the promise its user can observe |
| Visual language: palette, typography, component styling, layout composition                               | The [design system](../../packages/web/design-system/README.md); the product keeps obligations such as "presentation never blocks reading"   |
| Ideas, deferred features, open questions                                                                  | A backlog design proposal under `work/backlog/`                                                                                              |
| Specific worlds, prepared experiences and their prose                                                     | `content/`                                                                                                                                   |
| Instructions to agents, process, review procedure                                                         | `.agents/` and [WORKFLOW](../../WORKFLOW.md)                                                                                                 |

**Product or mechanism?** A statement belongs in the product specification when a user could notice its violation. "A choice is never applied twice" is product; "the command carries an idempotency key" is mechanism. A bound the user can observe (a prompt length, a waiting time) is product.

## Writing product requirements

- **Name the user-observable subject:** "A participant can…", "A story never…", "An operator cannot…". Not "the system", "the worker" or a package.
- **One home per fact.** Another product document that needs it links the owning heading and does not restate it. The vision's pillars and the glossary's definitions are cited, never paraphrased into rules.
- **Dependency direction.** A product requirement never defers its meaning to a system or component document. It may name, under _Not required_, that a mechanism belongs to such an owner.
- **No hedging about standing.** A sentence such as "this is a selected guarantee, not a claim that it plays" signals misplaced standing. Delete it and record the realization in STATUS.

## Compliance audit

An audit of `docs/product/`, or of one product document, checks statements DOC-7 to DOC-20 and the invariants DOC-63 to DOC-67 of the [documentation requirements](../../docs/REQUIREMENTS.md), and reports each failure as a finding: file, heading, statement ID, the offending text and its target home from [belongs elsewhere](#content-that-belongs-elsewhere). `pnpm docs:check` proves the tested statements; the auditor checks those marked `(inspection)`. Material content may never be deleted to pass the audit; it moves to its home.

**Search leads** for DOC-10, DOC-15, DOC-17 and DOC-65. Each hit is dispositioned (finding, or a reason it is legitimate). A hit is not itself a verdict, and absence of hits does not prove compliance:

```bash
rg -n '\b(E[0-9]+|[A-Z]{2,}-[A-Z0-9]+(-[0-9]+)?)\b' docs/product
rg -n -i '\b(POC|proof of concept|first[- ]playable|milestone|increment)\b' docs/product
rg -n -i '\b(selected|proposed|ratified|accepted|activated|demonstrated|historical|not a claim|supersed)' docs/product
rg -n '(work/|evidence/|research/|/blob/[0-9a-f]{40}/)' docs/product
rg -n -i '\b(package|worker|API|endpoint|schema|table|queue|lease|idempoten|Temporal|Postgres|Redis|provider)\b' docs/product
```

**Result.** `docs/product/` is compliant when it has no open finding.
