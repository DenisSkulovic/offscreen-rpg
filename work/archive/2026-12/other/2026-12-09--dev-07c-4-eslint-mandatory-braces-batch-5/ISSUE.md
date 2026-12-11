# DEV-07C-4 batch 5 | ESLint mandatory braces (Story Play src)

Compact direct Change on `change/DEV-07C-4-eslint-mandatory-braces`. **Done at source scope.** Candidate `f5c4aea19ee88048246c5b0b74c87bf1c51ae0db` independently accepted by ChatGPT on 2026-12-09. Joined `main` at `b95d263055ef1874d59158c3d801c3700e0dc3a2`. Base `main` after batch 4 join (`b05cec7c7`). Build joined at `854279aad460b81ef99711595e0715efd56d08a5`. `packages/domain/story-play/test/` intentionally untouched.

## Outcome

Mechanically apply native ESLint `curly: ['error', 'all']` fixes for scoped TypeScript sources, using a temporary rule-only config outside the tracked repository (parser-only `typescript-eslint` setup, `reportUnusedDisableDirectives: false`). No other lint rule fixes, suppression edits, config or dependency changes.

## Scope

Batch **5** (≤100 files): `packages/domain/story-play/src/` only. Full package inventory (**1040** `curly` in **159** files across `src/` and `test/`) exceeds the batch cap; `test/` (**327** `curly` in **62** files) deferred.

| Inventory (`eslint.quality.config.mjs`, `src/` only) |   Count |
| ---------------------------------------------------- | ------: |
| `curly` violations                                   | **713** |
| Files with `curly`                                   |  **97** |
| Fatal parse errors                                   |   **0** |

| Remaining (`test/` only, not in batch) |   Count |
| -------------------------------------- | ------: |
| `curly` violations                     | **327** |
| Files with `curly`                     |  **62** |

## Lint delta (scoped JSON)

Command scope: `packages/domain/story-play/src`.

| Config                                      | Metric                                     |                Before |                 After |
| ------------------------------------------- | ------------------------------------------ | --------------------: | --------------------: |
| `eslint.quality.config.mjs`                 | Errors                                     |               **771** |                **58** |
| `eslint.quality.config.mjs`                 | `curly`                                    |               **713** |                 **0** |
| `eslint.quality.config.mjs`                 | `no-nested-ternary`                        |                **14** |                **14** |
| `eslint.quality.config.mjs`                 | `@typescript-eslint/no-non-null-assertion` |                **39** |                **39** |
| `eslint.quality.config.mjs`                 | `@typescript-eslint/no-unused-vars`        |                 **5** |                 **5** |
| Standard `eslint.config.mjs` (scoped paths) | Errors / warnings / fatals                 | **5** / **0** / **0** | **5** / **0** / **0** |

No new standard-rule error counts (per `ruleId`) within the scoped paths or at repository root; fatals remain **0** before and after.

**Root standard ESLint** (`pnpm exec eslint . -f json`, repository root): **84** errors, **5** warnings, **0** fatal before and after this batch (unchanged).

## Proof

| Check                                                                   | Result                               |
| ----------------------------------------------------------------------- | ------------------------------------ |
| Changed files (`src/` mechanical)                                       | **97**                               |
| Line delta (`src/` git)                                                 | **+1856** / **−715** (net **+1141**) |
| `curly` eliminated (`src/`)                                             | **713**                              |
| Remaining `curly` (`test/`, out of batch)                               | **327** in **62** files              |
| Prettier `3.9.7` on every changed `src/` file                           | PASS                                 |
| Scoped `eslint.quality.config.mjs` `curly` (`src/`)                     | **0**                                |
| Standard + quality JSON (scoped); zero fatals; no new rule error counts | PASS                                 |
| Existing `eslint-disable` comments preserved                            | PASS                                 |
| `pnpm --filter @offscreen/story-play typecheck`                         | PASS                                 |
| `@offscreen/story-play` unit tests                                      | **362/362** PASS                     |
| `pnpm lint:web`                                                         | PASS                                 |

NOT RUN: full root `pnpm lint` clean baseline; Story Play `test/` curly batch.

**Joined-tree proof (main at `b95d26305`):** root `eslint . -f json` **84** errors, **5** warnings, **0** fatal; `pnpm lint:web` PASS.
