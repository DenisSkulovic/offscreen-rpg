# <path of the unit> requirements

<!--
The empty form of a unit's requirement set. Format: .agents/rules/requirement-sets.md.
Procedure: .agents/skills/component-requirements/SKILL.md.
Delete every comment before handing off. Keep every heading, in this order. A section or an Interface
part that does not apply holds one line instead of its table or list: `None: <reason>.`
-->

- **ID prefix:** `<XX>`
- **Kind:** <server package, web package, app, tool, infrastructure unit or document tree>
- **Owns:** <what this unit guarantees to its consumers, in one clause>.
- **Does not own:** <the nearest things a reader might expect here, each with a link to its owner>.

## Purpose

<What the unit is for, in one to three sentences, with a link to the product or system requirement it serves.>
Consumers: <the units that use it>.

## Promises

<!-- 1 to 12 outcomes that somebody outside the unit relies on, in words without code. -->

- **XX-P1** **<A name of a few words>.** <What others can rely on>.
  For: <the product rule, system requirement, decision or consumer it serves, as a link>.

## Interface

### Offers

| Name     | Kind                                   | Statements |
| -------- | -------------------------------------- | ---------- |
| `<name>` | <function, class, type, command, hook> | XX-1       |

### Errors

| Error             | Means           | What changed               | Statements |
| ----------------- | --------------- | -------------------------- | ---------- |
| `<class or code>` | <what is wrong> | <Nothing, or what remains> | XX-2       |

### Configuration

| Setting     | Required    | Checked by               | Statements |
| ----------- | ----------- | ------------------------ | ---------- |
| `<SETTING>` | <Yes or No> | <the function or schema> | XX-3       |

## Required behavior

### <Capability>

- **XX-1** When <trigger>, <subject> <observable result>. (for XX-P1)
- **XX-2** If <invalid input or failure>, <response>.
  <What stays unchanged.> (for XX-P1)

## Services

<!-- Approved by the owner before the code. More than eight services: say here why this is one package. -->

| Service         | Responsible for      | Statements | May call | Not its job                           |
| --------------- | -------------------- | ---------- | -------- | ------------------------------------- |
| `<Name>Service` | <one responsibility> | XX-1, XX-2 | none     | <nearest thing a reader might expect> |

## Files

<!-- Written before the code. Paths are relative to src/. Every source file has one row; test files have none. -->

| Folder      | Holds                  | May import from |
| ----------- | ---------------------- | --------------- |
| `<things>/` | <the one thing>        | `db/`           |
| `./`        | The entries and wiring | every folder    |

| File                          | Its job                                    | Must not hold                           |
| ----------------------------- | ------------------------------------------ | --------------------------------------- |
| `<things>/<thing>.service.ts` | `<Thing>Service`: <its row under Services> | <the temptation> (`<where it belongs>`) |

## Owned data

<!-- One row for each table, bucket, key family, queue or volume. Its layout stays in the schema. -->

| Data      | Kept until        | Erased by               | Statements |
| --------- | ----------------- | ----------------------- | ---------- |
| `<table>` | <event or period> | <the operation or unit> | XX-4       |

- **XX-4** <A record> is identified by <identity>. (for XX-P1)

## Invariants

- **XX-5** <What holds in every execution, including failure, retry and concurrency>. (for XX-P1)

## Bounds

- **XX-6** **Limit:** <what is never exceeded, and what happens at the limit>. (for XX-P1)
- **XX-7** **Objective:** <target, with workload, percentile and measurement>. (for XX-P1)

| Policy value | Value   | Serves |
| ------------ | ------- | ------ |
| `<CONSTANT>` | <value> | XX-6   |

## Best effort

- **XX-8** <What is attempted, what may be lost, how the loss shows and what it never obstructs>. (for XX-P1)

## Concerns

| Concern                   | Answer                      |
| ------------------------- | --------------------------- |
| Authorization             | <IDs, or `None: <reason>.`> |
| Untrusted input           |                             |
| Secrets and personal data |                             |
| Concurrent calls          |                             |
| Repetition and retry      |                             |
| A dependency fails        |                             |
| Atomicity                 |                             |
| Retention and erasure     |                             |
| Telemetry                 |                             |
| Paid or external calls    |                             |

## Not required

- <What a reader might expect here>: <its owner, as a link>.

## Open questions

- **Needs clarification:** <the question>. Decides: <who>. Waits: <IDs or work>.
- **Defect:** <what is wrong today, and what it causes>. Decides: <who, and what>. Waits: <IDs>.
