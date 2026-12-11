# DEV-07C-4 batch 3 | ESLint mandatory braces (commerce and platform)

Compact direct Change on `change/DEV-07C-4-eslint-mandatory-braces`. **Done at source scope.** Candidate `b7117fdebca70b021016f10441912ba6b79f18ea` independently accepted by ChatGPT on 2026-12-09. Joined `main` at `9294fc083a83b207fc18cc9df99807a6e9ce0260`. Base `main` after batch 2 join (`ad416c047`).

## Outcome

Mechanically apply native ESLint `curly: ['error', 'all']` fixes for scoped TypeScript sources, using a temporary rule-only config outside the tracked repository (parser-only `typescript-eslint` setup, `reportUnusedDisableDirectives: false`). No other lint rule fixes, suppression edits, config or dependency changes.

## Scope

Batch **3** (≤100 files): `packages/commerce/`, `packages/platform/`.

| Inventory (`eslint.quality.config.mjs`) |   Count |
| --------------------------------------- | ------: |
| `curly` violations                      | **681** |
| Files with `curly`                      |  **78** |
| Fatal parse errors                      |   **0** |

## Lint delta (scoped JSON)

Command scope: `packages/commerce packages/platform`.

| Config                                      | Metric                                     |                 Before |                  After |
| ------------------------------------------- | ------------------------------------------ | ---------------------: | ---------------------: |
| `eslint.quality.config.mjs`                 | Errors                                     |                **912** |                **231** |
| `eslint.quality.config.mjs`                 | `curly`                                    |                **681** |                  **0** |
| `eslint.quality.config.mjs`                 | `no-nested-ternary`                        |                 **11** |                 **11** |
| `eslint.quality.config.mjs`                 | `@typescript-eslint/no-non-null-assertion` |                **219** |                **219** |
| Standard `eslint.config.mjs` (scoped paths) | Errors / warnings / fatals                 | **84** / **5** / **0** | **84** / **5** / **0** |

No new standard-rule error counts (per `ruleId`); fatals remain **0** before and after.

**Root standard ESLint** (`pnpm exec eslint . -f json`, repository root): **84** errors, **5** warnings, **0** fatal before and after this batch (unchanged).

## Proof

| Check                                                                   | Result                               |
| ----------------------------------------------------------------------- | ------------------------------------ |
| Changed files                                                           | **78**                               |
| Line delta (git)                                                        | **+1877** / **−679** (net **+1198**) |
| `curly` eliminated                                                      | **681**                              |
| Prettier `3.9.7` on every changed file                                  | PASS                                 |
| Scoped `eslint.quality.config.mjs` `curly`                              | **0**                                |
| Standard + quality JSON (scoped); zero fatals; no new rule error counts | PASS                                 |
| Existing `eslint-disable` comments preserved                            | PASS                                 |
| `pnpm --filter @offscreen/usage typecheck`                              | PASS                                 |
| `pnpm --filter @offscreen/entitlements typecheck`                       | PASS                                 |
| `pnpm --filter @offscreen/authn typecheck`                              | PASS                                 |
| `pnpm --filter @offscreen/document-collections typecheck`               | PASS                                 |
| `@offscreen/usage` unit tests                                           | **97/97** PASS                       |
| `@offscreen/entitlements` unit tests                                    | **102/102** PASS                     |
| `@offscreen/authn` unit tests                                           | **12/12** PASS                       |
| `@offscreen/document-collections` unit tests                            | **186/186** PASS                     |
| `pnpm lint:web`                                                         | PASS                                 |

NOT RUN: full root `pnpm lint` clean baseline; batch 4+.

**Joined-tree proof (main at `9294fc083`):** root `eslint . -f json` **84** errors, **5** warnings, **0** fatal; `pnpm lint:web` PASS.
