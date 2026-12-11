# DEV-07C-4 batch 6 | ESLint mandatory braces (Story Play test)

Compact direct Change on `change/DEV-07C-4-eslint-mandatory-braces`. **Done at source scope.** Candidate `b740b282e84567526b8f1f1e9485b899db397776` independently accepted by ChatGPT on 2026-12-09. Change-branch receipt `9f64d9e70538e94eaddb6c5e354b29755cc1128b`. Joined `main` at `2c651c1f66647386f82355c507ec051d2505e200`. Base `main` after batch 5 join (`6c4c2b3d9`). Build joined at `b1b13240ffcfc06e41f52093861c192a309ebf4e`. Cherry-pick join onto current `main` (preserved concurrent source such as agent-observability); scoped `story-play/test` tree matches candidate.

## Outcome

Mechanically apply native ESLint `curly: ['error', 'all']` fixes for scoped TypeScript sources, using a temporary rule-only config outside the tracked repository (parser-only `typescript-eslint` setup, `reportUnusedDisableDirectives: false`). No other lint rule fixes, suppression edits, config or dependency changes.

## Scope

Batch **6** (≤100 files): `packages/domain/story-play/test/` only.

| Inventory (`eslint.quality.config.mjs`, `test/` only) |   Count |
| ----------------------------------------------------- | ------: |
| `curly` violations                                    | **327** |
| Files with `curly`                                    |  **62** |
| Fatal parse errors                                    |   **0** |

## Lint delta (scoped JSON)

Command scope: `packages/domain/story-play/test`.

| Config                                      | Metric                                     |                Before |                 After |
| ------------------------------------------- | ------------------------------------------ | --------------------: | --------------------: |
| `eslint.quality.config.mjs`                 | Errors                                     |               **736** |               **409** |
| `eslint.quality.config.mjs`                 | `curly`                                    |               **327** |                 **0** |
| `eslint.quality.config.mjs`                 | `no-nested-ternary`                        |                 **6** |                 **6** |
| `eslint.quality.config.mjs`                 | `@typescript-eslint/no-non-null-assertion` |               **401** |               **401** |
| `eslint.quality.config.mjs`                 | `@typescript-eslint/no-unused-vars`        |                 **2** |                 **2** |
| Standard `eslint.config.mjs` (scoped paths) | Errors / warnings / fatals                 | **2** / **0** / **0** | **2** / **0** / **0** |

No new standard-rule error counts (per `ruleId`) within the scoped paths or at repository root; fatals remain **0** before and after.

**Root standard ESLint** (`pnpm exec eslint . -f json`, repository root): **84** errors, **5** warnings, **0** fatal before and after this batch (unchanged).

**Story Play workspace** (`eslint.quality.config.mjs`, `packages/domain/story-play`): `curly` **0** after batch (src and test).

## Remaining repository `curly` (quality config, joined-tree on main after batch 6)

**23** findings total (post-join recount; **3** additional in `packages/ai/models/test/` from concurrent `main` work outside batch 6 scope):

| Workspace                 |                                                                                                                                                                              Files (count) |
| ------------------------- | -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: |
| `tools`                   | **15** (`tools/db-migrations/test/schema-registry-identity.test.ts` **1**; `tools/storyteller-publish/src/read-bounded.ts` **11**; `tools/storyteller-publish/test/publish.test.ts` **3**) |
| `packages/ai/models`      |                                                                                                                 **3** (`packages/ai/models/test/integration/step-invoker-tracing.test.ts`) |
| `work` (design specimens) |             **5** (`work/designs/open/agent-delegation/specimens/native-nested/flow.ts` **3**; `work/designs/open/foundation-integration/specimens/native-private-payloads/flow.ts` **2**) |

## Proof

| Check                                                                   | Result                             |
| ----------------------------------------------------------------------- | ---------------------------------- |
| Changed files (`test/` mechanical)                                      | **62**                             |
| Line delta (`test/` git)                                                | **+805** / **−332** (net **+473**) |
| `curly` eliminated (`test/`)                                            | **327**                            |
| Prettier `3.9.7` on every changed `test/` file                          | PASS                               |
| Scoped `eslint.quality.config.mjs` `curly` (`test/`)                    | **0**                              |
| Story Play workspace `curly` (`src/` + `test/`)                         | **0**                              |
| Standard + quality JSON (scoped); zero fatals; no new rule error counts | PASS                               |
| Existing `eslint-disable` comments preserved                            | PASS                               |
| `pnpm --filter @offscreen/story-play typecheck`                         | PASS                               |
| `@offscreen/story-play` unit tests                                      | **362/362** PASS                   |
| `pnpm lint:web`                                                         | PASS                               |

**Joined-tree proof (main after batch 6 build join):** root `eslint . -f json` **84** errors, **5** warnings, **0** fatal; `pnpm lint:web` PASS.

NOT RUN: full root `pnpm lint` clean baseline; batch 7 enforcement.
