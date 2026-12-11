# DEV-07C-4 batch 1 | ESLint mandatory braces (scoped)

Compact direct Change on `change/DEV-07C-4-eslint-mandatory-braces`. **Done at source scope.** Candidate `3960644e83a92b52a4cc9118907f9b7d990ebda5` independently accepted by ChatGPT on 2026-12-09. Joined `main` at `15376e99b370c156cfd38e6fd20d52d253697f9b`. Base `main` after DEV-07C-3 join (`c4050851c`).

## Outcome

Mechanically apply native ESLint `curly: ['error', 'all']` fixes for scoped TypeScript sources, using a temporary rule-only config outside the tracked repository (parser-only `typescript-eslint` setup, `reportUnusedDisableDirectives: false`). No other lint rule fixes, suppression edits, config or dependency changes.

## Scope

Batch **1** only (≤100 files): `apps/`, `packages/foundation/`, `packages/web/`.

| Inventory (`eslint.quality.config.mjs`) |   Count |
| --------------------------------------- | ------: |
| `curly` violations                      | **235** |
| Files with `curly`                      |  **84** |
| Fatal parse errors                      |   **0** |

Remaining scoped `curly` outside this batch deferred to batch 2.

## Lint delta (scoped JSON)

| Config                       | Metric                                     |                 Before |                  After |
| ---------------------------- | ------------------------------------------ | ---------------------: | ---------------------: |
| `eslint.quality.config.mjs`  | Errors                                     |                **351** |                **116** |
| `eslint.quality.config.mjs`  | `curly`                                    |                **235** |                  **0** |
| `eslint.quality.config.mjs`  | `no-nested-ternary`                        |                 **19** |                 **19** |
| `eslint.quality.config.mjs`  | `@typescript-eslint/no-non-null-assertion` |                 **85** |                 **85** |
| Standard `eslint.config.mjs` | Errors / warnings / fatals                 | **84** / **5** / **0** | **84** / **5** / **0** |

No new standard-rule error counts (per `ruleId`); fatals remain **0** before and after.

## Proof

| Check                                                                   | Result                             |
| ----------------------------------------------------------------------- | ---------------------------------- |
| Changed files                                                           | **84**                             |
| Line delta (git)                                                        | **+639** / **−234** (net **+405**) |
| `curly` eliminated                                                      | **235**                            |
| Prettier `3.9.7` on every changed file                                  | PASS                               |
| Scoped `eslint.quality.config.mjs` `curly`                              | **0**                              |
| Standard + quality JSON (scoped); zero fatals; no new rule error counts | PASS                               |
| `pnpm lint:web`                                                         | PASS                               |
| `turbo typecheck` affected packages (15 workspaces, 34 tasks)           | PASS                               |
| `node --check` on changed `.mjs`/`.js`                                  | N/A (none changed)                 |

NOT RUN: full root `pnpm lint` clean baseline; batch 2+.

**Joined-tree proof (main at `15376e99b`):** root `eslint . -f json` **84** errors, **5** warnings, **0** fatal; `pnpm lint:web` PASS.
