# DEV-07E-01 | Native type-aware ESLint qualification

**State: qualification complete on `change/DEV-07E-01-eslint-type-aware-qualification`.** Read-only measurement; no maintained `eslint.config.mjs`, source, dependency, or CI edits. Baseline `origin/main` at `e7eeb3662713411f58df59ca27ba9621e43f2ea1`. Worktree `/home/dskul/projects/offscreen-rpg-dev-07e-01`.

## Purpose

Prove native `typescript-eslint` 8.70.0 + ESLint 10.10.0 type-aware linting with `projectService` and `tsconfigRootDir` at the repository root; measure debt for five candidate rules on bounded backend production `src/` scopes; audit installed `strictTypeChecked` and `stylisticTypeChecked` presets on the same scopes for ChatGPT enforcement selection.

## Disposable qualification configs

| File | Role |
| --- | --- |
| [eslint.qualify-selected.config.mjs](./eslint.qualify-selected.config.mjs) | Extends maintained [eslint.config.mjs](../../../../../eslint.config.mjs); `projectService: true`; five candidate rules at `error` |
| [eslint.qualify-presets.config.mjs](./eslint.qualify-presets.config.mjs) | Same `projectService`; adds `ts.configs.strictTypeChecked` and `ts.configs.stylisticTypeChecked` |

Build before typed runs: `pnpm turbo run build --filter=@offscreen/api... --filter=@offscreen/worker... --filter=@offscreen/models... --filter=@offscreen/usage... --filter=@offscreen/story-play...` (PASS, cached).

### Production scopes

- `packages/ai/models/src/**/*.ts`
- `packages/commerce/usage/src/**/*.ts`
- `packages/domain/story-play/src/**/*.ts`
- `apps/api/src/**/*.ts`
- `apps/worker/src/**/*.ts`

## Part 1 | Native mechanism proof

Disposable fixtures were linted under [eslint.qualify-selected.config.mjs](./eslint.qualify-selected.config.mjs) inside an included tsconfig, then removed. **PASS** — see [MECHANISM-PROOF.json](./MECHANISM-PROOF.json).

| Case | Expected | Rule |
| --- | --- | --- |
| Ignored async rejection | Fail | `@typescript-eslint/no-floating-promises` |
| `void` on unhandled Promise (`ignoreVoid: false`) | Fail | `@typescript-eslint/no-floating-promises` |
| `await` on handled Promise | Pass | — |
| `async` callback in void-parameter slot | Fail | `@typescript-eslint/no-misused-promises` |
| `await` on non-thenable | Fail | `@typescript-eslint/await-thenable` |
| Non-exhaustive discriminated switch | Fail | `@typescript-eslint/switch-exhaustiveness-check` |
| `throw` string | Fail | `@typescript-eslint/only-throw-error` |
| `throw new Error(...)` | Pass | — |

Wall **2.8 s**; peak RSS **365 MiB**.

## Part 2 | Scoped production debt (five rules)

| Mode | Config | Errors | Warnings | Fatals | Wall | Peak RSS |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Standard | `eslint.config.mjs` | **12** | **3** | **0** | **3.9 s** | **648 MiB** |
| Typed selected | qualify-selected | **23** | **7** | **0** | **17.7 s** | **1.79 GiB** |

### Standard findings (scoped)

| Rule | Count |
| --- | ---: |
| `@typescript-eslint/no-unused-vars` | 6 |
| `@typescript-eslint/consistent-type-imports` | 5 |
| Unused eslint-disable (reported as `(parser)`) | 3 |
| `preserve-caught-error` | 1 |

Full rows: [STANDARD-FINDINGS.json](./STANDARD-FINDINGS.json).

### Additional findings (five selected rules only)

| Rule | Total | models | usage | story-play | api | worker |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `@typescript-eslint/no-floating-promises` | **11** | 2 | 0 | 5 | 3 | 1 |
| `@typescript-eslint/switch-exhaustiveness-check` | **3** | 0 | 0 | 3 | 0 | 0 |
| `@typescript-eslint/only-throw-error` | **2** | 1 | 0 | 1 | 0 | 0 |
| `@typescript-eslint/no-misused-promises` | **0** | 0 | 0 | 0 | 0 | 0 |
| `@typescript-eslint/await-thenable` | **0** | 0 | 0 | 0 | 0 | 0 |

**16** additional errors total. Every row with file, line, and source excerpt: [INVENTORY.md](./INVENTORY.md) and [SELECTED-ADDITIONAL-FINDINGS.json](./SELECTED-ADDITIONAL-FINDINGS.json).

No fatal parsing or TypeScript project-service errors in either mode.

## Part 3 | Preset opportunity audit

| Mode | Errors | Warnings | Fatals | Wall | Peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: |
| `strictTypeChecked` + `stylisticTypeChecked` (scoped) | **324** | **4** | **0** | **17.8 s** | **1.85 GiB** |

Top added rule counts (full machine list in [PRESET-FINDINGS.json](./PRESET-FINDINGS.json)):

| Rule | Count |
| --- | ---: |
| `@typescript-eslint/no-non-null-assertion` | 49 |
| `@typescript-eslint/no-unnecessary-condition` | 32 |
| `@typescript-eslint/no-confusing-void-expression` | 31 |
| `@typescript-eslint/prefer-optional-chain` | 30 |
| `@typescript-eslint/consistent-type-definitions` | 28 |
| `@typescript-eslint/restrict-template-expressions` | 21 |
| `@typescript-eslint/require-await` | 20 |

Not repaired; not adopted.

## Test `projectService` coverage (inspection only)

Which test `.ts` files are not included by any `tsconfig*.json` under each scoped package (no `allowDefaultProject` redesign):

| Package | Test files | Uncovered |
| --- | ---: | ---: |
| `@offscreen/models` | 18 | **11** (durable/live/openrouter integration harness files; see receipt) |
| `@offscreen/usage` | 26 | **0** (`tsconfig.test.json`) |
| `@offscreen/story-play` | 80 | **0** (`tsconfig.test.json`) |
| `@offscreen/api` | 0 | **0** |
| `@offscreen/worker` | 0 | **0** |

Detail: [TEST-PROJECT-SERVICE-COVERAGE.md](./TEST-PROJECT-SERVICE-COVERAGE.md) and `testProjectServiceCoverage` in [QUALIFICATION-RECEIPT.json](./QUALIFICATION-RECEIPT.json).

## Artifacts

| Artifact | Content |
| --- | --- |
| [QUALIFICATION-RECEIPT.json](./QUALIFICATION-RECEIPT.json) | Concise machine receipt |
| [INVENTORY.md](./INVENTORY.md) | Human scan of additional five-rule findings |
| [run-qualification.mjs](./run-qualification.mjs) | Repro runner (requires restoring fixtures for Part 1 replay) |

## Out of scope (this Change)

Permanent ESLint config activation, source fixes, suppressions, casts, new dependencies, CI gate changes, and full-repository lint.

## Next step (owner / ChatGPT)

Select permanent enforcement: five-rule slice only versus a wider typed preset subset, scoped rollout order, and whether Models integration harness files need tsconfig inclusion before test linting.