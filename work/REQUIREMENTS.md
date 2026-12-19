# Work records requirements

Component requirements of the work records tree `work/`, ID prefix `WK`. **Owns:** where a closed work item is filed, when it is deleted, the ledger row that keeps it recoverable, and the checked shape of the open records. **Does not own:** what the work item types are and their lifecycle, which is the [process model](../WORKFLOW.md#work-items); the layout of `open/`, `backlog/` and the record names, which is the [work README](README.md); documentation under `docs/`, which is the [documentation requirements](../docs/REQUIREMENTS.md). The source map is the [work README](README.md).

## Purpose

`work/` holds the temporary coordination records of the process: current, deferred and recently closed work items, and the ledger of every closed one. Coding agents and the owner read it to find current work. Git keeps every version, so a closed item needs to stay in the tree only long enough for its results to be reconciled.

## Required behavior

**Closing an item.** Constrained by the [process model](../WORKFLOW.md#work-items) Definition of Done.

- **WK-1** A top-level item moves to the archive only after everything it still owns (findings, limitations, deferred proof, unique evidence) has a maintained home outside `work/`, so deleting it loses nothing that is not in Git history (inspection).
- **WK-2** A closed top-level item is filed at `work/archive/<yyyy-mm>/<area>/<yyyy-mm-dd>--<slug>/`, where `<yyyy-mm-dd>` is the calendar day it closed and `<yyyy-mm>` is that day's month.

**Deleting an archived item.**

- **WK-3** When `pnpm work:prune` runs, every archived item closed two or more days before today is deleted from the tree, and the ledger `work/ledger/<yyyy-mm>.md` of its closing month holds exactly one row for it: a new row, unless one already names its leaf.
- **WK-4** When `pnpm work:prune` deletes an item, every relative Markdown link that pointed at a path the deletion removed (the item, a file in it, or a folder it leaves empty) becomes a permanent link to the same path and anchor at the item's locator; links inside code blocks are left as written.
- **WK-5** If the tree has uncommitted changes to tracked files, `work/archive/` holds any untracked file, an archive folder's name does not match WK-2, `--today` is not a calendar date, or the repository has no `origin` remote, `pnpm work:prune` refuses and names the cause; it deletes nothing, writes no row and rewrites no link.
- **WK-8** Every file `pnpm work:prune` writes or rewrites passes the repository's format check (`pnpm format:check`), so a prune never turns `main` red.

**The ledger.**

- **WK-6** A row written by `pnpm work:prune` holds the item's leaf, its closing date, a one-line outcome of at most 120 characters, and a locator `<sha>:<path>`: the full 40-character SHA of a commit whose tree contains the item at `<path>`, so `git show <locator>` recovers it.

**The open records.** The state enums are in the [process model](../WORKFLOW.md#work-items). Initiatives, epics and issues share the issue states; a design proposal is Exploring, Baselined, Done, Cancelled or Superseded. Done, Cancelled and Superseded are terminal.

- **WK-9** Every item folder under `work/open/` holds exactly one record named by its type (`INITIATIVE.md`, `PROPOSAL.md`, `EPIC.md` or `ISSUE.md`). An item folder is a top-level folder, `implementation/`, or a folder inside an item folder other than `reviews/`, `prototypes/` and `evidence/`.
- **WK-10** A record's first `**State:**` line holds exactly one value of its type's state enum, and nothing else; qualifiers go on the lines after it.
- **WK-11** A top-level item under `work/open/` is not in a terminal state (it is archived instead), and a terminal nested item does not sit under a terminal parent.
- **WK-12** The Open table of the [work README](README.md) has exactly one row for each top-level folder under `work/open/`, linking to its record, and no row for a folder that does not exist.
- **WK-13** An `ISSUE.md` in a state from In progress on has the headings Outcome, Requirements, Scope, Specification impact, Plan, Verification plan, Footprint and Progress.
- **WK-14** An `ISSUE.md` whose `**Branch:**` line names a branch that is a strict ancestor of `main` is Done, Cancelled or Superseded. A branch that does not resolve is not checked.
- **WK-15** `STATUS.md` has an `**As of:** <yyyy-mm-dd>` line no more than 30 days before today, so the page that says what is demonstrated cannot go stale unnoticed. The failure is deliberate, like WK-7: whoever next runs the checks re-reads the page and renews the date.

`pnpm check:work` (part of `pnpm docs:check`) verifies WK-9 to WK-15 and names each refusal.

## Invariants

- **WK-7** The tree never holds an archived item closed more than two days before today; `pnpm docs:check` fails while one exists and names it. The failure is deliberate: whoever next runs the checks prunes the archive. The day between WK-3's "two or more" and this check's "more than two" is grace for an item filed on a different calendar day.

## Not required

- **An index of archived items.** The folder listing is the index during the two days; after that, the ledger is.
- **Review before deletion.** Reconciliation happens before the item closes (WK-1); deletion needs no further decision. Git keeps every deleted version.
- **Rewriting existing ledger rows.** Rows written before WK-6 are records and stay as written.
- **Retention of `backlog/`.** A backlog item stays until the owner makes it current or rejects it ([work README](README.md#layout)).
