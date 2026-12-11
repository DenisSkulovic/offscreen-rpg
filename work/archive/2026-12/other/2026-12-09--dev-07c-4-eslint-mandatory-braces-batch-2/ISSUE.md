# DEV-07C-4 batch 2 | ESLint mandatory braces (models and agents)

Compact direct Change on `change/DEV-07C-4-eslint-mandatory-braces`. **Done at source scope.** Candidate `48ff4a2b8829be44946be0ccfcd8a9edd3e73073` independently accepted by ChatGPT on 2026-12-09. Joined `main` at `f13bcb9f21dc88ea00b0b52ab10b8dc4ae75a667`. Base `main` after batch 1 join (`3a097684e`).

## Outcome

Mechanically apply native ESLint `curly: ['error', 'all']` fixes for scoped TypeScript sources, using a temporary rule-only config outside the tracked repository (parser-only `typescript-eslint` setup, `reportUnusedDisableDirectives: false`). No other lint rule fixes, suppression edits, config or dependency changes.

## Scope

Batch **2** (≤100 files): `packages/ai/models/`, `packages/ai/agents/`.

| Inventory (`eslint.quality.config.mjs`) |   Count |
| --------------------------------------- | ------: |
| `curly` violations                      | **578** |
| Files with `curly`                      |  **34** |
| Fatal parse errors                      |   **0** |

## Lint delta (scoped JSON)

Command scope: `packages/ai/models packages/ai/agents`.

| Config                       | Metric                                     |                 Before |                  After |
| ---------------------------- | ------------------------------------------ | ---------------------: | ---------------------: |
| `eslint.quality.config.mjs`  | Errors                                     |                **636** |                 **58** |
| `eslint.quality.config.mjs`  | `curly`                                    |                **578** |                  **0** |
| `eslint.quality.config.mjs`  | `no-nested-ternary`                        |                 **43** |                 **43** |
| `eslint.quality.config.mjs`  | `@typescript-eslint/no-non-null-assertion` |                 **15** |                 **15** |
| Standard `eslint.config.mjs` | Errors / warnings / fatals                 | **84** / **5** / **0** | **84** / **5** / **0** |

No new standard-rule error counts (per `ruleId`); fatals remain **0** before and after.

**Root standard ESLint** (`pnpm exec eslint . -f json`, repository root): **84** errors, **5** warnings, **0** fatal before and after this batch (unchanged).

## Proof

| Check                                                                   | Result                                                    |
| ----------------------------------------------------------------------- | --------------------------------------------------------- |
| Changed files                                                           | **34**                                                    |
| Line delta (git)                                                        | **+1485** / **−583** (net **+902**)                       |
| `curly` eliminated                                                      | **578**                                                   |
| Prettier `3.9.7` on every changed file                                  | PASS                                                      |
| Scoped `eslint.quality.config.mjs` `curly`                              | **0**                                                     |
| Standard + quality JSON (scoped); zero fatals; no new rule error counts | PASS                                                      |
| Existing `eslint-disable` comments preserved                            | PASS (7 directives unchanged in models integration tests) |
| `pnpm --filter @offscreen/models typecheck`                             | PASS                                                      |
| `pnpm --filter @offscreen/agents typecheck`                             | PASS                                                      |
| `@offscreen/models` unit tests                                          | **135/135** PASS                                          |
| `@offscreen/agents` unit tests                                          | **135/135** PASS                                          |
| `pnpm lint:web`                                                         | PASS                                                      |

NOT RUN: full root `pnpm lint` clean baseline; batch 3 joined separately; batch 4+.

**Joined-tree proof (main at `f13bcb9f2`):** root `eslint . -f json` **84** errors, **5** warnings, **0** fatal; `pnpm lint:web` PASS.
