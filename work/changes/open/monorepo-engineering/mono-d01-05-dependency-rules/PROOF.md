# MONO-D01-05 | Assigned proof

**Boundary.** Offline source and fixture tests in the linked Change worktree on Node 24.19.0 and pnpm 11.19.0, plus the one authorized registry install in T02 (and its frozen reinstall). Temporary fixture workspaces install from local stubs only. All results are NOT RUN at planning.

**Out of scope, NOT RUN, owner or acceptance lead:** full CI on the changed workflow; frozen pruned API/Web installs and image builds; DB, Redis and Temporal integration; third-party browser closure and Next client chunks; Workflow replay and Activity closure.

## P0 | Baseline (T01)

Target, tool versions, workspace-versus-glob coverage table, and `module-graph.mjs --json` counts by code with exit status (reference for D01-06/07). `lint:deps` finding counts per rule after T03/T04 are the first D01-06 baseline.

## P1 | Lock delta (T02)

| Check | Pass |
|---|---|
| Files changed | `package.json` and `pnpm-lock.yaml` only |
| Importer entries | Only the root importer gains `dependency-cruiser` `18.9.0`; all others byte-identical |
| Existing resolution | No existing package, snapshot or peer-context line changes except `@typescript-eslint/eslint-plugin@8.70.0` `ignore` `7.0.9`→`7.0.17` and removal of the then-unreferenced `ignore@7.0.9` record (owner-authorized, one-time) |
| Closure size | 28 new package records (re-measured; a large difference stops) |
| Build scripts | No ignored-build warning, no `allowBuilds` edit |
| Reinstall | `pnpm install --frozen-lockfile` exit 0 |
| Lint regression | `pnpm lint` and `pnpm lint:quality` output identical to the base worktree after path normalization; `pnpm lint:web:negatives` passes |

## P2 | Fixture matrix (T05–T07)

For each row record rule name, resolved `to` path and result. Pass means the exact expected rule and path, not merely a nonzero exit.

- G-ISO: P, N1, N2, N3 (dev and optional), N4. Overall PASS/FAIL stated once.
- One positive and one negative per rule of design §4.3, the three browser-root shapes (the `apps/web/app` shape against ESLint), `@/` alias, `dist` exclusion and `dist` resolution, both `schemas` emitted shapes, cross-package cycle through distinct files, parse failure, missing-tree and malformed-manifest nonzero.
- Discriminating control: each negative fails when its rule is deleted from the config copy.
- `pnpm lint:web:negatives` count increases only by the T07 cases and still passes.

## P3 | Repository-scale refusal (T08)

In a disposable copy with `error` severity: exit status for 1 violation and for exactly 256 violations. If the 256 case exits 0, the `jq` step exists in `code.yml` and a run of the copy proves the step fails. The production config in the real tree stays all `warn`.

## P4 | Join gate (coordinator)

1. `pnpm format:check`
2. `node --test scripts/repo-tools/root-command-surface.test.mjs`
3. `pnpm build`, then `pnpm lint:deps` (exit 0, findings reported) and `pnpm lint:deps:test`
4. `pnpm lint:web:negatives`
5. `pnpm typecheck` and `pnpm test` show no new failure against the counts recorded on the dispatch tip before the Change. D01-04's historical counts are not the baseline.

## Receipt shape

Per task: commit, diff paths, each assigned command with exit code, the P0–P3 tables, G-ISO result with the branch it selects for D01-07 (A: native passes, B: reduced check retained), and every item recorded NOT RUN.
