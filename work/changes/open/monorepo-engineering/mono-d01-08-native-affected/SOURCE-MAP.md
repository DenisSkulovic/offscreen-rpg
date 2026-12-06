# MONO-D01-08 | Source map

Verified at `main` `5bf9111b79002357d1065300a83e5a0db499ac20` (clean). Turbo 2.10.13. `affected-check.mjs` 725 lines, test 499, `ci-change-scope.mjs` 239.

## Oracle: the retired tool's global and fallback behavior

| Anchor | Fact |
|---|---|
| `affected-check.mjs:11-12` | tasks `build`, `typecheck`, `test`, `test:fast`; default without `test:fast`. After D01-04 `test:fast` is already removed |
| `:14-21`, `:27-37` (`ROOT_GLOBAL_EXACT`, `isRootGlobalInput`) | root-global exact: `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json`, `.node-version`, `.npmrc`; patterns `tsconfig*.json`, `eslint*.mjs`, `packages/foundation/config/**`, `.github/workflows/**`, non-docs `scripts/repo-tools/**` |
| `:60-78`, `:80-150` (`classifyChangedPath`, `decideAffectedScope`) | classes `docs` (via `isDocsPath`), `root-global`, `workspace` (under `apps/`, `packages/` or `tools/`), `unknown` (everything else). Fallback to **full**: missing ref, dirty or untracked tree, base not an ancestor, deleted or renamed workspace manifest, any root-global change, any unknown non-docs path. Docs-only: zero code tasks. Clean diff: empty |
| `affected-check.test.mjs` | existing fixtures for each class above; the new D01-04 malformed-dry-run cases |
| `ci-change-scope.mjs:81-104` | `isDocsPath`: docs root files, prefixes, `.md`/`.mdc` under maintenance prefixes and any `README.md`, `docs/`, `.agents/`, `.claude/`, `.cursor/` markdown |
| `turbo.json` (after D01-04) | `globalDependencies: [".node-version"]` only |

Top-level tracked directories that are neither workspaces nor docs (candidates the retired tool treated as `unknown` and therefore full): `infra/` (526 files), `content/` (18), `patches/` (2), `scripts/` outside `repo-tools`, `.githooks`, `compose*.yaml`, `Tiltfile`, `.prettierrc.json`, `.prettierignore`, `.gitattributes`, `.editorconfig`, `.env.example`. T03 re-derives this list from `git ls-files` at dispatch.

## Parity cases (design §6.4)

Each case runs twice in a disposable local clone: through the retired tool (oracle) and through native Turbo. Native must equal or exceed the oracle for code paths. `docs-only` and `clean` expect zero code tasks in both.

| ID | Setup | Oracle (retired tool) | Native requirement |
|---|---|---|---|
| A1 | edit `packages/web/design-system/src/components/button.tsx` | `affected`; dependents `authn-web`, `web` | design-system, authn-web, web selected |
| A2 | edit `packages/foundation/cache/src/index.ts` | `affected`; cache and dependents only | `authn-web`, `design-system` not selected |
| A3 | edit `packages/foundation/config` file | full | every dependent selected (a superset of config consumers is acceptable) |
| A4 | delete a source file in a leaf | `affected` | leaf and dependents selected |
| A5 | delete a workspace `package.json` | full | full selection, or an error; not empty |
| A6 | rename a workspace directory with its manifest | full | full selection or error; not empty |
| A7 | edit `pnpm-lock.yaml` (bump one dependency of one package) | full | the affected package and its dependents selected |
| A8 | edit a `catalog:` entry in `pnpm-workspace.yaml` (without a lock change) | full | all consumers selected; if only global-hash change, add `pnpm-workspace.yaml` to `globalDependencies` |
| A9 | edit `.node-version`; edit `.npmrc`; edit `tsconfig.base`-style root config and `eslint.config.mjs`; edit `.github/workflows/code.yml` | full | every package selected via `globalDependencies` |
| A10 | missing base ref (`TURBO_SCM_BASE=<nonexistent>`) | full | error or all packages; never none |
| A11 | shallow clone (`--depth 1`) with a base outside history | full | error or all packages; never none |
| A12 | uncommitted tracked edit; new untracked source file | full (dirty) | included in the selection; never none |
| A13 | edit `infra/**`, `content/**`, `patches/**`, `Tiltfile`, `compose.yaml` | full (unknown) | full via `globalDependencies`; native empty here is a stop |
| A14 | docs-only change; clean diff | zero code tasks | zero code tasks |

Per case record: command, exit code, selected packages and tasks, and the class (equal, exceeds, narrower, empty). `--dry=json` entries whose `command` is `<NONEXISTENT>` are placeholders and are not actionable tasks.

## Callers and instructions

| Path | Line | Fact | Disposition |
|---|---|---|---|
| `package.json` | 83 | `repo:affected` | remove; forbid in `root-command-surface.test.mjs` |
| `ENGINEERING.md` | 95-102 | command, `--tasks` list, fallback description | rewrite to the native commands and observed fallback behavior |
| `docs/technical/platform/deployment-and-compatibility.md` | 55 | "affected-check route (`pnpm repo:affected`)" | rewrite to native plans |
| `.agents/rules/architecture-boundaries.md` | 111 | stale activation bullet naming `affected-check.mjs` | only if still present at join (D01-07 rewrites it): drop the clause |
| `scripts/repo-tools/README.md` | 33 | grouped-manifest receipt of the retired tool | delete |
| `scripts/repo-tools/affected-check.mjs` | 9 | imports `isDocsPath` from `ci-change-scope.mjs` | file deleted; `ci-change-scope` unchanged |
| Historical: `work/changes/ledger/2026-11.md:112`, `work/designs/**` | | record the old tool | not rewritten |
