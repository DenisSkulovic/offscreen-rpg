# DEV-07A | Mechanical apps and packages formatting

Compact direct Change, commissioned by the owner on 2026-12-09. **In progress (batch 3 of 4 published).** No behavioral edits, ESLint, configuration, dependencies, or broad test runs.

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
| 3 | `apps/`, `packages/web/` | Published (see below) |
| 4 | Remaining `apps/` + `packages/` | Not started |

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
| Mechanical equivalence (`16d05d662`, parent → `--stdin-filepath` vs commit) | **52/52** PASS; **1** of them needs two passes (see below) |

Changed files: **52** (+7455 / −1877). Batch 2 formatting commit: `16d05d662`.

| Count | Workspace |
| ---: | --- |
| 28 | `packages/ai/models` |
| 24 | `packages/ai/agents` |

**Two-pass case:** `packages/ai/agents/src/tools/workspace-tools.ts`. Pinned Prettier 3.9.7 needs two passes to settle this file: the parent blob formatted twice with `--stdin-filepath` (second pass fed the first output) is identical to the committed file. No manual source edits.

## Batch 3 proof

Scoped inventory: **387** tracked files (`apps/`, `packages/web/`). Same `--list-different` / `--write` loop; one write round.

| Check | Result |
| --- | --- |
| Before `--list-different` | **23** files |
| After `--list-different` | **0** files (PASS) |
| Parser failures | **none** |
| Changed paths outside batch scope | **none** |
| Mechanical equivalence (`16164c36b`, parent → `--stdin-filepath` vs commit) | **23/23** PASS, all in one pass |

Changed files: **23** (+106 / −110). Batch 3 formatting commit: `16164c36b`.

| Count | Workspace |
| ---: | --- |
| 9 | `apps/web` |
| 8 | `packages/web/document-viewer` |
| 4 | `apps/api` |
| 1 | `apps/worker` |
| 1 | `packages/web/stories` |

NOT RUN: CI, ESLint, typecheck, unit/integration tests.

## Remaining

Batch 4, final scoped Prettier PASS across all `apps/` + `packages/`, independent review, and join to `main`.