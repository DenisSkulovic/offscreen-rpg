# HEALTH-02 | One archive retention rule, applied by a command and checked

**Type:** Improvement
**State:** Done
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

| Lines                      | Expected added | Expected removed | Actual added | Actual removed |
| -------------------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code               | 0              | 0                | 0            | 0              |
| Tooling (`work-prune.mjs`) | not estimated  | 0                | 214          | 0              |
| Tests (`work/test`)        | ~40            | 0                | 316          | 0              |
| Documentation and records  | ~200           | ~183,400         | 399          | 183,730        |

The tests grew past the estimate because review 01 asked for every refusal, the two-day boundary and each link shape.

## Progress

Done. Next in the epic: HEALTH-03.

## Verification record

- `node --test work/test/work.test.mjs` on `main` at `9eace9e55`: 13/13 PASS.
- `remark . --frail`: 35 warnings, the same set as before the prune, none into `work/archive/`. They belong to HEALTH-01.
- `check:structure` (the target's copy) passed at both merges.
- Independent review 01: REVISE (H1 multi-line outcome, H2 duplicate rows, M1–M5). Review 02 confirmed the fixes: ACCEPT WITH FIXES (a malformed `%` link target, untracked archive files). Both were fixed and tested before the merge.
- Full `pnpm docs:check`: NOT RUN as a whole, because its link step fails on the 35 inherited links (HEALTH-01).

## Closure

- **Specifications reconciled:**
  - new [work records requirements](../../../REQUIREMENTS.md);
  - retention now has one owner, linked from WORKFLOW, REPOSITORY-STRUCTURE (its deletion gate became the closing gate), `work/README.md`, `work/archive/README.md` and repository maintenance;
  - `docs.yml` fetches full history for the ledger locators.
- **Removed:**
  - the contradicting retention text;
  - the month index `work/archive/2026-12/README.md`;
  - the stale `orphan-docs.mjs` row in the repo-tools index;
  - 156 archived items (183,699 lines), recoverable at `a401970ae`.
  - `pnpm work:prune` wrote 101 ledger rows; 55 items already had one. The prune commit message says 100 and 56, and this record is the correct count.
- **Merges:** `a401970ae` (squash of `change/health-02-archive-retention`), `9eace9e55` (prune). The worktree `../offscreen-rpg-health-02` and the branch are retired.
- **Remaining:** none for this issue. HEALTH-05 can add a pre-push prompt to prune.
