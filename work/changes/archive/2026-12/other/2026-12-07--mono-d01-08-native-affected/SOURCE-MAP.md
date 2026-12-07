# MONO-D01-08 | Source map

Verified at `main` `586d07efc8428a6e0b58a1b0799eb0fd2e11bc00` (clean). Turbo 2.10.13. `affected-check.mjs` grew by the D01-04 edit and no longer lists `test:fast`. Function starts are unchanged: `isRootGlobalInput` line 27, `classifyChangedPath` line 60, `decideAffectedScope` line 80. Re-read the function bodies at dispatch; do not treat an old end line as a stop. `ci-change-scope.mjs` was not in the diff from `5bf9111b7`.

## Oracle: the retired tool's global and fallback behavior

| Anchor | Fact |
|---|---|
| `affected-check.mjs:11-12` | tasks `build`, `typecheck`, `test` only. `test:fast` is already removed |
| `:14-21`, `:27-37` (`ROOT_GLOBAL_EXACT`, `isRootGlobalInput`) | root-global exact: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json`, `.node-version`, `.npmrc`; patterns `tsconfig*.json`, `eslint*.mjs`, `packages/foundation/config/**`, `.github/workflows/**`, non-docs `scripts/repo-tools/**` |
| `:60-78`, `:80-150` (`classifyChangedPath`, `decideAffectedScope`) | classes `docs` (via `isDocsPath`), `root-global`, `workspace` (under `apps/`, `packages/` or `tools/`), `unknown` (everything else). Fallback to **full**: missing ref, dirty or untracked tree, base not an ancestor, deleted or renamed workspace manifest, any root-global change, any unknown non-docs path. Docs-only: zero code tasks. Clean diff: empty |
| `affected-check.test.mjs` | existing fixtures for each class above; the new D01-04 malformed-dry-run cases |
| `ci-change-scope.mjs:81-104` | `isDocsPath`: docs root files, prefixes, `.md`/`.mdc` under maintenance prefixes and any `README.md`, `docs/`, `.agents/`, `.claude/`, `.cursor/` markdown |
| `turbo.json` (this main) | `globalDependencies: [".node-version"]` only. The Wave VI target's `turbo.json` has no `globalDependencies`; do not copy it |

Top-level tracked paths that are neither workspaces nor docs (the retired tool treats them as `unknown` and therefore full): `infra/`, `content/`, `patches/`, `scripts/` outside `repo-tools`, `.githooks`, `compose*.yaml`, `Tiltfile`, `.prettierrc.json`, `.prettierignore`, `.gitattributes`, `.editorconfig`, `.env.example`. File counts from the earlier base are not anchors. T03 re-derives the list from `git ls-files` at dispatch.

## Parity cases (design §6.4)

The cases compare the retired tool (oracle) with native Turbo in disposable local clones. The requirement column is the current one (owner decision 2026-12-07); equality with the oracle is not required.

| ID | Setup | Oracle (retired tool) | Native requirement |
|---|---|---|---|
| A1 | edit `packages/web/design-system/src/components/button.tsx` | `affected`; dependents `authn-web`, `web` | design-system, authn-web, web selected |
| A2 | edit `packages/foundation/cache/src/index.ts` | `affected`; cache and dependents only | `authn-web`, `design-system` not selected |
| A3 | edit `packages/foundation/config` file | full | every dependent selected (a superset of config consumers is acceptable) |
| A4 | delete a source file in a leaf | `affected` | leaf and dependents selected |
| A5 | delete a workspace `package.json` | full | may be incomplete or empty; run full commands |
| A6 | rename a workspace directory with its manifest | full | may be incomplete; run full commands |
| A7 | edit `pnpm-lock.yaml` (bump one dependency of one package) | full | the affected package and its dependents selected |
| A8 | edit a `catalog:` entry in `pnpm-workspace.yaml` (without a lock change) | full | all consumers selected; if only global-hash change, add `pnpm-workspace.yaml` to `globalDependencies` |
| A9 | edit `.node-version`; edit `.npmrc`; edit `tsconfig.base`-style root config and `eslint.config.mjs`; edit `.github/workflows/code.yml` | full | `.node-version`, `.npmrc` and root `tsconfig*.json` select every package; ESLint configuration and workflows are not Turbo inputs |
| A10 | missing base ref (`TURBO_SCM_BASE=<nonexistent>`) | full | error or all packages; never none |
| A11 | shallow clone (`--depth 1`) with a base outside history | full | error or all packages; never none |
| A12 | uncommitted tracked edit; new untracked source file | full (dirty) | included in the selection; never none |
| A13 | edit `infra/**`, `content/**`, `patches/**`, `Tiltfile`, `compose.yaml` | full (unknown) | `patches/**` selects every package; the other paths select nothing, run their own checks |
| A14 | docs-only change; clean diff | zero code tasks | zero code tasks |

Per case record: command, exit code, selected packages and tasks, and the class (equal, exceeds, narrower, empty). `--dry=json` entries whose `command` is `<NONEXISTENT>` are placeholders and are not actionable tasks.

## Callers and instructions

| Path | Line | Fact | Disposition |
|---|---|---|---|
| `package.json` | 80 | `repo:affected` | remove; forbid in `root-command-surface.test.mjs` |
| `ENGINEERING.md` | 95-102 | command, `--tasks` list, fallback description | rewrite to the native commands and observed fallback behavior |
| `docs/technical/platform/deployment-and-compatibility.md` | 56 | "affected-check route (`pnpm repo:affected`)" | rewrite to native plans |
| `.agents/rules/architecture-boundaries.md` | 111 | stale activation bullet naming `affected-check.mjs` | only if still present at join (D01-07 rewrites it): drop the clause |
| `scripts/repo-tools/README.md` | 33 | grouped-manifest receipt of the retired tool | delete |
| `scripts/repo-tools/affected-check.mjs` | 9 | imports `isDocsPath` from `ci-change-scope.mjs` | file deleted; `ci-change-scope` unchanged |
| Historical: `work/changes/ledger/2026-11.md:112`, `work/designs/**` | | record the old tool | not rewritten |
