# Requirement sets | one format for the specification of every unit

**Owns:** the format of a unit's `REQUIREMENTS.md`: its opening, its sections and their order, the form of each entry, and how a statement is written. **Does not own:** the authority of requirements ([requirements law](../../AGENTS.md#requirements-are-the-authority-code-is-an-artifact)), what a requirement is and where one comes from ([documentation](documentation.md#requirement-sets)), the service and folder lists ([service structure](service-structure.md#the-service-list)), or the procedure of writing a set ([component requirements skill](../skills/component-requirements/SKILL.md)).

A unit is a package, an app, a tool, an infrastructure unit, or one of the trees `docs/` and `.agents/`. Its requirement set is its drawing ([engineering precision](engineering-precision.md)): whoever has read one can find anything in another, and sees at once what is missing. A drawing also says what each part is for: **a requirement without a reason is not a requirement yet.**

Every sentence here is binding. The [template](../skills/component-requirements/assets/REQUIREMENTS.md) is this format as an empty form. The [statement check](../project/PROJECT.md#commands) refuses what it can judge ([what it refuses](../project/PROJECT.md#commands)).

## One file

- **A unit has one set,** `REQUIREMENTS.md` in its root. A README holds no requirement.
- **The title is the unit's path:** `# <path of the unit> requirements`.
- **The opening is a list of four entries,** in this order: `ID prefix`, `Kind`, `Owns`, `Does not own`.
- **The kind is one of these:** server package, web package, app, tool, infrastructure unit, document tree.

## The sections

Every set has all of these headings, in this order, and no other heading of the second level.

| Section           | What it answers                                                                 | Form                                                                        |
| ----------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Purpose           | What is the unit for, and who uses it?                                          | One to three sentences, then `Consumers:` and their names                   |
| Promises          | What can others rely on, and what is each part of the set for?                  | The [promises](#promises), at most 12                                       |
| Interface         | What does a consumer get, which errors can it receive, which settings are read? | Three tables: Offers, Errors, Configuration                                 |
| Required behavior | What does the unit do, and what happens when it cannot?                         | Statements, under a `###` heading for each capability                       |
| Services          | Which services is it made of?                                                   | The [service list](service-structure.md#the-service-list)                   |
| Folders           | Which folders is it made of, and what may each import?                          | The [folder list](service-structure.md#the-folder-list)                     |
| Owned data        | Which data is it the authority for, how long, and who erases it?                | A table, then statements about identity and integrity                       |
| Invariants        | What holds in every execution, whatever fails?                                  | Statements                                                                  |
| Bounds            | Which quantities are limited or aimed at?                                       | Statements that begin with **Limit:** or **Objective:**, then policy values |
| Best effort       | What may be lost, and how does the loss show?                                   | Statements                                                                  |
| Concerns          | Has each question that is easily forgotten been answered?                       | One table with fixed rows                                                   |
| Not required      | What might a reader expect here that this unit does not do?                     | A list that links the owner                                                 |
| Open questions    | What is not settled, and what is known to be wrong?                             | A list of [questions and defects](#open-questions)                          |

- **A section is never left out and never empty.** One that does not apply holds a single line: `None: <reason>.` Silence would leave the reader to guess whether it was considered.
- **The same holds for the three parts of Interface,** which are always present under their `###` headings.
- **The reason names the fact that makes the section empty:** "None: nothing is stored." "None: not applicable." is not a reason.

### Promises

Hundreds of statements, each correct, do not show whether the whole makes sense. So a set has two levels: a few **promises**, which a person can read in a minute and judge, and the **statements** that keep them.

```markdown
- **CA-P2** **A slow cache never holds up its caller.** A caller gets an answer or an error within its deadline.
  For: [bounded waits](../../../docs/system/performance-and-capacity.md#required-behavior), [Orders](../../domain/orders/REQUIREMENTS.md).
```

1. **It is an outcome somebody outside the unit relies on,** in words the owner understands: no function name, no table, no code. What the unit finds convenient is not a promise.
2. **It has a name of a few words,** in bold after its ID. The ID is the set's prefix, `P` and a number that is never used again.
3. **`For:` links what it serves,** as exactly as the target allows: a product rule, a system requirement, a decision record, an external contract, or the consumer that needs it. Many promises exist only for a consumer; that is a complete reason.
4. **There are 1 to 12.** More means that some are statements, or that the unit does several jobs.
5. **A promise has no test of its own.** Its statements are tested, and the [review](#review) judges whether they are enough.
6. **It speaks the language of its unit's level,** as do the statements, reasons and tables: outside the product layer no product word stands in them ([law 4](architecture-boundaries.md#engineering-laws)). The product's case belongs in `For:`.

**Every statement ends with the promise it keeps:** `(for CA-P2)`, or two when each would break. The reason is found by the **removal test**, never by looking for a promise that sounds related: _take this statement away, let the code do the opposite; what goes wrong, and for whom?_

| What goes wrong                                                | The statement…                                                                                                                                                                                               |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A promise breaks, and its words make that plain                | Names the promise                                                                                                                                                                                            |
| A promise breaks, but a reader would not see how               | Names the promise, and its last sentence says it: "Without it, a retry would send twice."                                                                                                                    |
| Somebody outside is hurt, and no promise says so               | Shows a missing promise. Add it with its source                                                                                                                                                              |
| Nothing, because other statements already say it               | Is a repetition or a consequence. Remove it, and let its test name the statement that remains. Keep it only when an engineer who meets the others could still get this case wrong                            |
| Nothing anybody can name; it is there because the code does it | Ends with `(no reason found)` and stands under Open questions. The behavior stays until its owner decides. **This is an honest answer; an invented reason is a High finding**, because it hides the question |

**Precedence.** Product rules stand above system requirements, these above a unit's promises, and promises above statements. A lower level never narrows, widens or overrides a higher one. Two levels that disagree are a defect: the higher one holds until one of the two is corrected, and when the lower turns out to be right, the higher is changed first, by whoever decides it.

### Interface

| Part          | Columns                                   | Holds                                                                                                                                                                  |
| ------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Offers        | Name, Kind, Statements                    | Every name a consumer can use, by entry: exports, commands, values. An app names its generated description instead of its routes; a web package its screens and hooks. |
| Errors        | Error, Means, What changed, Statements    | Every refusal and error a consumer can tell apart, under the exact name or code it receives                                                                            |
| Configuration | Setting, Required, Checked by, Statements | Every setting the unit reads, or that is handed to it at start                                                                                                         |

Signatures, columns and route bodies stay in the source, the schema and `openapi.json`, which the set links. The table holds names and what they promise.

### Owned data

The table has the columns Data, Kept until, Erased by, Statements, with one row for each table, bucket, key family, queue or volume. Its layout stays in the schema. A unit whose source declares tables cannot say `None:`.

### Open questions

One list holds both, and an entry goes when it is settled or repaired:

```markdown
- **Needs clarification:** <the question>. Decides: <who>. Waits: <IDs or work>.
- **Defect:** <what is wrong today, and what it causes>. Decides: <who, and what>. Waits: <IDs>.
```

**This is the home of every known defect of the unit** that nobody works on now. An issue is opened only when the owner chooses to repair it ([what gets an issue](github-issues.md#what-gets-an-issue)). An entry may link a closed issue for its details, and still says by itself what is wrong. A general set that is copied to other projects keeps a defect that names pages of this one on a [project page](../project/PROJECT.md#places) and links it. `Waits:` is left out when no statement is concerned. A weakness that somebody could exploit never stands here. Proof that is still missing is no defect and belongs to the README's known gaps.

### Concerns

These are the rows, always all of them and in this order. Each is answered with the IDs of the statements that settle it, or with `None: <reason>.`

| Concern                   | The question                                                  |
| ------------------------- | ------------------------------------------------------------- |
| Authorization             | Who may do this, and what does everybody else receive?        |
| Untrusted input           | What arrives from outside, and what refuses it?               |
| Secrets and personal data | Which are touched, and where may they never appear?           |
| Concurrent calls          | What happens when two of them meet?                           |
| Repetition and retry      | What happens when the same call arrives twice?                |
| A dependency fails        | What does the caller receive, and what has changed?           |
| Atomicity                 | What happens together or not at all?                          |
| Retention and erasure     | When does stored data go, and what is left?                   |
| Telemetry                 | What does an operator see, and what must not be recorded?     |
| Paid or external calls    | What spends money or acts outside, and what keeps it to once? |

A question without an answer is an entry under Open questions, and the row links there. **Never write an answer that no source supports:** a gap found here is a requirements change and goes to its [owner](decision-rights.md).

## A statement

```markdown
- **CA-14** When a command does not answer within its deadline, the call rejects with `CacheTimeoutError`.
  The value in Redis is unknown.
```

1. **It begins with its ID** in bold: the set's prefix and a number that is never changed or used again.
2. **It holds one obligation.** A test named after it cannot pass while half of it is wrong. "And also" makes two statements.
3. **It has at most 60 words.** Each sentence starts on its own line.
4. **It is written in one of five forms:**

   | Form     | Shape                                                             |
   | -------- | ----------------------------------------------------------------- |
   | Always   | `<subject> <does>.`                                               |
   | Event    | `When <trigger>, <subject> <does>.`                               |
   | Failure  | `If <what goes wrong>, <response>.` and then what has not changed |
   | State    | `While <state>, <subject> <does>.`                                |
   | Optional | `Where <something is configured>, <subject> <does>.`              |

5. **It is in the present tense,** without "shall", "should" or "must": its section says how strongly it holds.
6. **Two readers understand the same thing.** No "appropriate", "fast", "properly", "as needed", "etc." or "supports".
7. **It can be shown false** by a test, or ends with the one other way it is verified: `(inspection)`, `(analysis)` or `(demonstration)`.
8. **It names no mechanism** that could be replaced while the promise is kept. The parts have their own sections.
9. **`(not built)` marks a statement** that is accepted and not met yet.
10. **It ends with the promise it keeps,** `(for CA-P2)` ([promises](#promises)). The order is: the obligation, its verification method or `(not built)`, the sentence that says what would go wrong without it, the promise.
11. **What another unit must do stands in that unit's set.** Here it is linked, never repeated.
12. **It holds no history:** no date, approval, work item, migration number, pinned commit or test result. Git, the work items and the decision records keep those.

**Removing a statement** retires its number. The pull request lists each one with the statement that covers it or the decision that ended it, so that nothing required disappears unseen.

**Splitting a statement** leaves the old ID on its main obligation and gives the others new numbers. Their tests are renamed with them.

**A table cell has at most 200 characters.** What needs more is a statement, and the cell cites its ID.

**A table is written without padding:** one space on each side of a cell and `---` under each heading, so that a changed cell changes one line. Prettier leaves these files alone, because it would pad them.

## Review

A reviewer reads the set without the code and answers: could another engineer build the same unit from it? Is each `None:` true? Does each statement hold one obligation? Is there a source for every promise? A "no" is a finding of the severity its [consequence](review-policy.md#finding-severity-and-blocking) earns.

A new or changed set is also read along its reasons, by somebody other than its author:

- **Upwards, without the author's answer.** The reviewer gets the promises and the changed statements with their `(for …)` removed, applies the removal test to each and names a promise or none. Every difference from the author's reason is settled: one of the two is wrong, or a promise is unclear. Where the author's reason stands, the statement says what would go wrong without it, because one reader did not see it.
- **Downwards.** For each promise: suppose all its statements hold; how could it still be broken? For each product rule and system requirement that concerns the unit: which promise carries it? What nobody carries is a gap.
