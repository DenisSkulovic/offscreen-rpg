# <Unit name> requirements

Component requirements of `<package name or path>`, ID prefix `<XX>`. **Owns:** <what this unit guarantees to its consumers, in one clause>. **Does not own:** <the nearest things a reader might expect here, linked to their owners>. Development notes and known gaps are in the README (link `README.md`).

<!--
Template for one unit's requirement set. Procedure and writing practice:
.agents/skills/component-requirements/SKILL.md. Worked example:
packages/foundation/text-versioning/CONTRACT.md.

Delete every comment, and every heading that would be empty, before handing off.
The heading carries the strength; statements are plain present tense, without "shall/should/must".
Each statement is necessary, singular, unambiguous, verifiable, free of implementation and says what happens on failure.
Each statement under Required behavior, Owned data, Invariants, Bounds (limits, objectives) and Best effort
starts with its ID (**XX-n**, never renumbered or reused). It is verified by a specification test titled with
that ID, unless it ends with (inspection), (analysis) or (demonstration).
-->

## Purpose

<!-- One or two sentences: what the unit is for and who consumes it (name the consuming units). -->

## Required behavior

<!--
Group by capability. Open a group with its source when it is not the unit's own purpose:
"Constrained by [<product or system heading>](<link>)."
For a library export: precondition, result, failure (error and what stays unchanged), concurrency.
Link a machine-readable interface specification instead of restating its shape.
Mark an accepted but unbuilt statement `(not built)`.
-->

**<Capability>.** Constrained by <source, as a link>.

- **XX-1** When <trigger>, <subject> <observable result>.
- **XX-2** If <invalid input or failure>, <response>; <what stays unchanged>.

## Services

<!--
Only for a unit with server-side logic. One row per service, approved by the owner before code.
More than four: give the reason here. Say that a statement no row names holds for the unit as a whole.
-->

| Service         | Responsible for      | Statements | May call | Not its job                           |
| --------------- | -------------------- | ---------- | -------- | ------------------------------------- |
| `<Name>Service` | <one responsibility> | XX-1, XX-2 | none     | <nearest thing a reader might expect> |

## Files

<!--
For every package and app, written before the code; rule: .agents/rules/service-structure.md#the-file-list.
Paths are relative to src/. Every source file has one row, tables, entries and testing/ included; test files have none.
"Must not hold" names the real temptation and the file where it belongs.
-->

| Folder      | Holds                  | May import from |
| ----------- | ---------------------- | --------------- |
| `<things>/` | <the one thing>        | `db/`           |
| `./`        | The entries and wiring | every folder    |

| File                          | Its job                                    | Must not hold                           |
| ----------------------------- | ------------------------------------------ | --------------------------------------- |
| `<things>/<thing>.service.ts` | `<Thing>Service`: <its row under Services> | <the temptation> (`<where it belongs>`) |
| `<things>/<thing>.rules.ts`   | Decides <which decisions>                  | <the temptation> (`<where it belongs>`) |

## Owned data

<!--
Only for a unit that persists state. What must hold about the data, not its layout:
authority and identity, integrity rules, lifecycle and retention (link the privacy concern),
the access paths the unit and its consumers need, any read-only join another unit may make.
Link the schema module and migrations as the interface specification; never copy tables or columns.
-->

- **XX-3** <Record> is identified by <identity>; <integrity rule>.

## Invariants

<!-- What holds in every execution, including failure, retry and concurrency. Link a system invariant instead of restating it. -->

## Bounds

<!--
Each bound is labelled. A chosen number that serves a requirement is labelled Policy and points at its source constant.
Never invent a number: a consequential unknown bound is a Needs clarification note.
-->

- **XX-4** **Limit:** <what is never exceeded, and what happens at the limit>.
- **XX-5** **Objective:** <measured target, with workload, percentile and measurement>.
- **Policy:** <chosen value that serves a requirement>: `<CONSTANT>` in <source link>.

> **Needs clarification:** <the open question, and whose decision it is>.

## Best effort

<!-- The attempt, its resource bound, its permitted failure and what it must never obstruct. -->

## Not required

<!-- What a reader might assume this unit does, and who does it instead (linked). -->

- <Responsibility>: <owner, as a link>.
