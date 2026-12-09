# DEV-07E-08 | Permanent backend-wide production typed enforcement

**State: IMPLEMENTED — ACCEPTANCE PENDING (2026-12-09).** Compact direct Change. Configuration-only expansion of the existing `offscreen/backend-type-aware` block and `pnpm lint:typed` to all nineteen qualified backend production `src/` scopes. No source repairs, no CI workflow edits, no new lint machinery.

## Custody

| Item | Value |
| --- | --- |
| Planner-inspected `main` | `3a8d4fa4a42bf0c71127b7e2c969876881860fa0` |
| Measurement / branch base | `3a8d4fa4a42bf0c71127b7e2c969876881860fa0` |
| Branch | `change/DEV-07E-08-backend-typed-enforcement` |
| Worktree | `/home/dskul/projects/offscreen-rpg-dev-07e-08` |
| Primary checkout | `/home/dskul/projects/offscreen-rpg` on `change/story-play-dual-execution-mode` (not modified) |
| Predecessors | [DEV-07E-06](../archive/2026-12/other/2026-12-09--dev-07e-06-remaining-backend-typed-qualification/CHANGE.md), [DEV-07E-07](../archive/2026-12/other/2026-12-09--dev-07e-07-remaining-backend-semantic-corrections/CHANGE.md) accepted on `main` |

## Scope

Replace the five-entry `files` array in `offscreen/backend-type-aware` and the `lint:typed` script with six brace-glob families covering the same nineteen explicit qualification globs. Preserve block position, name, `projectService`, `tsconfigRootDir`, and all five selected rules/options. Do not admit Config, Billing, Pricing, frontend, tools, tests, or AuthN scripts.

| Maintained file | Before lines | After lines | Net |
| --- | ---: | ---: | ---: |
| `eslint.config.mjs` | 487 | 488 | **+1** |
| `package.json` | 77 | 77 | **0** |
| Production / test source | — | — | **0** |

`eslint.config.mjs` remained above the general production-module size target before this Change; no unrelated restructuring was introduced.

## File-set proof

| Step | Config | Files | Exit | Errors | Warnings | Suppressed |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Pre-activation baseline | DEV-07E-01 [qualify-selected overlay](../archive/2026-12/other/2026-12-09--dev-07e-01-native-type-aware-eslint/eslint.qualify-selected.config.mjs) on nineteen explicit globs | **407** | **0** | **0** | **0** | **6** |
| Post-activation | Maintained `eslint.config.mjs` on six brace globs | **407** | **0** | **0** | **0** | **6** |

Normalized file paths are identical ([comparison JSON](./evidence/file-set-comparison.json)). Historical combined count **407**; no drift observed at this revision.

Prerequisite build: same Turbo command as [Code checks `.github/workflows/code.yml`](../../../../../.github/workflows/code.yml) typed-lint step (`@offscreen/api...`, `@offscreen/worker...`, `@offscreen/models...`, `@offscreen/usage...`, `@offscreen/story-play...`); exit **0** — [evidence/turbo-build.stdout.txt](./evidence/turbo-build.stdout.txt).

Effective configuration: [print-config proof](./evidence/print-config-proof.json) — one production file per package receives `projectService: true`, repository-root `tsconfigRootDir`, five selected rules at `error` with unchanged options, and retained `curly` / `consistent-type-imports`. Representative frontend, test, tools, and `packages/platform/authn/scripts/auth.generate.ts` paths do **not** activate the typed block.

## Qualification

| Check | Result |
| --- | --- |
| `pnpm lint:typed` | exit **0** — [stdout](./evidence/lint-typed.stdout.txt), [timing](./evidence/lint-typed.time.txt) |
| `pnpm lint:web` | exit **0** — [stdout](./evidence/lint-web.stdout.txt), [timing](./evidence/lint-web.time.txt) |
| Final native JSON (maintained config, brace globs) | [post-lint-typed.json](./evidence/post-lint-typed.json) |

**Suppressions:** **6** `suppressedMessages` unchanged versus qualified five-scope evidence (**4** Nest logger `@typescript-eslint/no-unused-vars` in API, **1** `no-control-regex` in Story Play `views.ts`, **1** `no-control-regex` in Document Collections `path.ts`). **0** selected-rule suppressions.

Timing / RSS (local): pre-overlay **19.19 s** / **2.16 GiB**; post-maintained JSON **20.92 s** / **2.15 GiB**; `pnpm lint:typed` **19.71 s** / **2.15 GiB**.

Prior DEV-07E-03 witness sources and DEV-07E-04/07 behavioral tests were not rerun (configuration-only change).

## Publication

| Item | Value |
| --- | --- |
| Published candidate | `dc2ab21da35b73f7c29fddd31fa312fe5876b814` |
| Remote branch | `change/DEV-07E-08-backend-typed-enforcement` (`git ls-remote` matches local) |
| Code checks run | [48339607480](https://github.com/DenisSkulovic/offscreen-rpg/actions/runs/48339607480) on `dc2ab21da` |

CI on the candidate: **Build typed lint prerequisites** exit **0** (19 Turbo tasks). **Lint typed production** completed without error (~16 s before Typecheck). **Lint web** completed without error. Overall workflow **failure** on unrelated jobs/steps (database, infrastructure, code **Unit tests**); not claimed as whole-workflow success.

## Outstanding

- Independent focused review before `main` join.

Receipt: [QUALIFICATION-RECEIPT.json](./QUALIFICATION-RECEIPT.json).