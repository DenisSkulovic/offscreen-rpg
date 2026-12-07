# MONO-D01-06 | Assigned proof

**Boundary.** Offline, linked Change worktree, Node 24.19.0, pnpm 11.19.0, after the frozen install and `pnpm build`. All results NOT RUN at planning. Full CI, pruned installs, image builds and DB integration are NOT RUN (acceptance lead).

## P0 | Baseline

The T01 census on the dispatch tip: per rule count, files, resolved targets and owner; the class (fix, owner-retire, unresolved) of each group. The 28 diagnostics from `5bf9111b7` are a historical subset, not a closed list. No finding is summarized away.

## P1 | Fix proof (T02)

Per touched package: build, typecheck and test through filtered Turbo with test counts equal to before; the census afterwards shows the fixed class at zero and no new class.

## P2 | ESLint (T03, T04)

| Check | Pass |
|---|---|
| Dead blocks removed | `git grep` shows none of the six paths in `eslint.config.mjs`; `pnpm exec eslint .` count equals before |
| `pnpm lint:web` | exit 0 with the extended globs |
| `pnpm lint:web:negatives` | exit 0; case count = before + the T04 cases; every case still validates the exact rule-ID set |
| Computed imports | each refused case reports exactly `no-restricted-syntax`; literal forms and `apps/web/src/server` are clean |
| Control | removing the T04 block makes the refusal cases fail |

## P3 | Refusal (T05, T06)

1. Real tree: `pnpm lint:deps` exits 0 and reports zero findings for every rule at `error`; residual `warn` rules list owner and trigger.
2. Disposable copy (`rsync -a --exclude .git`, symlinks preserved): plant one violation of each rule now at `error`; `pnpm lint:deps` exits nonzero and names that rule and path. If D01-05's 256-case decision added the `jq` step, the copy shows that step failing as well.
3. No planted file in the real tree (`git status --porcelain` shows only task write paths).

## P4 | Join gate (coordinator)

`pnpm format:check`; `pnpm lint:web` and `pnpm lint:web:negatives`; `pnpm build`; `pnpm lint:deps`; `pnpm lint:deps:test`; `pnpm typecheck`; `pnpm test` with D01-04 counts; `node --test scripts/repo-tools/root-command-surface.test.mjs`.

## Receipt shape

Per task: commit, diff paths, commands with exit codes, P0/P1 tables, the final rule-severity table with residual owners, every NOT RUN item.
