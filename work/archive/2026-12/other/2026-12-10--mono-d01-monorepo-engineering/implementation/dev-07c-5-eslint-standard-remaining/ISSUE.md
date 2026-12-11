# DEV-07C-5 | ESLint standard remaining (read-only inventory)

**State: read-only inventory on `main`.** No commission, no source edits, no ESLint config changes. Baseline `main` after [DEV-07C-4 batch 7](../../../2026-12-09--dev-07c-4-eslint-mandatory-braces-batch-7/ISSUE.md) build join (`73457cbe2`).

## Purpose

ChatGPT selects the next targeted standard-ESLint corrections from a complete joined-tree inventory. This packet records counts and every remaining error and warning from root standard ESLint JSON only.

## Measurement

| Item               | Value                                                                                |
| ------------------ | ------------------------------------------------------------------------------------ |
| Command            | `pnpm exec eslint . -f json` (repository root, `eslint.config.mjs`)                  |
| Errors             | **84**                                                                               |
| Warnings           | **5**                                                                                |
| Fatals             | **0**                                                                                |
| Maintained `curly` | **0** (after batch 7 enforcement; `work/designs/**` excluded from the `curly` block) |

### Summary by rule

| Rule                                         | Errors | Warnings |
| -------------------------------------------- | -----: | -------: |
| `@typescript-eslint/no-unused-vars`          | **51** |    **0** |
| `@typescript-eslint/no-require-imports`      |  **6** |    **0** |
| `no-useless-assignment`                      |  **7** |    **0** |
| `@typescript-eslint/consistent-type-imports` |  **5** |    **0** |
| `preserve-caught-error`                      |  **5** |    **0** |
| `no-control-regex`                           |  **5** |    **0** |
| `(unused-eslint-disable)`                    |  **0** |    **5** |
| `no-redeclare`                               |  **3** |    **0** |
| `no-empty`                                   |  **2** |    **0** |

`(unused-eslint-disable)` denotes ESLint `reportUnusedDisableDirectives` messages with `ruleId` null.

### Summary by rule and workspace

| Rule                                         | Workspace                    |      Count |
| -------------------------------------------- | ---------------------------- | ---------: |
| `@typescript-eslint/no-unused-vars`          | `infra/platform`             |     **21** |
| `@typescript-eslint/no-unused-vars`          | `packages/domain/story-play` |      **7** |
| `@typescript-eslint/no-unused-vars`          | `packages/ai/models`         |      **5** |
| `@typescript-eslint/consistent-type-imports` | `apps/api`                   |      **5** |
| `@typescript-eslint/no-require-imports`      | `(repository root)`          |      **3** |
| `@typescript-eslint/no-require-imports`      | `work/designs/open`          |      **3** |
| `@typescript-eslint/no-unused-vars`          | `apps/worker`                |      **3** |
| `@typescript-eslint/no-unused-vars`          | `infra/verification`         |      **3** |
| `no-control-regex`                           | `infra/verification`         |      **3** |
| `preserve-caught-error`                      | `infra/development`          |      **3** |
| `no-redeclare`                               | `apps/api`                   |      **3** |
| `@typescript-eslint/no-unused-vars`          | `infra/environments`         |      **2** |
| `@typescript-eslint/no-unused-vars`          | `work/designs/open`          |      **2** |
| `@typescript-eslint/no-unused-vars`          | `work/designs/committee`     |      **2** |
| `no-empty`                                   | `infra/verification`         |      **2** |
| `(unused-eslint-disable)`                    | `apps/api`                   |      **3** |
| `(unused-eslint-disable)`                    | `infra/verification`         |      **2** |
| `no-useless-assignment`                      | `infra/platform`             |      **3** |
| All other rule × workspace cells             |                              | **1** each |

## Full inventory

Every finding with path, line, severity and source excerpt, grouped by rule then workspace: [INVENTORY.md](INVENTORY.md).

## ESLint capability inventory (read-only)

Installed-toolchain and `--print-config` effective rules for eight representative paths, plus preset deltas from installed `typescript-eslint` and `eslint-plugin-react-hooks` flat exports (no config or dependency changes):

| Artifact                                                               | Purpose                                                                                       |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| [ESLINT-CAPABILITY-INVENTORY.md](ESLINT-CAPABILITY-INVENTORY.md)       | Compact human scan: versions, per-file enabled rule counts and names, preset delta highlights |
| [ESLINT-CAPABILITY-COMPARISON.json](ESLINT-CAPABILITY-COMPARISON.json) | Full machine-generated comparison for ChatGPT inspection                                      |

## Out of scope (this packet)

- `eslint.quality.config.mjs` findings (`no-nested-ternary`, `@typescript-eslint/no-non-null-assertion`, and the rest).
- Mechanical fixes, rule changes, suppressions, or CI gate edits.
- `pnpm lint:web` (already **PASS** on the joined tree; web production paths are not the driver for this inventory).

## Next step (owner / ChatGPT)

Select one or more rule or workspace slices from the inventory for a follow-on compact DEV-07C correction Change. No implementation here.
