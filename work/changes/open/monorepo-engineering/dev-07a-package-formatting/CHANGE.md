# DEV-07A | Mechanical apps and packages formatting

Compact direct Change, commissioned by the owner on 2026-12-09. **In progress (batch 2 of 4 published).** No behavioral edits, ESLint, configuration, dependencies, or broad test runs.

## Outcome

Apply the repository pinned Prettier (respecting `.prettierignore`) to tracked first-party `ts`, `tsx`, `js`, `mjs`, `cjs`, and `json` files under `apps/` and `packages/` only. Split into four formatting commits under the 100-file cap.

## Baseline

| Ref | SHA |
| --- | --- |
| Integration target | `main` |
| Branch base (accepted inventory) | `c4cd6945135cdb2ff8ea5bd45a630fc719e667c3` |
| Branch | `change/DEV-07A-package-formatting` |
| Worktree | `/home/dskul/projects/offscreen-rpg-dev-07a-package-formatting` |

Full-scope inventory before any write: **1035** scoped tracked files; **211** Prettier failures (`pnpm exec prettier --check` on the full `apps/` + `packages/` inventory).

## Batches

| Batch | Scope | Status |
| --- | --- | --- |
| 1 | `packages/foundation/`, `packages/platform/`, `packages/commerce/` | Published (see below) |
| 2 | `packages/ai/models/`, `packages/ai/agents/` | Published (see below) |
| 3 | TBD | Not started |
| 4 | TBD | Remaining `apps/` + `packages/` |

## Batch 1 proof

Scoped inventory: **238** tracked files. Command: `pnpm exec prettier --list-different` on that inventory, then `--write` only on reported paths, then repeat `--list-different`.

| Check | Result |
| --- | --- |
| Before `--list-different` | **54** files |
| After `--list-different` | **0** files (PASS) |
| Parser failures | **none** |
| Changed paths outside batch scope | **none** |
| Mechanical equivalence (`fb92a3b74`, parent → `--stdin-filepath` vs commit) | **54/54** PASS (re-checked at batch 2 resume) |

Changed files: **54** (+4392 / −1693). Batch 1 formatting commit: `fb92a3b74`.

| Count | Workspace |
| ---: | --- |
| 19 | `packages/platform/document-collections` |
| 13 | `packages/foundation/temporal-payloads` |
| 10 | `packages/commerce/usage` |
| 8 | `packages/foundation/db` |
| 2 | `packages/commerce/entitlements` |
| 1 | `packages/foundation/text-versioning` |
| 1 | `packages/platform/authn` |

## Batch 2 proof

Scoped inventory: **66** tracked files (`packages/ai/models`, `packages/ai/agents`). Same `--list-different` / `--write` loop; **two** write rounds required (`workspace-tools.ts` needed a second pass for inventory PASS).

| Check | Result |
| --- | --- |
| Before `--list-different` | **52** files |
| After `--list-different` | **0** files (PASS) |
| Parser failures | **none** |
| Changed paths outside batch scope | **none** |
| Mechanical equivalence (`16d05d662`, parent → `--stdin-filepath` vs commit) | **51/52** PASS; **1** mismatch (see below) |

Changed files: **52** (+7455 / −1877). Batch 2 formatting commit: `16d05d662`.

| Count | Workspace |
| ---: | --- |
| 28 | `packages/ai/models` |
| 24 | `packages/ai/agents` |

**Mechanical equivalence exception:** `packages/ai/agents/src/tools/workspace-tools.ts`. Inventory PASS uses `prettier --write` on the file path; the equivalence check uses `git show parent | prettier --stdin-filepath`. Pinned Prettier 3.9.7 yields a stable file-path fixpoint that differs by one `safeParse(...)` break from the single-pass `--stdin-filepath` output on the parent blob. No manual source edits were applied; scoped `--list-different` remains **0** on the 66-file inventory.

NOT RUN: CI, ESLint, typecheck, unit/integration tests.

## Remaining

Batches 3–4, final scoped Prettier PASS across all `apps/` + `packages/`, independent review, and join to `main`.