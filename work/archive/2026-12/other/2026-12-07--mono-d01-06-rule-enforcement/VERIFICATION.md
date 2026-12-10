# MONO-D01-06 | Assigned proof

**Boundary.** Offline, linked Change worktree, Node 24.19.0, pnpm 11.19.0, after the frozen install and `pnpm build`. Results below were observed 2026-12-07 in the Change worktree. Full CI, pruned installs, image builds and DB integration are NOT RUN (acceptance lead).

## P0 | Baseline

The T01 census on the dispatch tip: per rule count, files, resolved targets and owner; the class (fix, owner-retire, unresolved) of each group. The 28 diagnostics from `5bf9111b7` are a historical subset, not a closed list. No finding is summarized away.

**Observed census, dispatch tip `263cfa047` (frozen install and build exit 0; 73 `warn`, 0 `error`, 705 modules):**

| Rule | Count | Owner and files | Class |
|---|---|---|---|
| `no-dev-dep-in-production` | 3 | `packages/web/authn` (`sign-in-button`, `sign-out-button`, `next/link`): `react`/`next` are declared as peers and also as devDependencies, so dependency-cruiser types the edge `npm-peer`+`npm-dev` | Rule defect, not a source finding. Corrected in the rule (`dependencyTypesNot: ['npm','npm-peer']`, fixture `DD-P3`), consistent with the parity meaning (production accepts `dependencies` and `peerDependencies`). Count after: 0 |
| `no-cross-package-relative` | 64 | `tools/dev-environments` 39 (legacy, recovery-only, relative into `infra/`), `tools/api-integration` 17 (d08 scripts into `tools/dev-environments`), `tools/verification` 8 (`resources/postgres/*` into `infra/platform/common/pins.mjs`) | Unresolved: `infra/` and `scripts/` are not workspaces and publish no export, so there is no declared public specifier to substitute; the correction needs a new export or retirement. Owners: INFRA (legacy, d08 retirement), DEV, verification |
| `no-cycle` | 3 | `infra/platform/observability` (`custody` / `forward` / `inventory`), `tools/dev-environments` (`dev-environment-session` / `dev-worktree-allocator`) | Unresolved; owners INFRA and DEV |
| `no-unresolvable` | 2 | `tools/api-integration` `playwright`; `tools/verification` `pg` | Unresolved: DB-owner conditional (group README); no speculative install |
| `schemas-pure` | 1 | `packages/commerce/usage/src/schemas.ts` imports `node:crypto` (`createHash`) | Unresolved: a purity decision for the Usage owner (W6-04 touches this package); not an ordinary import correction |

No class is a mechanical fix. T02 therefore makes no source edit. Rules with zero findings: `no-undeclared`, `no-import-app`, `no-import-app-api-integration`, `no-import-tool`, `retired-identity`, `browser-no-server`, `web-peer-isolation`, `workflow-deterministic`, `testing-subpath-test-only`, `sql-free`, `db-package-leaf`, `db-subpaths`, `no-dev-dep-in-production` (after the correction).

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

**T04 observed.** One flat-config block `offscreen/no-computed-imports` (`no-restricted-syntax` `error`, both selectors); `lint:web:negatives` 174 -> 200 cases (+26: `import(x)`, `require(x)`, template `import()` refused with exactly `no-restricted-syntax` in five roots; literals and `apps/web/src/server/` clean). Control: with the block removed exactly 15 of 200 cases fail (the refusal cases). `lint:web` exit 0 with the schema glob; a planted `schemas/` file with `import(x)` makes it exit 1 (probe removed). Residual: workflow-root globs are not in `lint:web` until a workflow file exists (see TASKS T04). `eslint .` 2223 errors + 2 warnings, nothing new.

## P3 | Refusal (T05, T06)

1. Real tree: `pnpm lint:deps` exits 0 and reports zero findings for every rule at `error`; residual `warn` rules list owner and trigger.
2. Disposable copy (`rsync -a --exclude .git`, symlinks preserved): plant one violation of each rule now at `error`; `pnpm lint:deps` exits nonzero and names that rule and path. If D01-05's 256-case decision added the `jq` step, the copy shows that step failing as well.
3. No planted file in the real tree (`git status --porcelain` shows only task write paths).

**P3 observed (T05/T06, disposable 1.4 GB copy, deleted).** Real tree: `pnpm lint:deps` exits 0 with 0 errors and 70 warnings (the four residual `warn` classes). In the copy, one planted violation for each of the 13 rule names now at `error` (16 entries) made `pnpm lint:deps` exit 17, and the output named the intended rule, planted file and resolved path for all 13 (`no-undeclared`, `no-dev-dep-in-production`, `no-import-app`, `no-import-app-api-integration`, `no-import-tool`, `retired-identity`, `browser-no-server` x3 shapes, `web-peer-isolation`, `workflow-deterministic` x2, `testing-subpath-test-only`, `sql-free`, `db-package-leaf`, `db-subpaths`); several planted edges legitimately fire two rules (`sql-free` and `browser-no-server`, `no-import-app` and `no-cross-package-relative`). `pnpm -s lint:deps --output-type json | jq -e '.summary.error == 0'` failed (exit 1, 17 errors). One planted violation exits 1; the clean copy exits 0. The real tree shows no planted file.

**Dispositions of the D01-05 rule-shape gaps ([archived PROOF §P5a](../2026-12-07--mono-d01-05-dependency-rules/VERIFICATION.md#p5a--rule-shape-gaps-pinned-by-t07-open-parity-obligations-for-d01-06d01-07)).** `error` certifies exactly what each rule's fixtures prove, not more. `workflow-deterministic` at `error` refuses direct edges from workflow files (a graph pre-check; the Temporal bundler and replay own the rest) and `WD-G`, a transitive helper outside workflow files, stays a pinned expected gap. `db-package-leaf` at `error` applies to `packages/foundation/db/src/`: a test file placed there that imports another workspace is refused (conservative), and `DL-G` stays pinned; tests belong under `test/`. `SP-G` (a schema helper outside the `src/schemas` prefix) is carried to the `schemas-pure` flip, which stays `warn` for the Usage `node:crypto` finding. All three remain open parity obligations for MONO-D01-07, which compares each with the incumbent's actual semantics before retirement. ESLint refuses a static template literal `import(\`./a\`)` as a computed specifier (conservative, harmless).

## P4 | Join gate (coordinator)

`pnpm format:check`; `pnpm lint:web` and `pnpm lint:web:negatives`; `pnpm build`; `pnpm lint:deps`; `pnpm lint:deps:test`; `pnpm typecheck`; `pnpm test` with D01-04 counts; `node --test scripts/repo-tools/root-command-surface.test.mjs`.

## Receipt shape

Per task: commit, diff paths, commands with exit codes, P0/P1 tables, the final rule-severity table with residual owners, every NOT RUN item.
