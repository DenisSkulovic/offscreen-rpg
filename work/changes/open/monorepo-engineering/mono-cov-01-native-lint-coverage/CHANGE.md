# MONO-COV-01 | Native automatic lint coverage

**Status:** candidate, awaiting ChatGPT's independent built-result review. Not joined.

**Commission:** owner, 2026-12-09, bounded tooling Change including the protected `lint:typed` script. Baseline `main` `d873ce268`; built on `main` `4af8e6438` (no control drift between them). The implementation was selected by ChatGPT from the D1 specimen at `444f66b69`. Requirement: [D1, new workspaces covered automatically](../../../../../docs/technical/platform/monorepo-engineering.md).

## What changed

- **T01 typed lint.** `lint:typed` and the `offscreen/backend-type-aware` `files` both read `packages/{ai,commerce,domain,foundation,platform}/*/src/**/*.ts` and `apps/{api,worker}/src/**/*.ts`. They replace five named family lists. Options, rules, parser options and the empty `eslint.code-suppressions.json` are unchanged.
- **T02 CI prerequisite.** "Build typed lint prerequisites" (same ID and condition) now runs `pnpm turbo run build --filter='./packages/{ai,commerce,domain,foundation,platform}/*' --filter='./apps/{api,worker}'`. It replaces five named package filters. Typed lint still depends only on this step, so it still reports when an unrelated full-build task fails.
- **T03 dependency rules.** Both `lint:deps` and the CI "Dependency rule error gate" use the tools root `tools/*/{src,test,scripts,runner,suites}`. It replaces two named tools lists. The apps and packages roots, config, output types and JSON error-count check are unchanged. `.dependency-cruiser.cjs` is unchanged and `module-graph` is not restored.
- **T05.** The realization rows and gap 2 of the [requirement set](../../../../../docs/technical/platform/monorepo-engineering.md#current-realization-and-gaps) are edited in place. D1 is partly built; Knip enforcement remains a named list.

## Evidence

All on the candidate tree, using the installed pinned tooling (offline frozen install). "Main's form" means main's command, config or filter run on the same tree.

| Check                                                                                                                     | Result                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typed-lint selection, old and new globs                                                                                   | 407 files, 19 workspaces, 0 added, 0 removed                                                                                                                                                                                                                    |
| Per-file ESLint config, candidate and main's `eslint.config.mjs`                                                          | all 407 files carry `projectService` and the typed rules; rules and parser options identical for every file                                                                                                                                                     |
| Script globs and config `files`                                                                                           | identical lists                                                                                                                                                                                                                                                 |
| New-workspace specimen (disposable `packages/domain/specimen-coverage`, removed)                                          | candidate: `permitted.ts` exit 0; `prohibited.ts` exit 1, `@typescript-eslint/no-floating-promises`. Main's config: the rule is absent and the floating promise exits 0                                                                                         |
| Turbo dry run, old and new filters                                                                                        | identical 20 tasks; 0 task dependencies outside the selection. With the specimen given a `build` script: new filter 21 tasks including it, old filter 20 without it                                                                                             |
| Prerequisite build, new filter                                                                                            | PASS, 19/19 tasks with a command (`@offscreen/config#build` has none)                                                                                                                                                                                           |
| `pnpm lint:typed`                                                                                                         | FAIL, exit 1: one inherited error, `packages/domain/story-play/src/commands/launch.ts:24` `no-unused-vars` (`WriterAdmissionPolicy`). Main's command and config on the same tree give the same single error, so it is not a regression and is not repaired here |
| dependency-cruiser, old and new roots                                                                                     | identical module sets and identical violation lists (after the prerequisite build: 1165 modules, 0 errors, 34 warnings)                                                                                                                                         |
| `pnpm lint:deps`                                                                                                          | PASS, exit 0, 0 errors, 34 warnings                                                                                                                                                                                                                             |
| Both dependency-rule invocations                                                                                          | identical roots                                                                                                                                                                                                                                                 |
| `eslint.code-suppressions.json`, `eslint-suppressions.json`, `.dependency-cruiser.cjs`, `knip.json`, `scripts/`, lockfile | unchanged                                                                                                                                                                                                                                                       |

The only tracked tools source outside the roots is `tools/db-migrations/drizzle.config.ts`; it was outside before this Change too.

Not run: the full `pnpm build` (CI runs `lint:deps` after it; the root change is shown equivalent by the identical module sets), remote CI, and the authorized target-copy structure gate (custodian, after review).

## Remaining D1 obligation

Knip enforcement still names three workspaces in `KNIP_ENFORCED`. Making it automatic without declaring dirty workspaces clean is a separate tooling Change.
