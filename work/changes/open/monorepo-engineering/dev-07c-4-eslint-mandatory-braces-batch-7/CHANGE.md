# DEV-07C-4 batch 7 | ESLint mandatory braces (tools + enforcement)

**State: candidate ready for ChatGPT review.** Compact direct Change on `change/DEV-07C-4-eslint-mandatory-braces-batch-7`. Candidate `dd0c1f023650d9a7bd310c0dfd7fad70769a1e2b`. Worktree `/home/dskul/projects/offscreen-rpg-dev-07c-4-batch-7`. Base `main` after batch 6 join (`5f5b90a11`).

## Outcome

Part **A:** mechanically apply native ESLint `curly: ['error', 'all']` fixes for the remaining scoped **tools** debt using the temporary rule-only config at `/home/dskul/projects/offscreen-dev-07c-4-curly-only-eslint.config.mjs` (`reportUnusedDisableDirectives: false`).

Part **B:** enable the same `curly: ['error', 'all']` rule in standard `eslint.config.mjs` for maintained TypeScript/TSX via a dedicated flat-config block with `ignores: ['work/designs/**']` so historical design specimens stay byte-identical and keep their other lint checks; remove the redundant `curly` entry from `eslint.quality.config.mjs` while leaving `no-nested-ternary` and `@typescript-eslint/no-non-null-assertion` unchanged.

One additional maintained file outside the Part A inventory (`packages/ai/models/test/integration/step-invoker-tracing.test.ts`, **3** `curly` from concurrent `main` work) was fixed with the same rule-only fixer so enforced maintained code reports **0** `curly` under standard ESLint.

## Scope (Part A inventory)

| File | `curly` (before) |
| --- | ---: |
| `tools/db-migrations/test/schema-registry-identity.test.ts` | **1** |
| `tools/storyteller-publish/src/read-bounded.ts` | **11** |
| `tools/storyteller-publish/test/publish.test.ts` | **3** |
| **Total (Part A)** | **15** |

Design specimens intentionally untouched (byte-identical): `work/designs/open/agent-delegation/specimens/native-nested/flow.ts`, `work/designs/open/foundation-integration/specimens/native-private-payloads/flow.ts`.

## Rule scope (Part B)

| Config | `curly` enforcement |
| --- | --- |
| `eslint.config.mjs` | `files: ['**/*.ts', '**/*.tsx']`, `ignores: ['work/designs/**']`, `curly: ['error', 'all']` in a block adjacent to the standard TypeScript rules block |
| `eslint.quality.config.mjs` | **removed** (`no-nested-ternary` and `@typescript-eslint/no-non-null-assertion` unchanged) |

Under standard ESLint, maintained TypeScript/TSX is subject to `curly`; paths under `work/designs/**` are not (specimens preserve historical unbraced shapes). All other standard rules still apply to specimens.

## Lint delta (repository root JSON)

| Config | Metric | Before (`main` `5f5b90a11`) | After (candidate) |
| --- | --- | ---: | ---: |
| Standard `eslint.config.mjs` | Errors / warnings / fatals | **84** / **5** / **0** | **84** / **5** / **0** |
| Standard `eslint.config.mjs` | Per-rule error count deltas | — | **none** (including `curly` **0** maintained) |
| `eslint.quality.config.mjs` | Errors / `curly` / fatals | **996** / **23** / **0** | **973** / **0** / **0** |
| `eslint.quality.config.mjs` | `no-nested-ternary` | **65** | **65** |
| `eslint.quality.config.mjs` | `@typescript-eslint/no-non-null-assertion` | **824** | **824** |

## Proof

| Check | Result |
| --- | --- |
| Part A `curly` eliminated (3 tool files) | **15** |
| Maintained standard `curly` (full repo, excluding `work/designs/**` scope) | **0** |
| Disposable fixture (unbraced `if`) | standard ESLint reports `curly` |
| Disposable fixture (braced `if`) | passes `curly` (other baseline rules may still report) |
| Design specimen SHA-256 | unchanged vs pre-change |
| Existing suppression comments | preserved |
| Prettier `3.9.7` on every changed file | PASS |
| `@offscreen/db-migrations` typecheck + tests | PASS (**11/11**) |
| `@offscreen/storyteller-publish` typecheck + tests | PASS (**17/17**) |
| `pnpm lint:web` | PASS |

NOT RUN: join to `main`; full root `pnpm lint` clean baseline.