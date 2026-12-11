# DEV-07C-4 batch 4 | ESLint mandatory braces (domain except Story Play)

Compact direct Change on `change/DEV-07C-4-eslint-mandatory-braces`. **Done at source scope.** Candidate `47e6f66153060b663ff73dd6432850b3df809f82` independently accepted by ChatGPT on 2026-12-09. Joined `main` at `62764a46eea0d44a20018df5add4ad77911b5314`. Base `main` after batch 3 join (`6272ba925`). Build joined at `1db712a785bffd2edfe51065b2a9da37aa2d3943`. `packages/domain/story-play/` intentionally untouched.

## Outcome

Mechanically apply native ESLint `curly: ['error', 'all']` fixes for scoped TypeScript sources, using a temporary rule-only config outside the tracked repository (parser-only `typescript-eslint` setup, `reportUnusedDisableDirectives: false`). No other lint rule fixes, suppression edits, config or dependency changes.

## Scope

Batch **4** (≤100 files): `packages/domain/admin/`, `packages/domain/content-packages/`, `packages/domain/stories/`, `packages/domain/storyteller/` — **excluding** `packages/domain/story-play/`.

| Inventory (`eslint.quality.config.mjs`) |   Count |
| --------------------------------------- | ------: |
| `curly` violations                      | **233** |
| Files with `curly`                      |  **53** |
| Fatal parse errors                      |   **0** |

## Lint delta (scoped JSON)

Command scope: `packages/domain/admin packages/domain/content-packages packages/domain/stories packages/domain/storyteller`.

| Config                                      | Metric                                     |                Before |                 After |
| ------------------------------------------- | ------------------------------------------ | --------------------: | --------------------: |
| `eslint.quality.config.mjs`                 | Errors                                     |               **271** |                **38** |
| `eslint.quality.config.mjs`                 | `curly`                                    |               **233** |                 **0** |
| `eslint.quality.config.mjs`                 | `no-nested-ternary`                        |                 **4** |                 **4** |
| `eslint.quality.config.mjs`                 | `@typescript-eslint/no-non-null-assertion` |                **33** |                **33** |
| Standard `eslint.config.mjs` (scoped paths) | Errors / warnings / fatals                 | **1** / **0** / **0** | **1** / **0** / **0** |

No new standard-rule error counts (per `ruleId`) within the scoped paths; fatals remain **0** before and after.

**Root standard ESLint** (`pnpm exec eslint . -f json`, repository root): **84** errors, **5** warnings, **0** fatal before and after this batch (unchanged).

## Proof

| Check                                                                   | Result                                          |
| ----------------------------------------------------------------------- | ----------------------------------------------- |
| Changed files                                                           | **53**                                          |
| Line delta (git)                                                        | **+634** / **−233** (net **+401**)              |
| `curly` eliminated                                                      | **233**                                         |
| Prettier `3.9.7` on every changed file                                  | PASS                                            |
| Scoped `eslint.quality.config.mjs` `curly`                              | **0**                                           |
| Standard + quality JSON (scoped); zero fatals; no new rule error counts | PASS                                            |
| Existing `eslint-disable` comments preserved                            | PASS (none in scope; Story Play left untouched) |
| `pnpm --filter @offscreen/admin typecheck`                              | PASS                                            |
| `pnpm --filter @offscreen/content-packages typecheck`                   | PASS                                            |
| `pnpm --filter @offscreen/stories typecheck`                            | PASS                                            |
| `pnpm --filter @offscreen/storyteller typecheck`                        | PASS                                            |
| `@offscreen/admin` unit tests                                           | **31/31** PASS                                  |
| `@offscreen/content-packages` unit tests                                | **23/23** PASS                                  |
| `@offscreen/stories` unit tests                                         | **41/41** PASS                                  |
| `@offscreen/storyteller` unit tests                                     | **33/33** PASS                                  |
| `pnpm lint:web`                                                         | PASS                                            |

NOT RUN: full root `pnpm lint` clean baseline; Story Play `test/` batch.

**Joined-tree proof (main at `62764a46e`):** root `eslint . -f json` **84** errors, **5** warnings, **0** fatal; `pnpm lint:web` PASS.
