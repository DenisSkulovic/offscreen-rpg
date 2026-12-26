# work requirements

- **ID prefix:** `WK`
- **Kind:** document tree
- **Owns:** the shape of the open records, what a deferred item says, where a closed work item is filed, when it is deleted, and the ledger row that keeps it recoverable.
- **Does not own:** what the kinds of work item and their states are ([process model](../WORKFLOW.md#work-items)), which work is selected ([queue](QUEUE.md)), the layout of the tree and the names of the records ([work README](README.md)), when session minutes are written ([session minutes](../.agents/rules/session-minutes.md)), or the lasting documentation ([docs](../docs/REQUIREMENTS.md)).

## Purpose

`work/` holds the temporary records of work: what is under way, what is put off, what closed in the last days, and one line for everything that closed before.
Consumers: the owner, who wants to know what is being worked on; and coding agents and engineers, who find their task there and take over what others began.

## Promises

- **WK-P1** **One list shows all that is under way.** Every current undertaking stands in it once, with its parts inside its folder, and each record says in one word how far it is. Being on the list starts nothing: the queue names what the owner has chosen from it. What is put off stands apart, with the reason and what would bring it back. The page that says what already works is read again at least once a month. Whether a record is true, only its author can say.
  For: [work items and their states](../WORKFLOW.md#work-items), [the owner stays aware](../AGENTS.md#engineering-conduct), [selection](QUEUE.md), [what is demonstrated](../STATUS.md).
- **WK-P2** **Finished work gets out of the way.** What is closed leaves the current work, and two days later this folder. So nobody takes an old plan for a task. A finished part stays with the larger work it belongs to until all of that is finished.
  For: [retiring work artifacts](../WORKFLOW.md#work-items), [work is temporary coordination](../REPOSITORY-STRUCTURE.md#4-work-is-temporary-coordination-not-product-truth).
- **WK-P3** **Tidying up loses nothing and breaks nothing.** What is still worth knowing has moved to a lasting page before a piece of work closes. Everything deleted can be brought back with what one line says, and links to it go on working.
  For: [closing gate](../REPOSITORY-STRUCTURE.md#closing-gate), [closure ledger](../WORKFLOW.md#artifacts), [`main` stays green](../docs/system/engineering-environment.md#engineering-system).
- **WK-P4** **Somebody else can take over.** The record of a task that is being built has a place for what it should achieve, what belongs to it, how it is checked and how far it is.
  For: [issue record](../WORKFLOW.md#artifacts), [resuming work](../AGENTS.md#start).

## Interface

### Offers

| Name                                           | Kind    | Statements                         |
| ---------------------------------------------- | ------- | ---------------------------------- |
| The Open table of the [README](README.md#open) | index   | WK-12                              |
| The records under `open/`                      | records | WK-9 to WK-11, WK-13, WK-14, WK-16 |
| `ledger/<yyyy-mm>.md`                          | records | WK-3, WK-6                         |
| `pnpm check:work`                              | command | WK-9 to WK-15                      |
| `pnpm work:prune [--today <date>]`             | command | WK-3 to WK-6, WK-8                 |

`pnpm docs:check` runs `pnpm check:work` and the check of the archive.

### Errors

| Error                                                   | Means                                                                     | What changed | Statements       |
| ------------------------------------------------------- | ------------------------------------------------------------------------- | ------------ | ---------------- |
| `WK-<n> <what is wrong>` from `pnpm check:work`         | A record, the Open table or `STATUS.md` breaks the statement of that name | Nothing      | WK-9 to WK-15    |
| A cause, then `work:prune changed nothing.`             | The tree, the archive or an argument is not fit for deleting              | Nothing      | WK-5             |
| A failed case of `pnpm docs:check` that names the items | Closed items are filed wrongly, are due, or have a broken ledger row      | Nothing      | WK-2, WK-6, WK-7 |

### Configuration

None: both commands read only their arguments and the repository.

## Required behavior

### The open records

The states are those of the [process model](../WORKFLOW.md#work-items); Done, Cancelled and Superseded are terminal.

- **WK-16** Every work item that is under way has a folder under `work/open/`, its own or inside the folder of the item it belongs to. (inspection) (for WK-P1)
- **WK-9** Every item folder under `work/open/` holds exactly one record named by its type: `INITIATIVE.md`, `PROPOSAL.md`, `EPIC.md` or `ISSUE.md`.
  An item folder is a top-level folder, or a folder inside an item folder other than `reviews/`, `prototypes/` and `evidence/`. (for WK-P1)
- **WK-10** The first `**State:**` line of a record holds exactly one state of its type and nothing else. (for WK-P1)
- **WK-11** An item in a terminal state stands under `work/open/` only while the item it belongs to is not in one.
  At the top level nothing holds it, so it is archived. (for WK-P2)
- **WK-12** The Open table of the [work README](README.md#open) has exactly one row for each top-level folder under `work/open/`, linking its record, and no row for a folder that does not exist. (for WK-P1)
- **WK-13** An `ISSUE.md` in state In progress or In verification has the headings Outcome, Requirements, Scope, Specification impact, Plan, Verification plan, Footprint and Progress. (for WK-P4)
- **WK-14** An `ISSUE.md` whose `**Branch:**` line names a branch that is a strict ancestor of `main` is in a terminal state.
  A branch that does not exist is not checked.
  Without it, work that has landed would still look unfinished. (for WK-P1, WK-P2)
- **WK-15** `STATUS.md` has a line `**As of:** <yyyy-mm-dd>` with a day at most 30 days before today.
  The failure is deliberate: whoever runs the checks next reads the page again, corrects it and renews the day. (for WK-P1)

### Putting an item off

- **WK-17** The record of an item under `work/backlog/` says why it was put off and what would bring it back. (inspection)
  Without it, nobody could tell when to look at it again. (for WK-P1)

### Closing an item

- **WK-1** A top-level item moves to the archive only after everything it still owns has a maintained home outside `work/`: findings, limitations, deferred proof and unique evidence. (inspection) (for WK-P3)
- **WK-2** A closed top-level item is filed at `work/archive/<yyyy-mm>/<area>/<yyyy-mm-dd>--<slug>/`, where `<yyyy-mm-dd>` is the calendar day it closed and `<yyyy-mm>` the month of that day.
  Without it, nobody could tell when it is due to go. (for WK-P2)

### Deleting a closed item

- **WK-3** When `pnpm work:prune` runs, every archived item that closed two or more days before today leaves the tree, and the ledger of its closing month, `work/ledger/<yyyy-mm>.md`, holds exactly one row for it.
  A row that names it already is kept. (for WK-P2, WK-P3)
- **WK-6** A row that `pnpm work:prune` writes holds the name of the item's folder, its closing day, a one-line outcome of at most 120 characters and a locator `<sha>:<path>`.
  The full 40-character SHA names a commit whose tree contains the item at that path, so `git show <locator>` recovers it. (for WK-P3)
- **WK-4** When `pnpm work:prune` deletes an item, every relative Markdown link to a path that went with it (the item, a file in it, a folder left empty) becomes a permanent link to the same path and anchor at the item's locator.
  Links inside code blocks stay as written. (for WK-P3)
- **WK-5** If the tree has uncommitted changes to tracked files, `work/archive/` holds an untracked file, a folder name does not match WK-2, `--today` is no calendar date, or there is no `origin` remote, `pnpm work:prune` refuses and names the cause.
  No item is deleted, no row written and no link changed. (for WK-P3)
- **WK-8** Every file that `pnpm work:prune` writes passes the format check of the repository (`pnpm format:check`).
  Without it, the pull request that tidies up would be refused until somebody formats its files by hand. (for WK-P3)

## Services

None: the unit is text; the two commands belong to the [repository tools](../scripts/repo-tools/README.md).

## Files

None: this section lists the source of packages and apps; the layout of this tree is in the [README](README.md#layout).

## Owned data

| Data                               | Kept until                                      | Erased by         | Statements  |
| ---------------------------------- | ----------------------------------------------- | ----------------- | ----------- |
| An open item, with all it contains | It is closed and moved to the archive           | Nobody            | WK-1, WK-11 |
| A deferred item                    | The owner makes it current or rejects it        | Whoever closes it | WK-17       |
| A session log                      | Not settled ([open questions](#open-questions)) | Nobody yet        | None        |
| An archived item                   | Two days after it closed; Git keeps it for good | `pnpm work:prune` | WK-3, WK-7  |
| A ledger row                       | Always                                          | Nobody            | WK-3, WK-6  |

## Invariants

- **WK-7** No archived item that closed more than two days before today is in the tree; while there is one, `pnpm docs:check` fails and names it.
  The failure is deliberate: whoever runs the checks next prunes the archive.
  The day between this and WK-3 is grace for an item that was filed on another calendar day than it closed. (for WK-P2)

## Bounds

| Policy value                                   | Value            | Serves |
| ---------------------------------------------- | ---------------- | ------ |
| Age at which `pnpm work:prune` deletes an item | 2 days or more   | WK-3   |
| Age at which the check fails                   | More than 2 days | WK-7   |
| Age of the day in `STATUS.md`                  | 30 days at most  | WK-15  |

## Best effort

None: a check passes or names what is wrong, and a deletion is complete or refused.

## Concerns

| Concern                   | Answer                                                                                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: whoever works in a checkout may prune it; the result reaches `main` only through a pull request that the owner merges.                                          |
| Untrusted input           | None: the records are written by contributors, and the commands read nothing from outside.                                                                            |
| Secrets and personal data | None: neither belongs in a file that Git keeps ([secrets and credentials](../docs/system/security-boundaries.md#secrets-and-credentials)); no command here reads any. |
| Concurrent calls          | None: each checkout is pruned by itself, and two prunes meet in Git as changes to the same ledger.                                                                    |
| Repetition and retry      | WK-3: an item that is gone is not found again, and an existing row is kept.                                                                                           |
| A dependency fails        | WK-5                                                                                                                                                                  |
| Atomicity                 | WK-5: everything is judged before the first change. A run that is cut off leaves uncommitted changes in a tree that was clean.                                        |
| Retention and erasure     | WK-3, WK-6, WK-7                                                                                                                                                      |
| Telemetry                 | None: the commands print their result, and nothing else is recorded.                                                                                                  |
| Paid or external calls    | None: the commands use only Git on this machine.                                                                                                                      |

## Not required

- **An index of archived items.** The folder listing is the index during the two days; after that, the ledger is.
- **Review before deletion.** What is worth keeping has moved before the item closes (WK-1); deletion needs no further decision.
- **Rewriting existing ledger rows.** Rows written before WK-6 are records and stay as written.
- **Retention of `backlog/`.** A backlog item stays until the owner makes it current or rejects it ([work README](README.md#layout)).

## Open questions

### Defects to fix

- **WK-P1:** the text beside an item in the [Open table](README.md#open) is written by hand and has fallen behind. It says that two parts of the Story Play renewal are built and not joined, while the records of all six are Done; that the requirement sets are not selected, while their epic is in progress; that issue 04 of the operational observability is open, while it is Superseded; and that HEALTH-03 and HEALTH-04 come next, while both are Done. Target: the table says no more than the records do. Decides: the tech lead, how.
- **WK-17:** the records of the [platform estate](backlog/platform-estate-simplification/PROPOSAL.md) and the [invention permission](backlog/invention-permission/PROPOSAL.md) do not say what would bring them back. Decides: whoever keeps the records.
- The [repository structure](../REPOSITORY-STRUCTURE.md#smell-loose-planning-documents-outside-an-owner) says that a check refuses a loose planning document in this folder. None does: `pnpm check:work` looks at folders only, so a file such as `work/open/AUDIT-x.md` passes. Decides: the tech lead, whether the check or the sentence changes.
- **WK-15:** the [status page](../STATUS.md) carries a recent day and still says that a story that goes on over several steps is not built yet. The check compares the day alone. Decides: whoever renews the day next.

### Questions for the owner

- **Needs clarification:** when do session logs go? More than 450 files lie in [sessions](sessions/README.md), and the [repository structure](../REPOSITORY-STRUCTURE.md#4-work-is-temporary-coordination-not-product-truth) says only that old logs retire. Recommended: an entry goes 30 days after its date, once its decisions have moved to their places; Git keeps it. Decides: the owner, because files are deleted. Waits: WK-P2.

### For the tech lead to find out

Nothing is open.
