# MONO-D01-08 | Assigned proof

**Boundary.** Offline, in the linked Change worktree and disposable local clones, Node 24.19.0, pnpm 11.19.0, Turbo 2.10.13, after the frozen install. All results NOT RUN at planning. CI, pruned installs, image builds and DB integration are NOT RUN (acceptance lead).

## P1 | Parity table (T01–T03)

For every case A1–A14: command, exit code, selected packages and tasks for the oracle and for native, and the class (equal, exceeds, narrower, empty). Pass: every code-path case is equal or exceeds; A5, A6, A10, A11 are error or all, never empty; A12 includes uncommitted and untracked changes; A14 selects zero code tasks in both; no silent empty selection. The final `globalDependencies` list and the files that invalidate every task hash are listed.

## P2 | Retirement (T05)

1. `node --test scripts/repo-tools/root-command-surface.test.mjs` passes.
2. `git grep -n -E 'repo:affected|affected-check'` over `package.json`, `scripts`, `.github`, `.agents`, `docs`, `ENGINEERING.md`, `REPOSITORY-STRUCTURE.md`, `apps`, `packages`, `tools` returns nothing. `work/**` historical records, archive, ledger and sessions are not rewritten.
3. `scripts/repo-tools/ci-change-scope.test.mjs` passes unchanged.
4. Root script count: one fewer.

## P3 | Instructions (T04)

The rewritten ENGINEERING and deployment paragraphs name only commands that exist and behaviors recorded in P1; no sentence describes a removed tool or its prior state.

## P4 | Join gate (coordinator)

`pnpm format:check`; `pnpm lint:deps`; `pnpm lint:deps:test`; `pnpm typecheck`; `pnpm test` with no new failure against the counts recorded on the dispatch tip before the Change; `node --test scripts/repo-tools/ci-change-scope.test.mjs scripts/repo-tools/root-command-surface.test.mjs`; `pnpm exec turbo run build --dry=json` parses.

## Receipt shape

Per task: commit, diff paths, commands with exit code, P1 table, the final `globalDependencies` list with its cost note, and every NOT RUN item. An owner-approved narrowing, if any, is named with the approval reference; otherwise none.
