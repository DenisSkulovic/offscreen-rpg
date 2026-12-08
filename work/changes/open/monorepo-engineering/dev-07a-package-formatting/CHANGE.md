# DEV-07A | Mechanical apps and packages formatting

Compact direct Change, commissioned by the owner on 2026-12-09. **In progress (batch 1 of 4 published).** No behavioral edits, ESLint, configuration, dependencies, or broad test runs.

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
| 2 | TBD | Not started |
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

NOT RUN: CI, ESLint, typecheck, unit/integration tests.

## Remaining

Batches 2–4, final scoped Prettier PASS across all `apps/` + `packages/`, independent review, and join to `main`.