# Product documentation

**Owns:** what `docs/product/` is, which document types it consists of, the boundary of each type, the content that belongs elsewhere, and the compliance audit. [Documentation](documentation.md) owns the requirement-set shape, current-state editing, page structure and editorial craft; it applies here unchanged. [Repository structure](../../REPOSITORY-STRUCTURE.md) owns placement outside `docs/product/`.

Read this before writing, restructuring or reviewing any product document, and before auditing `docs/product/` for compliance. An audit applies the rules below; it does not substitute the auditor's own idea of a good document set.

## What the product specification is

`docs/product/` is the **living product specification**: the owner-accepted target behavior of the product as its users experience it (stakeholder requirements, ISO/IEC/IEEE 29148 StRS). It is edited in place, describes one coherent target, and is what product behavior is built and judged against.

- **Accepted target only.** It holds every owner-accepted product requirement, built or not, and nothing that is not accepted. A statement not yet built may carry `(not built)` ([requirement sets](documentation.md#requirement-sets)); no other standing is written into it.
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

**New types.** The types below are the complete set. A document that fits none of them is either misplaced content or a proposal to change this rule, which the owner decides.

## Document types

Requirement-bearing types (4–7) use the [requirement-set headings](documentation.md#requirement-sets). Each requirement-bearing heading is stable: scenarios, roadmap entries, system and component requirements reference product requirements by heading link. Every document opens with one line naming its type, what it owns and what it does not own.

| #   | Type                                | Answers                                                                 | Contains                                                                                                                                                                                                                                | Must not contain                                                                         | Location                                                    |
| --- | ----------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1   | **Vision**                          | Why does the product exist, for whom, and what is it not?               | Problem and value, target users, design pillars (short principles that settle trade-offs), non-goals                                                                                                                                    | Features, mechanics, screens, increments, status                                         | `foundations/vision.md` (one)                               |
| 2   | **Stakeholders and context of use** | Who uses or is affected, with which goals, constraints and environment? | User classes (participant, operator, visitor…), their goals and constraints, summary journeys, affected parties (for example, people whose data is held)                                                                                | Requirements, screens, staff permissions                                                 | `foundations/stakeholders.md` (one)                         |
| 3   | **Glossary**                        | What does each product term mean?                                       | One definition per term and the relations between terms                                                                                                                                                                                 | Rules (_must_, _never_), behavior, examples standing in for definitions                  | `foundations/glossary.md` (one)                             |
| 4   | **Story specification**             | What holds in every story, whatever its surface?                        | One area of the story model each (participation, how participants steer, what is known and remembered, the story's world, an optional rules family, configuration): required behavior, invariants and bounds, independent of any screen | Presentation, layout, Storyteller prose quality, mechanisms                              | `story/<area>.md`                                           |
| 5   | **Experience specification**        | What does a user see and do on one surface or flow, in every state?     | One surface or flow each, for any user class: what is shown, available actions, states (empty, pending, failure, recovery), feedback, surface-specific accessibility                                                                    | What holds in every story (link the story specification owner), visual style, components | `experience/<surface>.md`; operator surfaces under `admin/` |
| 6   | **Storyteller specification**       | What must the Storyteller do, refuse and achieve?                       | One behavior area each: permitted and forbidden actions, quality criteria, memory behavior, creative controls offered to users                                                                                                          | Prompts, model routes, provider choices, tuning method                                   | `storyteller/<area>.md`                                     |
| 7   | **Product policy**                  | Which promises hold across the whole product?                           | Cross-cutting obligations in user terms: privacy, charges and fairness, content safety, accessibility conformance, perceived responsiveness, data retention promised to users, operator authority over user data                        | An obligation of a single system or surface (it stays with that owner)                   | `policies/<topic>.md`; operator authority under `admin/`    |
| 8   | **Acceptance scenario**             | Does the product, end to end, meet its requirements in a concrete case? | A named journey with its setup, steps and expected observable outcome; each expected outcome links the requirement heading it checks                                                                                                    | A rule that no requirement states (add the requirement to its owner first), run results  | `scenarios/<name>.md`                                       |

**The operator product.** Admin is a product with its own users and trust boundary. Its documents live under `admin/` and use the same types: its context of use, operator surfaces as experience specifications, operator authority and governance as product policy. Vision and glossary are shared with the participant product.

**The router.** `docs/product/README.md` routes only: one row per document, naming its type and the question it answers. It states no requirement and no standing.

**Illustration.** Examples, diagrams and sample prose are allowed inside any type when labelled as an example and not normative. An example never carries a rule that the requirement text lacks.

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

An audit of `docs/product/`, or of one product document, checks every item below and reports each failure as a finding: file, heading, the item number, the offending text and its target home from this rule. Material content may never be deleted to pass the audit; it moves to its home.

1. **Typed.** Every file is exactly one type from [document types](#document-types), named in its opening line, in that type's location. The router is the only exception.
2. **Singletons.** Vision, stakeholders and glossary each exist exactly once.
3. **Type fit.** Every paragraph, table row and list item is content its type contains. Content its type must not contain, or content listed under [belongs elsewhere](#content-that-belongs-elsewhere), is a finding.
4. **Shape.** Types 4–7 use the requirement-set headings in order, with no other top-level headings except labelled examples.
5. **One owner.** No requirement is stated in two product documents. Restatement in different words is a finding.
6. **Partitioning.** No document or heading is organized by epic, increment, release, proof of concept, team or package.
7. **Scenarios trace.** Every expected outcome in a scenario links a requirement heading, and no scenario holds a rule missing from its owner.
8. **Glossary coverage.** Every product term used with a specific meaning is defined once in the glossary, and no other document gives it a conflicting definition.
9. **Router only routes.** The product README contains routing rows only.
10. **Links.** No product document links `work/`, `evidence/`, `research/` or a SHA-pinned historical revision. Such content is not product meaning; its home is under [belongs elsewhere](#content-that-belongs-elsewhere).

**Search leads** for items 3, 6 and 10. Each hit is dispositioned (finding, or a reason it is legitimate). A hit is not itself a verdict, and absence of hits does not prove compliance:

```bash
rg -n '\b(E[0-9]+|[A-Z]{2,}-[A-Z0-9]+(-[0-9]+)?)\b' docs/product
rg -n -i '\b(POC|proof of concept|first[- ]playable|milestone|increment)\b' docs/product
rg -n -i '\b(selected|proposed|ratified|accepted|activated|demonstrated|historical|not a claim|supersed)' docs/product
rg -n '(work/|evidence/|research/|/blob/[0-9a-f]{40}/)' docs/product
rg -n -i '\b(package|worker|API|endpoint|schema|table|queue|lease|idempoten|Temporal|Postgres|Redis|provider)\b' docs/product
```

**Result.** A document is compliant when it has no open finding. `docs/product/` is compliant when every document is, the singletons exist, and the router lists every document.
