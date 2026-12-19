# HEALTH-02 | One archive retention rule, applied by a command and checked

**Type:** Improvement
**State:** In progress
**Blocked:** no.
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19 (whole epic)

## Outcome

- One rule decides when an archived folder is deleted, stated in one place.
- `pnpm work:prune` deletes every folder past that rule. It writes a fixed-column ledger row per item (leaf, closed date, outcome in at most 120 characters, Git locator of the last commit that held it) and regenerates the archive index.
- `pnpm work:prune --check` fails while any folder is overdue, and runs in `docs:check`.
- No overdue folder remains.

## Requirements

- **Kind of change:** requirements change to the process (the retention rule), plus new tooling.
- **Requirements built to:** [work layout](../../../README.md) state and retention; [REPOSITORY-STRUCTURE](../../../../REPOSITORY-STRUCTURE.md) archive row and pruning gate; [archive README](../../../archive/README.md).
- **Open questions:** D2, for the owner. Recommended: keep the automatic two-day rule (owner decision 2026-12-10) and delete the owner-gated review at `REPOSITORY-STRUCTURE.md:74,134-138`.

## Scope

- **In scope:**
  - The rule text, in one owner, with the others linking to it.
  - The prune command and its check.
  - Pruning the 156 overdue folders (2026-12-08 to 2026-12-11).
  - Rewriting relative links into a deleted item as permanent links at its locator (WK-7).
- **Out of scope:** the backlog (74k lines), which gets its own review if the owner wants one. Rewriting the 573 existing ledger rows: they are records and stay as written; only rows written by `work:prune` follow WK-5.
- **Investigated source:** `work/archive/2026-12/` at `e6c836bb8`; pruning commit `b67e3a50a`.
- **Removed or replaced:** the contradicting retention paragraphs; the deletion gate, whose reconciliation steps became the closing gate (WK-1); the per-month archive index; 156 archive folders (recoverable from Git at the recorded locators).

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                         |
| ------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | Work records are not product                                                                                                 |
| System        | Unchanged   | No guarantee of the system changes                                                                                           |
| Component     | Changed     | New set [work/REQUIREMENTS.md](../../../REQUIREMENTS.md) (WK-1 to WK-7), proved by `work/test/work.test.mjs` in `docs:check` |
| Related pages | Changed     | `REPOSITORY-STRUCTURE.md`, `work/README.md`, `WORKFLOW.md` closure line, archive READMEs, ledger                             |

## Plan

1. D2, then the rule text.
2. Write the command. Before deleting, it moves nothing: an item's owned facts must already have a maintained home (the existing closure rule). The command only checks the date and writes the ledger.
3. Run the command, review the ledger diff, and commit the deletion as its own commit.

## Verification plan

- **Acceptance criteria:**
  - `--check` passes after pruning.
  - Negative case: a fixture folder dated three days ago makes `--check` fail.
  - Every deleted leaf has a ledger row whose locator `git show` resolves.
- **Checks:** `pnpm docs:check`; `pnpm check:structure`.

## Footprint

| Lines         | Expected added | Expected removed                        | Actual added | Actual removed |
| ------------- | -------------- | --------------------------------------- | ------------ | -------------- |
| Product code  | 0              | 0                                       |              |                |
| Tests         | ~40            | 0                                       |              |                |
| Documentation | ~200 (ledger)  | ~183,000 (archive), ~200 (ledger prose) |              |                |

## Progress

The set (WK-1 to WK-7), its tests and `pnpm work:prune` are built on `change/health-02-archive-retention`. Review 01 returned REVISE with H1 (a multi-line outcome breaks the row), H2 (duplicate rows for the 55 already-ledgered items) and M1 to M5. All are fixed:

- one-line outcomes;
- an existing row is kept;
- every input is checked before any write, including a clean tree and an `origin` remote;
- link rewriting covers titled, angled, image, definition and emptied-folder links, and skips code blocks;
- the two-day boundary and every refusal are tested;
- the docs workflow fetches full history.

WK-7 failing on overdue items is deliberate: whoever runs the checks prunes. Everything else in `work/test` passes.

Next: land the change, then run `pnpm work:prune` on `main`, so every locator is a `main` commit that a squash cannot orphan. Delete the month index `work/archive/2026-12/README.md` in the same commit.
