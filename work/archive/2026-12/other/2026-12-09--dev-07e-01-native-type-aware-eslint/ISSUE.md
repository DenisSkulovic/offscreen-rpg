# DEV-07E-01 | Native type-aware ESLint qualification

**Done at source scope.** Candidate `b497c4eda51d6889b2e0dd9a2b2778702d599b18` independently accepted 2026-12-09. Read-only measurement; no maintained `eslint.config.mjs`, source, dependency, or CI edits. Baseline `origin/main` at `e7eeb3662713411f58df59ca27ba9621e43f2ea1`.

## Purpose

Prove native `typescript-eslint` 8.70.0 + ESLint 10.10.0 type-aware linting with `projectService` and `tsconfigRootDir` at the repository root; measure debt for five candidate rules on bounded backend production `src/` scopes; audit installed `strictTypeChecked` and `stylisticTypeChecked` presets on the same scopes for ChatGPT enforcement selection.

## Disposable qualification configs

| File                                                                     | Role                                                                                                                              |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| [eslint.qualify-selected.config.mjs](eslint.qualify-selected.config.mjs) | Extends maintained [eslint.config.mjs](../../../../../eslint.config.mjs); `projectService: true`; five candidate rules at `error` |
| [eslint.qualify-presets.config.mjs](eslint.qualify-presets.config.mjs)   | Same `projectService`; adds `ts.configs.strictTypeChecked` and `ts.configs.stylisticTypeChecked`                                  |

Build before typed runs: `pnpm turbo run build --filter=@offscreen/api... --filter=@offscreen/worker... --filter=@offscreen/models... --filter=@offscreen/usage... --filter=@offscreen/story-play...` (PASS, cached).

### Production scopes

- `packages/ai/models/src/**/*.ts`
- `packages/commerce/usage/src/**/*.ts`
- `packages/domain/story-play/src/**/*.ts`
- `apps/api/src/**/*.ts`
- `apps/worker/src/**/*.ts`

## Part 1 | Native mechanism proof

Disposable fixtures were linted under [eslint.qualify-selected.config.mjs](eslint.qualify-selected.config.mjs) inside an included tsconfig, then removed. **PASS** — see [MECHANISM-PROOF.json](MECHANISM-PROOF.json).

| Case                                              | Expected | Rule                                             |
| ------------------------------------------------- | -------- | ------------------------------------------------ |
| Ignored async rejection                           | Fail     | `@typescript-eslint/no-floating-promises`        |
| `void` on unhandled Promise (`ignoreVoid: false`) | Fail     | `@typescript-eslint/no-floating-promises`        |
| `await` on handled Promise                        | Pass     | —                                                |
| `async` callback in void-parameter slot           | Fail     | `@typescript-eslint/no-misused-promises`         |
| `await` on non-thenable                           | Fail     | `@typescript-eslint/await-thenable`              |
| Non-exhaustive discriminated switch               | Fail     | `@typescript-eslint/switch-exhaustiveness-check` |
| `throw` string                                    | Fail     | `@typescript-eslint/only-throw-error`            |
| `throw new Error(...)`                            | Pass     | —                                                |

Wall **2.8 s**; peak RSS **365 MiB**.

## Part 2 | Scoped production debt (five rules)

| Mode           | Config              | Errors | Warnings | Fatals |       Wall |     Peak RSS |
| -------------- | ------------------- | -----: | -------: | -----: | ---------: | -----------: |
| Standard       | `eslint.config.mjs` | **12** |    **3** |  **0** |  **3.9 s** |  **648 MiB** |
| Typed selected | qualify-selected    | **23** |    **7** |  **0** | **17.7 s** | **1.79 GiB** |

### Standard findings (scoped)

| Rule                                           | Count |
| ---------------------------------------------- | ----: |
| `@typescript-eslint/no-unused-vars`            |     6 |
| `@typescript-eslint/consistent-type-imports`   |     5 |
| Unused eslint-disable (reported as `(parser)`) |     3 |
| `preserve-caught-error`                        |     1 |

Full rows: [STANDARD-FINDINGS.json](STANDARD-FINDINGS.json).

### Additional findings (five selected rules only)

| Rule                                             |  Total | models | usage | story-play | api | worker |
| ------------------------------------------------ | -----: | -----: | ----: | ---------: | --: | -----: |
| `@typescript-eslint/no-floating-promises`        | **11** |      2 |     0 |          5 |   3 |      1 |
| `@typescript-eslint/switch-exhaustiveness-check` |  **3** |      0 |     0 |          3 |   0 |      0 |
| `@typescript-eslint/only-throw-error`            |  **2** |      1 |     0 |          1 |   0 |      0 |
| `@typescript-eslint/no-misused-promises`         |  **0** |      0 |     0 |          0 |   0 |      0 |
| `@typescript-eslint/await-thenable`              |  **0** |      0 |     0 |          0 |   0 |      0 |

**16** additional errors total. Every row with file, line, and source excerpt: [INVENTORY.md](INVENTORY.md) and [SELECTED-ADDITIONAL-FINDINGS.json](SELECTED-ADDITIONAL-FINDINGS.json).

No fatal parsing or TypeScript project-service errors in either mode.

### Reconciliation | sixteen five-rule findings versus eleven net additional errors

These counts measure different things and both stay on the receipt.

| Measure                           |  Value | Meaning                                                                                                                                                                                                                                                                                    |
| --------------------------------- | -----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Five-rule gross inventory         | **16** | Violations whose `ruleId` is one of the five selected candidates and whose location is not already present in the standard finding set ([SELECTED-ADDITIONAL-FINDINGS.json](SELECTED-ADDITIONAL-FINDINGS.json); runner `selectedAdded` in [run-qualification.mjs](run-qualification.mjs)). |
| Typed minus standard error totals | **11** | `23 − 12`: full scoped error counts under [eslint.qualify-selected.config.mjs](eslint.qualify-selected.config.mjs) versus maintained [eslint.config.mjs](../../../../../eslint.config.mjs).                                                                                                |

**Balance:** standard mode reports **5** `@typescript-eslint/consistent-type-imports` errors on Nest `AuthOperations` imports in `apps/api/src/bootstrap/database-lifecycle.ts`, `apps/api/src/health/health.controller.ts` (twice), `apps/api/src/modules/admin/admin.controller.ts`, and `apps/api/src/modules/auth/auth.guard.ts`. Those rows appear in [STANDARD-FINDINGS.json](STANDARD-FINDINGS.json) and are absent from the typed-selected run (**16 − 5 = 11**). Under `projectService`, TypeScript treats those symbols as runtime constructor-injection values, so the type-imports rule does not fire and no Nest DI import shape change is required. In the preset audit, the existing `eslint-disable-next-line @typescript-eslint/consistent-type-imports` comments on dev and story-play SSE controllers surface as unused-disable `(parser)` warnings instead—consistent with the rule no longer reporting on those modules with type information.

## Part 3 | Preset opportunity audit

| Mode                                                  |  Errors | Warnings | Fatals |       Wall |     Peak RSS |
| ----------------------------------------------------- | ------: | -------: | -----: | ---------: | -----------: |
| `strictTypeChecked` + `stylisticTypeChecked` (scoped) | **324** |    **4** |  **0** | **17.8 s** | **1.85 GiB** |

Top added rule counts (full machine list in [PRESET-FINDINGS.json](PRESET-FINDINGS.json)):

| Rule                                               | Count |
| -------------------------------------------------- | ----: |
| `@typescript-eslint/no-non-null-assertion`         |    49 |
| `@typescript-eslint/no-unnecessary-condition`      |    32 |
| `@typescript-eslint/no-confusing-void-expression`  |    31 |
| `@typescript-eslint/prefer-optional-chain`         |    30 |
| `@typescript-eslint/consistent-type-definitions`   |    28 |
| `@typescript-eslint/restrict-template-expressions` |    21 |
| `@typescript-eslint/require-await`                 |    20 |

Not repaired; not adopted.

## Test `projectService` coverage (inspection only)

Which test `.ts` files are not included by any `tsconfig*.json` under each scoped package (no `allowDefaultProject` redesign):

| Package                 | Test files |                                                               Uncovered |
| ----------------------- | ---------: | ----------------------------------------------------------------------: |
| `@offscreen/models`     |         18 | **11** (durable/live/openrouter integration harness files; see receipt) |
| `@offscreen/usage`      |         26 |                                            **0** (`tsconfig.test.json`) |
| `@offscreen/story-play` |         80 |                                            **0** (`tsconfig.test.json`) |
| `@offscreen/api`        |          0 |                                                                   **0** |
| `@offscreen/worker`     |          0 |                                                                   **0** |

Detail: [TEST-PROJECT-SERVICE-COVERAGE.md](TEST-PROJECT-SERVICE-COVERAGE.md) and `testProjectServiceCoverage` in [QUALIFICATION-RECEIPT.json](QUALIFICATION-RECEIPT.json).

## Artifacts

| Artifact                                                 | Content                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------ |
| [QUALIFICATION-RECEIPT.json](QUALIFICATION-RECEIPT.json) | Concise machine receipt                                      |
| [INVENTORY.md](INVENTORY.md)                             | Human scan of additional five-rule findings                  |
| [run-qualification.mjs](run-qualification.mjs)           | Repro runner (requires restoring fixtures for Part 1 replay) |

## Out of scope (this Change)

Permanent ESLint config activation, source fixes, suppressions, casts, new dependencies, CI gate changes, and full-repository lint.

## Proof

| Check                                 | Result                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------ |
| Part 1 mechanism fixtures             | PASS ([MECHANISM-PROOF.json](MECHANISM-PROOF.json))                                  |
| Scoped standard / typed / preset runs | PASS (zero fatals; receipt [QUALIFICATION-RECEIPT.json](QUALIFICATION-RECEIPT.json)) |
| Maintained source tree                | untouched                                                                            |

## Next step (owner / ChatGPT)

Select permanent enforcement: five-rule slice only versus a wider typed preset subset, scoped rollout order, and whether Models integration harness files need tsconfig inclusion before test linting. Initial rule corrections proceed in bounded Changes (for example DEV-07E-02A async-safety).
