# Decision records

**Owns:** what a decision record (ADR) is, when one is required, its exact format, its lifecycle and statuses, how it relates to design proposals, requirements and the architecture description, the `docs/decisions/` router, and the compliance audit. [Technical documentation](technical-documentation.md) owns the other technical document types and the three layers. [Design practice](design.md) owns how options are explored and reviewed. [Decision rights](decision-rights.md) owns who may accept a decision.

Read this before writing, superseding or reviewing a decision record, before approving a baseline that contains a consequential choice, and before auditing `docs/decisions/` for compliance. An audit applies the rules below. The auditor's own idea of a good decision log does not replace them.

## What a decision record is

A decision record captures **one consequential choice** made among real alternatives: its context, the options considered, the decision and its consequences. The practice follows Nygard's architecture decision records, and the format follows MADR. Its reader is a future engineer or agent asking "why is it this way, and what would have to change for it to be otherwise?"

- **It is a record, not a specification.** It explains why a choice was made. The binding result of the choice lives elsewhere. Behavior and guarantees live in their requirement set. Structure lives in the architecture description. The realization lives in source. When a decision record and its result disagree, the result's owner is current and the record is stale. Repair that through a new record (see [lifecycle](#lifecycle)).
- **It is immutable once accepted.** The reasoning is evidence of what was known and weighed at the time. Rewriting it would destroy that evidence. A changed decision is a new record that supersedes the old one.
- **Together, the records form an append-only log.** Records are numbered in order, are never renumbered, and are never deleted while the system they describe exists.

Decision records are a stated exception to [current-state editing](documentation.md#current-state-not-an-edit-log). They are records, and records stay records. The status line is the only field that changes after acceptance, and it is not a supersession banner: the current authority is always the requirement set, the architecture description or the source, never the record.

## When a record is required

Write a decision record when the selected option does any of the following:

1. **Selects a technology** for a lasting role: a language, framework, data store, message or workflow engine, protocol, external provider or hosting model.
2. **Sets structure.** It changes the decomposition into building blocks, the ownership of state, the dependency direction or a trust boundary.
3. **Sets a contract style** for an external or persisted interface: its versioning, its compatibility policy or its encoding.
4. **Trades quality attributes.** It favors one quality over another in a way that a reasonable engineer could have chosen differently, such as consistency against availability, or cost against latency.
5. **Is costly to reverse**, measured by migration, contract breakage or retraining, whatever its size.
6. **Is a product trade-off** that the owner selected among real alternatives and that has lasting consequences for what the product is.

No record is written for:

- a choice that the requirements fully determine;
- a local, reversible implementation choice inside one unit;
- a convention or a working rule (that belongs in `.agents/rules/`);
- the requirement itself (that belongs in its requirement set).

If nobody could reasonably have chosen otherwise, there was no decision to record.

## Where records come from

- **Exploration happens in a design proposal** under `work/`. Options, prototypes and reviews live there. `docs/decisions/` holds no proposed, draft or rejected records.
- **Acceptance writes the record.** When the owner approves a baseline, each consequential choice in it gets a decision record with status `Accepted`, in the same change that writes the accepted requirements into their specifications ([gate before planning](design.md#gate-before-planning)). The record links the proposal at its full revision as context.
- **A decision made outside a proposal** is recorded the same way. It still needs the considered options and the acceptance by the role that owns that decision.

## Format

File: `docs/decisions/NNNN-<slug>.md`. `NNNN` is the next unused four-digit number. `<slug>` is a short kebab-case name for the decision. Every record has exactly this shape, with headings in this order and no others:

```markdown
# NNNN | <The decision, as a short statement>

- **Status:** Accepted | Superseded by [MMMM](MMMM-slug.md) | Deprecated: <one sentence why>
- **Date:** <YYYY-MM-DD the record was accepted>
- **Scope:** Architecture | Product
- **Decided by:** <the role that accepted it, from decision rights>

## Context

The problem and the forces at play, as known at the time: the situation that made a decision necessary, and the constraints. Link the design proposal that explored it.

## Decision drivers

The requirements and quality attributes that the options were judged against, each linked to its requirement heading.

## Considered options

At least two real options, one of which may be keeping the current state. For each option: what it is, and how it does against each driver.

## Decision

One sentence beginning "We will ...", then only what is needed to make the choice unambiguous.

## Consequences

What becomes easier, what becomes harder, the obligations the decision creates, and the risks it accepts. Each consequence is concrete.

## Revisit when

The observable condition under which this decision should be reconsidered, such as a measured bound, a requirement change or a new constraint. "When needed" is not a condition.

## Realized in

Links to the requirement headings and architecture views that carry the binding result of this decision.
```

**Writing rules.**

- Keep a record to one decision. Two independent choices are two records.
- Record the reasoning and leave out the full contract. A reader needs the requirement set and the architecture description for the result; the record links them under Realized in.
- Do not include implementation detail, configuration values, commands, construction standing or evidence of what was built.
- Write the context as it was at the date of acceptance. Do not add later events to an accepted record.

## Lifecycle

| Status          | Meaning                                                                                | What changes in the record                                                   |
| --------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `Accepted`      | The decision holds and its result is realized or being realized                        | Nothing, except correcting a typo or repairing a broken link                 |
| `Superseded by` | A later record makes a different choice for the same question                          | The status line only. The successor's context names the record it supersedes |
| `Deprecated`    | The decision no longer applies and nothing replaced it, because the question went away | The status line only, with one sentence giving the reason                    |

- **Changing a decision.** Write a new record that supersedes the old one, update the old record's status line in the same change, and update the results (requirements, architecture, source) in that same change or under the issue the new record names.
- **Retiring what a decision governed.** When the component or capability that a decision governed is retired, mark the record `Deprecated` in the same change. When the whole subject has been removed and no reader could need the reasoning again, a deprecated record may be deleted, with the owner's approval. Its number is never reused.
- **A requirement stated in a record.** If a binding rule appears only in a decision record, it is a defect. Move the rule into its requirement set, and have the record link it.

## Relationship to other documents

- The architecture description's solution strategy links the accepted records behind each fundamental choice. Every accepted architecture record is reflected in at least one architecture view. If it is not, either the decision is not realized or the description is stale.
- Requirement sets do not link decision records for authority. They may link one for rationale.
- A design proposal is context for a record. The record never depends on the proposal staying open.

## The router

`docs/decisions/README.md` states what a decision record is, in one paragraph, links this rule, and then lists every record in a table: number, title, status and scope. The status in the table matches the record's status line. The router holds no commentary, standing narrative or history.

## Compliance audit

An audit of `docs/decisions/`, or of one record, checks every item below. Report each failure as a finding: the file, the heading, the item number, the offending text and its target home under this rule.

1. **Placement.** Every file other than the router is named `NNNN-<slug>.md`. Numbers are unique and have no reused values.
2. **Shape.** The title line, the four metadata lines and the seven headings are present, in order, and nothing else.
3. **Status.** The status is exactly one of the three allowed values. A superseded record links an existing successor, and that successor names it in its context. No record is proposed, draft or rejected.
4. **Significance.** The record meets at least one [requirement criterion](#when-a-record-is-required) and none of the exclusions.
5. **Real options.** At least two options are considered against the stated drivers.
6. **Drivers traced.** Each decision driver links a requirement heading or names a quality attribute. Realized in links at least one current requirement heading or architecture view, unless the status is Deprecated.
7. **No contract.** No requirement, guarantee or "must" about the system's behavior lives only in the record. No configuration, commands or construction standing appear in it.
8. **Revisit condition.** Revisit when names an observable condition.
9. **Immutability.** Since acceptance, Git shows changes only to the status line, typos and links. Check this with `git log -p -- <file>`.
10. **Architecture agreement.** Every accepted record with Architecture scope is reflected in an architecture view and linked from the solution strategy.
11. **Router.** The router matches [the router](#the-router), and lists every record with its current status.

**Search leads** for items 2, 3 and 7. Dispose of each hit, either as a finding or with the reason it is legitimate:

```bash
rg -n -i '\b(historical|current standing|continuity note|retired|reset|proposed|draft|rejected)\b' docs/decisions
rg -n -i '\b(must|shall|never)\b' docs/decisions
rg --files-without-match '^- \*\*Status:\*\* (Accepted|Superseded by|Deprecated)' docs/decisions --glob '!README.md'
```

**Result.** A record is compliant when it has no open finding. `docs/decisions/` is compliant when every record is and the router matches.
