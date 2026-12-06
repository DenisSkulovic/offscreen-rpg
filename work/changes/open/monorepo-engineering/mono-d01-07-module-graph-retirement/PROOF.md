# MONO-D01-07 | Assigned proof

**Boundary.** Offline, linked Change worktree, Node 24.19.0, pnpm 11.19.0, after the frozen install and `pnpm build`. All results NOT RUN at planning. Full CI, pruned installs, image builds and DB integration are NOT RUN (acceptance lead).

## P1 | Parity (T01, T02, T03)

| Check | Pass |
|---|---|
| Carry rows | Every carry row (27 codes plus the four operational codes) has a positive and a negative fixture asserting rule name and resolved path against the unchanged production config |
| Drop rows | Each justification re-verified in source (absent package, `retired-identity` name, `tsPreCompilationDeps false` fixture) |
| Controls | Each negative fails when its rule is removed from the config copy |
| Restricted subpaths | Every entry present in `module-graph.mjs` at dispatch exists in the config with an allowed-importer positive and a refused-importer negative |
| G-ISO | The selected branch matches D01-05's recorded result; Branch A requires all undeclared cases refused on a real pnpm install, Branch B keeps those cases in the reduced test |

## P2 | Callers and custody (T05)

The open-packet census with custodian and status; every commissioned Change either migrated or not depending on the tool. No packet outside this group edited.

## P3 | Retirement (T06)

1. `pnpm lint:deps`, `pnpm lint:deps:test` and `node --test scripts/repo-tools/root-command-surface.test.mjs` pass.
2. `git grep -n -E 'repo:module-graph|repo:host-domain-imports|host-domain-imports|module-graph-core'` over `package.json`, `scripts`, `.github`, `.agents`, `docs`, `ENGINEERING.md`, `REPOSITORY-STRUCTURE.md`, `apps`, `packages`, `tools` returns nothing (Branch B additionally allows `module-graph.mjs` and its test, the CI and `lint:deps` references to them, and the architecture sentence naming the retained check). `work/**` historical records, archive, ledger and sessions are not rewritten.
3. Root script count: four fewer (Branch A) or four fewer with `lint:deps` redefined (Branch B).
4. The old scripts' missing-script failure is observed once.

## P4 | Join gate (coordinator)

`pnpm format:check`; `pnpm build`; `pnpm lint:deps`; `pnpm lint:deps:test`; `pnpm lint:web` and `pnpm lint:web:negatives`; `pnpm typecheck`; `pnpm test` with D01-04 counts; `node --test scripts/repo-tools/affected-check.test.mjs scripts/repo-tools/root-command-surface.test.mjs`.

## Receipt shape

Per task: commit, diff paths, commands with exit code, the ledger with fixture references, the selected branch, the open-packet census, and every NOT RUN item.
