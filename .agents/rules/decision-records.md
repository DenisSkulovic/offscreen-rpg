# Decision records

**Owns:** what a decision record (ADR) is for, how to recognize a decision that needs one, the template, how a decision is changed or retired, how records relate to design proposals, requirements and the architecture description, and how to audit `docs/decisions/`. What `docs/decisions/` must hold (file names, shape, statuses, significance, immutability and the router) is stated by the [documentation requirements](../../docs/REQUIREMENTS.md#required-behavior), statements DOC-36 to DOC-46. [Technical documentation](technical-documentation.md) owns the other technical document types and the three layers. [Design practice](design.md) owns how options are explored and reviewed. [Decision rights](decision-rights.md) owns who may accept a decision.

Read this before writing, superseding or reviewing a decision record, before approving a baseline that contains a consequential choice, and before auditing `docs/decisions/` for compliance. An audit applies the requirements and the practice below. The auditor's own idea of a good decision log does not replace them.

## What a decision record is

A decision record captures **one consequential choice** made among real alternatives: its context, the options considered, the decision and its consequences. The practice follows Nygard's architecture decision records, and the format follows MADR. Its reader is a future engineer or agent asking "why is it this way, and what would have to change for it to be otherwise?"

- **It is a record, not a specification.** It explains why a choice was made. The binding result of the choice lives elsewhere. Behavior and guarantees live in their requirement set. Structure lives in the architecture description. The realization lives in source. When a decision record and its result disagree, the result's owner is current and the record is stale. Repair that through a new record (see [lifecycle](#lifecycle)).
- **It is immutable once accepted.** The reasoning is evidence of what was known and weighed at the time. Rewriting it would destroy that evidence. A changed decision is a new record that supersedes the old one.
- **Together, the records form an append-only log.** Records are numbered in order, are never renumbered, and are never deleted while the system they describe exists.

Decision records are a stated exception to [current-state editing](documentation.md#current-state-not-an-edit-log). They are records, and records stay records. The status line is the only field that changes after acceptance, and it is not a supersession banner: the current authority is always the requirement set, the architecture description or the source, never the record.

## When a record is required

[DOC-39](../../docs/REQUIREMENTS.md#required-behavior) states which choices get a record and which do not. Typical cases: a language, framework, data store, workflow engine, protocol, external provider or hosting model chosen for a lasting role; a change to the decomposition, state ownership, dependency direction or a trust boundary; a versioning or compatibility policy for an external or persisted interface; consistency traded against availability, or cost against latency; anything whose reversal means a migration, a contract break or retraining. A convention or working rule belongs in `.agents/rules/`, and a requirement in its requirement set.

If nobody could reasonably have chosen otherwise, there was no decision to record.

## Where records come from

- **Exploration happens in a design proposal** under `work/`. Options, prototypes and reviews live there. `docs/decisions/` holds no proposed, draft or rejected records.
- **Acceptance writes the record.** When the owner approves a baseline, each consequential choice in it gets a decision record with status `Accepted`, in the same change that writes the accepted requirements into their specifications ([gate before planning](design.md#gate-before-planning)). The record links the proposal at its full revision as context.
- **A decision made outside a proposal** is recorded the same way. It still needs the considered options and the acceptance by the role that owns that decision.

## Format

The file name and shape are [DOC-36 and DOC-37](../../docs/REQUIREMENTS.md#required-behavior). `NNNN` is the next unused number; `<slug>` is a short kebab-case name for the decision. Start from this template:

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
- Leave out implementation detail, configuration, commands and construction standing ([DOC-42](../../docs/REQUIREMENTS.md#required-behavior)).
- Write the context as it was at the date of acceptance. Do not add later events to an accepted record.

## Lifecycle

The statuses are [DOC-38](../../docs/REQUIREMENTS.md#required-behavior) and what may change after acceptance is DOC-44.

| Status          | Meaning                                                                                |
| --------------- | -------------------------------------------------------------------------------------- |
| `Accepted`      | The decision holds and its result is realized or being realized                        |
| `Superseded by` | A later record makes a different choice for the same question                          |
| `Deprecated`    | The decision no longer applies and nothing replaced it, because the question went away |

- **Changing a decision.** Write a new record that supersedes the old one, update the old record's status line in the same change, and update the results (requirements, architecture, source) in that same change or under the issue the new record names.
- **Retiring what a decision governed.** When the component or capability that a decision governed is retired, mark the record `Deprecated` in the same change. When the whole subject has been removed and no reader could need the reasoning again, a deprecated record may be deleted, with the owner's approval. Its number is never reused.
- **A requirement stated in a record.** If a binding rule appears only in a decision record, it is a defect. Move the rule into its requirement set, and have the record link it.

## Relationship to other documents

- The architecture description's solution strategy links the accepted records behind each fundamental choice, and every accepted architecture record is reflected in a view ([DOC-45](../../docs/REQUIREMENTS.md#required-behavior)). If one is not, either the decision is not realized or the description is stale.
- Requirement sets do not link decision records for authority. They may link one for rationale.
- A design proposal is context for a record. The record never depends on the proposal staying open.

## The router

The router lists every record with its number, title, status and scope ([DOC-46](../../docs/REQUIREMENTS.md#required-behavior)) and routes only (DOC-6).

## Compliance audit

An audit of `docs/decisions/`, or of one record, checks statements DOC-7 to DOC-10 and DOC-36 to DOC-46 and the invariants DOC-63 to DOC-67 of the [documentation requirements](../../docs/REQUIREMENTS.md). Report each failure as a finding: the file, the heading, the statement ID, the offending text and its target home under this rule. `pnpm docs:check` proves the tested statements; the auditor checks those marked `(inspection)`, DOC-44 with `git log -p -- <file>`.

**Search leads** for DOC-37, DOC-38 and DOC-42. Dispose of each hit, either as a finding or with the reason it is legitimate:

```bash
rg -n -i '\b(historical|current standing|continuity note|retired|reset|proposed|draft|rejected)\b' docs/decisions
rg -n -i '\b(must|shall|never)\b' docs/decisions
rg --files-without-match '^- \*\*Status:\*\* (Accepted|Superseded by|Deprecated)' docs/decisions --glob '!README.md'
```

**Result.** `docs/decisions/` is compliant when it has no open finding.
