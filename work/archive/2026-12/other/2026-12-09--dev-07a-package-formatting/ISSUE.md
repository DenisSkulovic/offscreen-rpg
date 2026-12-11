# DEV-07A | Mechanical apps and packages formatting

Compact direct Change, commissioned by the owner on 2026-12-09. **Done at source scope.** Candidate `a1ca149b64784a1c147e110a74b912c559bda197` independently accepted by ChatGPT on 2026-12-09. Merged to `main` at `b0bc08711b643e957cb471ff57fd791796d9e7fe` (candidate `a1ca149b6`). No behavioral edits, ESLint, configuration, dependencies, or broad test runs.

## Outcome

Apply the repository pinned Prettier (respecting `.prettierignore`) to tracked first-party `ts`, `tsx`, `js`, `mjs`, `cjs`, and `json` files under `apps/` and `packages/` only. Split into four formatting commits under the 100-file cap.

## Baseline

| Ref                              | SHA                                                             |
| -------------------------------- | --------------------------------------------------------------- |
| Integration target               | `main`                                                          |
| Branch base (accepted inventory) | `c4cd6945135cdb2ff8ea5bd45a630fc719e667c3`                      |
| Branch                           | `change/DEV-07A-package-formatting`                             |
| Worktree                         | `/home/dskul/projects/offscreen-rpg-dev-07a-package-formatting` |
| `origin/main` at qualification   | `52a129bc19a509771340ab6b5ff3b38724ce43fa`                      |

Full-scope inventory before any write: **1035** scoped tracked files; **211** Prettier failures (`pnpm exec prettier --check` on the full `apps/` + `packages/` inventory).

## Batches

| Batch | Scope                                                              | Status                |
| ----- | ------------------------------------------------------------------ | --------------------- |
| 1     | `packages/foundation/`, `packages/platform/`, `packages/commerce/` | Published (see below) |
| 2     | `packages/ai/models/`, `packages/ai/agents/`                       | Published (see below) |
| 3     | `apps/`, `packages/web/`                                           | Published (see below) |
| 4     | `packages/domain/`                                                 | Published (see below) |

## Cumulative proof

| Item                                                 | Result                                                             |
| ---------------------------------------------------- | ------------------------------------------------------------------ |
| Formatting commits                                   | `fb92a3b74`, `16d05d662`, `16164c36b`, `6192da2a1`                 |
| Changed files (unique, formatting commits only)      | **210**                                                            |
| Line delta (formatting commits)                      | **+13 659 / −4359**                                                |
| Each formatting commit paths                         | **apps/** or **packages/** only (verified)                         |
| Final full-scope `--list-different` (**1035** files) | **0** (PASS)                                                       |
| Mechanical equivalence (all batches)                 | **210/210** PASS                                                   |
| Two-pass Prettier cases                              | **1** (`packages/ai/agents/src/tools/workspace-tools.ts`, batch 2) |

NOT RUN: CI, ESLint, typecheck, unit/integration tests.

## Batch 1 proof

Scoped inventory: **238** tracked files. Command: `pnpm exec prettier --list-different` on that inventory, then `--write` only on reported paths, then repeat `--list-different`.

| Check                                                                       | Result                                        |
| --------------------------------------------------------------------------- | --------------------------------------------- |
| Before `--list-different`                                                   | **54** files                                  |
| After `--list-different`                                                    | **0** files (PASS)                            |
| Parser failures                                                             | **none**                                      |
| Changed paths outside batch scope                                           | **none**                                      |
| Mechanical equivalence (`fb92a3b74`, parent → `--stdin-filepath` vs commit) | **54/54** PASS (re-checked at batch 2 resume) |

Changed files: **54** (+4392 / −1693). Batch 1 formatting commit: `fb92a3b74`.

| Count | Workspace                                |
| ----: | ---------------------------------------- |
|    19 | `packages/platform/document-collections` |
|    13 | `packages/foundation/temporal-payloads`  |
|    10 | `packages/commerce/usage`                |
|     8 | `packages/foundation/db`                 |
|     2 | `packages/commerce/entitlements`         |
|     1 | `packages/foundation/text-versioning`    |
|     1 | `packages/platform/authn`                |

## Batch 2 proof

Scoped inventory: **66** tracked files (`packages/ai/models`, `packages/ai/agents`). Same `--list-different` / `--write` loop; **two** write rounds required (`workspace-tools.ts` needed a second pass for inventory PASS).

| Check                                                                       | Result                                                     |
| --------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Before `--list-different`                                                   | **52** files                                               |
| After `--list-different`                                                    | **0** files (PASS)                                         |
| Parser failures                                                             | **none**                                                   |
| Changed paths outside batch scope                                           | **none**                                                   |
| Mechanical equivalence (`16d05d662`, parent → `--stdin-filepath` vs commit) | **52/52** PASS; **1** of them needs two passes (see below) |

Changed files: **52** (+7455 / −1877). Batch 2 formatting commit: `16d05d662`.

| Count | Workspace            |
| ----: | -------------------- |
|    28 | `packages/ai/models` |
|    24 | `packages/ai/agents` |

**Two-pass case:** `packages/ai/agents/src/tools/workspace-tools.ts`. Pinned Prettier 3.9.7 needs two passes to settle this file: the parent blob formatted twice with `--stdin-filepath` (second pass fed the first output) is identical to the committed file. No manual source edits.

## Batch 3 proof

Scoped inventory: **387** tracked files (`apps/`, `packages/web/`). Same `--list-different` / `--write` loop; one write round.

| Check                                                                       | Result                          |
| --------------------------------------------------------------------------- | ------------------------------- |
| Before `--list-different`                                                   | **23** files                    |
| After `--list-different`                                                    | **0** files (PASS)              |
| Parser failures                                                             | **none**                        |
| Changed paths outside batch scope                                           | **none**                        |
| Mechanical equivalence (`16164c36b`, parent → `--stdin-filepath` vs commit) | **23/23** PASS, all in one pass |

Changed files: **23** (+106 / −110). Batch 3 formatting commit: `16164c36b`.

| Count | Workspace                      |
| ----: | ------------------------------ |
|     9 | `apps/web`                     |
|     8 | `packages/web/document-viewer` |
|     4 | `apps/api`                     |
|     1 | `apps/worker`                  |
|     1 | `packages/web/stories`         |

## Batch 4 proof

Scoped inventory: **344** tracked files (`packages/domain/`). Same `--list-different` / `--write` loop; one write round.

| Check                                                                       | Result                          |
| --------------------------------------------------------------------------- | ------------------------------- |
| Before `--list-different`                                                   | **81** files                    |
| After `--list-different`                                                    | **0** files (PASS)              |
| Parser failures                                                             | **none**                        |
| Changed paths outside batch scope                                           | **none**                        |
| Mechanical equivalence (`6192da2a1`, parent → `--stdin-filepath` vs commit) | **81/81** PASS, all in one pass |

Changed files: **81** (+1706 / −679). Batch 4 formatting commit: `6192da2a1`.

| Count | Workspace                          |
| ----: | ---------------------------------- |
|    45 | `packages/domain/story-play`       |
|    20 | `packages/domain/content-packages` |
|    14 | `packages/domain/storyteller`      |
|     2 | `packages/domain/stories`          |

## Integration considerations

Fetched `origin/main` at qualification. Since branch base `c4cd69451`, **13** tracked `apps/` + `packages/` paths changed on `main` (GAME-OBS-07A API request metrics, join `95814d67f`). **Zero** path intersection with this branch’s `apps/` + `packages/` diff since the same base (**210** formatting paths). No concurrent source conflict on identical paths observed; join still needs a normal merge/rebase onto current `main` before landing. **Not merged, rebased or conflict-resolved in this candidate.**

## Join

Formatting commits on the integration branch (preserved at join): `fb92a3b74`, `16d05d662`, `16164c36b`, `6192da2a1`. Merged `main` at `52a129bc1` before closure (`ec65d7ade`).

## Joined-tree proof

| Check                                                                                                               | Result       |
| ------------------------------------------------------------------------------------------------------------------- | ------------ |
| Full scoped tracked `apps/` + `packages/` Prettier `--list-different` (**1038** files on joined `main` `b0bc08711`) | **0** (PASS) |

Concurrent `main` changes since branch base `c4cd69451` added **3** scoped inventory files (for example GAME-OBS-07A API metrics sources); none reported `--list-different` failures separate from the accepted formatting set.
