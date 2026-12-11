# DEV-07C-4 batch 7 | ESLint mandatory braces (tools + enforcement)

Compact direct Change on `change/DEV-07C-4-eslint-mandatory-braces-batch-7`. **Done at source scope.** Candidate `dd0c1f023650d9a7bd310c0dfd7fad70769a1e2b` independently accepted by ChatGPT on 2026-12-09. Change-branch receipt `14dac208b4d100fa79c3fa5991b347b465a8ee89`. Joined `main` at `966f4d04532c502d642016ae8f6dc8a8fd3780ab`. Base `main` after batch 6 index reconcile (`5f5b90a11`). Build joined at `73457cbe2` (cherry-pick of `dd0c1f023`; preserved concurrent `main` source).

## Outcome

Part **A:** mechanically apply native ESLint `curly: ['error', 'all']` fixes for the remaining scoped **tools** debt using the temporary rule-only config at `/home/dskul/projects/offscreen-dev-07c-4-curly-only-eslint.config.mjs` (`reportUnusedDisableDirectives: false`).

Part **B:** enable the same `curly: ['error', 'all']` rule in standard `eslint.config.mjs` for maintained TypeScript/TSX via a dedicated flat-config block with `ignores: ['work/designs/**']` so historical design specimens stay byte-identical and keep their other lint checks; remove the redundant `curly` entry from `eslint.quality.config.mjs` while leaving `no-nested-ternary` and `@typescript-eslint/no-non-null-assertion` unchanged.

One additional maintained file outside the Part A inventory (`packages/ai/models/test/integration/step-invoker-tracing.test.ts`, **3** `curly` from concurrent `main` work) was fixed with the same rule-only fixer so enforced maintained code reports **0** `curly` under standard ESLint.

## Scope (Part A inventory)

| File                                                        | `curly` (before) |
| ----------------------------------------------------------- | ---------------: |
| `tools/db-migrations/test/schema-registry-identity.test.ts` |            **1** |
| `tools/storyteller-publish/src/read-bounded.ts`             |           **11** |
| `tools/storyteller-publish/test/publish.test.ts`            |            **3** |
| **Total (Part A)**                                          |           **15** |

Design specimens intentionally untouched (byte-identical): `work/designs/open/agent-delegation/specimens/native-nested/flow.ts`, `work/designs/open/foundation-integration/specimens/native-private-payloads/flow.ts`.

## Rule scope (Part B)

| Config                      | `curly` enforcement                                                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `eslint.config.mjs`         | `files: ['**/*.ts', '**/*.tsx']`, `ignores: ['work/designs/**']`, `curly: ['error', 'all']` in a block adjacent to the standard TypeScript rules block |
| `eslint.quality.config.mjs` | **removed** (`no-nested-ternary` and `@typescript-eslint/no-non-null-assertion` unchanged)                                                             |

Under standard ESLint, maintained TypeScript/TSX is subject to `curly`; paths under `work/designs/**` are not (specimens preserve historical unbraced shapes). All other standard rules still apply to specimens.

## Lint delta (repository root JSON)

| Config                       | Metric                                     | Before (`main` `5f5b90a11`) |                           After (joined tree) |
| ---------------------------- | ------------------------------------------ | --------------------------: | --------------------------------------------: |
| Standard `eslint.config.mjs` | Errors / warnings / fatals                 |      **84** / **5** / **0** |                        **84** / **5** / **0** |
| Standard `eslint.config.mjs` | Per-rule error count deltas                |                           — | **none** (including maintained `curly` **0**) |
| `eslint.quality.config.mjs`  | Errors / `curly` / fatals                  |    **996** / **23** / **0** |                       **973** / **0** / **0** |
| `eslint.quality.config.mjs`  | `no-nested-ternary`                        |                      **65** |                                        **65** |
| `eslint.quality.config.mjs`  | `@typescript-eslint/no-non-null-assertion` |                     **824** |                                       **824** |

## Proof

| Check                                                                             | Result                          |
| --------------------------------------------------------------------------------- | ------------------------------- |
| Part A `curly` eliminated (3 tool files)                                          | **15**                          |
| Concurrent fix `packages/ai/models/test/integration/step-invoker-tracing.test.ts` | **3**                           |
| Maintained standard `curly` (full repo, excluding `work/designs/**` scope)        | **0**                           |
| Disposable fixture (unbraced `if` at repo root)                                   | standard ESLint reports `curly` |
| Design specimen SHA-256                                                           | unchanged vs pre-change         |
| Existing suppression comments                                                     | preserved                       |
| Prettier `3.9.7` on every changed file                                            | PASS (candidate)                |
| `@offscreen/db-migrations` typecheck + tests                                      | PASS (**11/11**) (candidate)    |
| `@offscreen/storyteller-publish` typecheck + tests                                | PASS (**17/17**) (candidate)    |
| `pnpm lint:web`                                                                   | PASS (joined tree)              |

NOT RUN: full root `pnpm lint` clean baseline.

**Joined-tree proof (main after batch 7 build join `73457cbe2`):** root `pnpm exec eslint . -f json` **84** errors, **5** warnings, **0** fatal; maintained `curly` **0**; `pnpm lint:web` PASS. Targeted standard-rule inventory prepared as [DEV-07C-5](../../../open/monorepo-engineering/dev-07c-5-eslint-standard-remaining/ISSUE.md).
