# MONO-D01-05 | Task queue

- **Base:** `586d07efc8428a6e0b58a1b0799eb0fd2e11bc00`. Recheck the latest target before T01. Predecessors are joined. A difference already recorded in SOURCE-MAP is not a stop.
- **State:** Done at source scope, 2026-12-07 (commissioned 2026-12-07). T02 may add the exact manifest pin and run `pnpm install --lockfile-only --ignore-scripts` and nothing else. Recheck the refreshed target before T01.
- **Contract:** [CHANGE](ISSUE.md); anchors and gaps in [SOURCE-MAP](SOURCE-MAP.md); design [§4](../2026-12-10--mono-d01-monorepo-engineering/WAVE-VII-CANDIDATE.md#4-dependency-rules).
- **Shared path lock:** the coordinator holds root `package.json`, `pnpm-lock.yaml`, `code.yml` and `root-command-surface.test.mjs` for the whole Change.
- **Order:** T01 → T02 → T03 → T04 → T05 → T06 → T07 → T07a → T08, serial, one coordinator.

**Common rules for every card:**

- Work in the linked Change worktree only; temporary workspaces live in `$(mktemp -d)` and are deleted by the test that made them.
- Every rule is severity `warn`. Never write `error`, never add `exclude`/`doNotFollow` entries beyond §4.2, never add a wrapper script or reporter.
- Do not touch `module-graph*`, `host-domain-imports*`, `affected-check*`, `eslint.config.mjs`, `turbo.json` or any package manifest other than the root.
- Proof IDs refer to [PROOF](VERIFICATION.md). Stop when an anchor differs from SOURCE-MAP.

## T01 | Preflight and coverage census | DONE
DEPTH=PATCH (no writes)

**Requires:** D01-04 and INFRA B1a/B1b joined; owner commission naming the install authorization.

**Steps:**
1. Record target HEAD, `git status` clean, `node -v`, `pnpm -v`, `pnpm exec turbo --version`.
2. `pnpm install --frozen-lockfile` and `pnpm build` (dist is required by the graph).
3. P0: list every workspace directory (`pnpm -r ls --depth -1 --json`) against the corrected source-tree command; record any workspace whose tree no glob names.
4. P0: capture `node scripts/repo-tools/module-graph.mjs --json` summary counts by code as the existing-enforcement reference (it exits 1 on main today; record, do not fix).

**Stop:** a workspace tree is uncovered other than `tools/dev-environments` and, when present, the named `tools/storyteller-publish` extension; D01-04 or INFRA B1a/B1b is no longer in the target.

**Receipt:** P0 tables.

## T02 | Admit dependency-cruiser | DONE
DEPTH=PATCH

**Requires:** T01; explicit install authorization in the commission.

**May write:** root `package.json` (`devDependencies` only), `pnpm-lock.yaml`.

**Steps:**
1. Add `"dependency-cruiser": "18.9.0"` to root `devDependencies` (alphabetical position), then `pnpm install --lockfile-only --ignore-scripts`. No `pnpm add`, override, manual lock edit, other flag or script enabling.
2. `git diff --stat`: exactly two files. Check the lock diff with P1: root importer gains the one devDependency; every other importer entry is byte-identical; no existing package, snapshot or peer-context line changes except the one authorized edge (`@typescript-eslint/eslint-plugin@8.70.0` `ignore` `7.0.9`→`7.0.17`, with removal of the unreferenced `ignore@7.0.9` record); 28 new package records.
3. `pnpm install --frozen-lockfile` passes, then `pnpm exec depcruise --version` prints `18.9.0`.
4. Run `pnpm lint` and `pnpm lint:quality` and compare normalized output with the base worktree (the base already fails; the output must be identical), plus `pnpm lint:web:negatives`.

**Stop:**
- Any existing importer, package, snapshot or peer-context line changes beyond the one authorized `ignore` edge.
- Better Auth, Zod or any production dependency closure changes.
- The record delta is not near 28 (re-measure and report; do not continue on a large closure).
- pnpm reports ignored build scripts or asks for an `allowBuilds` entry.
- The install needs authorization the commission lacks.

**Receipt:** diff; P1 lock-delta table; install exit codes.

## T03 | Options, resolution and ownership rules, root scripts | DONE
DEPTH=PATCH

**Requires:** T02.

**May write:** new `.dependency-cruiser.cjs`; root `package.json` (`scripts` only); `scripts/repo-tools/root-command-surface.test.mjs` (`REQUIRED_ROOT_KEYS`).

**Read:** design §4.2 and §4.3; SOURCE-MAP §Source trees.

**Steps:**
1. Create the config as CommonJS with the §4.2 options exactly: `preserveSymlinks false`, `enhancedResolveOptions {exportsFields ["exports"], conditionNames ["import","require","node","default"]}`, no `tsConfig`, `tsPreCompilationDeps false`, `combinedDependencies false`, `doNotFollow {path "node_modules"}`, `exclude {path "(^|/)(\\.next|\\.turbo|coverage|build)/"}`. A header comment states: graph needs a prior `pnpm build`; the `@/` alias is deliberately unresolvable.
2. Define shared path fragments once: `pkg = (apps|tools)/[^/]+|packages/[^/]+/[^/]+`; test files `(^|/)tests?/|\\.(test|spec|stories)\\.[cm]?[jt]sx?$`; production source `^(pkg)/(src|app)/` excluding test files.
3. Add rules, all `warn`: `no-unresolvable`, `no-undeclared`, `no-dev-dep-in-production`, `no-cross-package-relative`, `no-cycle`, `no-import-app` (forbids any workspace importing `apps/` outside its own tree, with `tools/api-integration` excluded as a source) plus `no-import-app-api-integration` (forbids `tools/api-integration` importing `apps/` except the resolved `apps/api/dist/src/app.js` and `apps/api/dist/src/config/env.schema.js`; one rule cannot express source-specific allowed targets, so the exception is two rules and fixtures assert both names), `no-import-tool` (apps and packages to `tools/`), `retired-identity` (names in design §4.3 plus retired DB subpaths from `module-graph.mjs` `RETIRED_DB_EXPORT_SUBPATHS`).
4. Root scripts: `lint:deps` = the corrected command of SOURCE-MAP §Source trees with `--output-type err-long`; `lint:deps:test` = `node --test scripts/repo-tools/dependency-rules.test.mjs`. Add `lint:deps` to `REQUIRED_ROOT_KEYS`.

**Test:** `node --test scripts/repo-tools/root-command-surface.test.mjs`; `pnpm lint:deps` runs, prints its findings and exits 0 (all `warn`). Record the finding counts per rule (the D01-06 baseline input).

**Negative:** none yet (T06).

**Stop:** a rule cannot be expressed without a wrapper, a registry of packages or a path exclusion; the run exits nonzero with only `warn` rules; depcruise fails to parse a tracked source file (record the file; do not exclude it).

**Receipt:** diff; per-rule finding counts; exit code.

## T04 | Boundary, purity and protected-entrypoint rules | DONE
DEPTH=PATCH

**Requires:** T03.

**May write:** `.dependency-cruiser.cjs`.

**Read:** design §4.3 rows `browser-no-server` through restricted subpaths; SOURCE-MAP anchors for exports.

**Steps:** add, all `warn`: `browser-no-server`, `schemas-pure` (from `^packages/[^/]+/[^/]+/(dist/)?src/schemas` so both the file `schemas.js` and a `schemas/` directory match), `web-peer-isolation` (shared leaf `design-system`), `workflow-deterministic`, `testing-subpath-test-only` (targets `packages/foundation/object-storage/dist/testing.js`), `sql-free`, `db-package-leaf`, `db-subpaths`, and one commented empty section for restricted subpaths.
- Browser roots: web-family source `^packages/web/[^/]+/src/` excluding `/server/`. Document in a comment that `'use client'` files under `apps/web` are not graph roots and are covered by ESLint (`offscreen-web/no-client-server-reach`, `webBackendPatterns`).
- State in comments: (a) `sql-free` overlaps the target lists of `browser-no-server` and `schemas-pure` on purpose, because each rule carries a distinct legacy code and entitlements purity is not a browser root; (b) edges from tools to `@offscreen/db-migrations` are unchecked, as with `module-graph` today.

**Test:** `pnpm lint:deps` exits 0; record counts per rule.

**Stop:** a rule needs a list of workspace names other than the named shared leaves and exceptions; any rule needs `error` to be testable.

**Receipt:** diff; counts.

## T05 | Fixture harness and the undeclared-import gate G-ISO | DONE
DEPTH=PATCH

**Requires:** T04.

**May write:** new `scripts/repo-tools/dependency-rules.test.mjs`; new `scripts/repo-tools/dependency-rules-fixtures/**` (stub packages and workspace seeds).

**Steps:**
1. Harness: per test, create a temp pnpm workspace whose paths mirror the repository (`packages/<family>/<leaf>/`, `apps/*`, `tools/*`), copy the unchanged production `.dependency-cruiser.cjs`, write package manifests (workspace deps via `workspace:*`; third-party stand-ins as local `file:` stubs from the fixtures directory so no registry is used), run `pnpm install --offline --no-frozen-lockfile --ignore-scripts` in it, then run the repository's `depcruise` binary with `--output-type json` and parse `summary.violations`. Assertions name the rule and the resolved `to` path. Tear down the temp directory.
2. G-ISO fixtures (production source and test file, real pnpm layout):
   - P: package declares `@offscreen/x` in `dependencies`; production import resolves, no violation.
   - N1: production source imports an undeclared workspace package: refused (`no-unresolvable`), resolved path recorded.
   - N2: a test file does the same: refused.
   - N3: production source imports a workspace listed only in `devDependencies`, and again in `optionalDependencies`: refused or not, recorded.
   - N4: `peerDependencies` import resolves (parity: peer is accepted today).
3. Record G-ISO in the receipt: PASS only if P and N4 resolve and N1, N2, N3 are all refused with a rule name and path. Otherwise FAIL.

**Test:** `pnpm lint:deps:test` runs the G-ISO group and reports the result.

**Stop:** `pnpm install --offline` in the temp workspace needs the registry; the harness needs a custom resolver or wrapper; the suite takes longer than a minute for G-ISO (report; reduce stubs).

**Branching rule:** G-ISO FAIL does not stop this Change. Record the failing cases, keep the fixture group asserting the actual observed behavior as a named expected gap (so a later native fix flips it), and continue. The CHANGE and D01-07 name Branch B.

**Receipt:** G-ISO table (case, observed result, rule, resolved path); PASS/FAIL.

## T06 | Rule fixtures: resolution, declaration, cycles, ownership | DONE
DEPTH=PATCH

**Requires:** T05.

**May write:** `scripts/repo-tools/dependency-rules.test.mjs`, fixtures directory.

**Steps:** one positive and one negative per rule, each asserting rule name and resolved path:
- `no-unresolvable`: non-exported subpath (`@offscreen/x/src/y`), missing `dist` (workspace not built), `@/` alias import in `apps/web`.
- `no-undeclared`: third-party import not in the nearest manifest; root-hoisted `yaml`/`typescript` import from a package.
- `no-dev-dep-in-production`: devDependency third-party import in production source refused; same import in a test file allowed.
- `no-cross-package-relative`; `no-import-app` including the single `tools/api-integration` exception; `no-import-tool`; `retired-identity`.
- `no-cycle`: file cycle; and a **cross-package cycle through distinct files** (A source imports B, B imports A through another export). If the file rule misses it, set the rule to `scope: "folder"` (or add a second rule with the same name) and prove it; if neither detects it, stop and report: the `package-source-cycle` carry row cannot close.
- `dist` semantics (design §4.2): a stale `dist`-only file no source reaches never appears in the graph; a source edge into an exported `dist` file is resolved and checked.
- parse failure: an unparsable source file makes the run fail nonzero (this is the carry row for `parse-failed`). If depcruise only warns, record it; D01-07 cannot close that row.
- fail-closed operational cases: a glob naming a missing tree and a malformed `package.json` both exit nonzero.

**Test:** `pnpm lint:deps:test` passes.

**Negative:** every negative above fails if its rule is removed from the config copy (one control run proving the assertion is discriminating).

**Stop:** a fixture needs a planted file in the real source tree.

**Receipt:** case table with rule, resolved path, exit status.

## T07 | Rule fixtures: browser roots, purity, protected entrypoints; ESLint root case | DONE
DEPTH=PATCH

**Requires:** T06.

**May write:** `scripts/repo-tools/dependency-rules.test.mjs`, fixtures directory, `scripts/repo-tools/web-lint-negatives.mjs` (one added case group).

**Steps:**
1. Browser roots, one positive and one negative per shape:
   - web package component (`packages/web/<x>/src/...`) importing a server package root or `server-only`: refused by `browser-no-server`; `./schemas` import allowed.
   - web package bridge reaching a server package root through an intermediate file: refused (bridge is itself a root).
   - `apps/web/app` `'use client'` file: dependency-cruiser does not cover it. Add to `web-lint-negatives.mjs` cases for `apps/web/app/lint-fixture-<n>.tsx` with a `'use client'` directive importing `node:fs` (expect only `offscreen-web/no-client-server-reach`) and `@offscreen/authn` root (expect the native restriction and the guard); confirm the exact observed rule IDs equal these before committing, and keep the validator's exact-set semantics.
2. `schemas-pure`: schema subpath safe, and one reaching `@offscreen/db` or `drizzle-orm` refused; fixture both emitted shapes (`dist/src/schemas.js` file and `dist/src/schemas/index.js` directory) so the future Story Play `./schemas` layout is proven here.
3. `web-peer-isolation`, `workflow-deterministic`, `testing-subpath-test-only`, `sql-free` (browser root, schema closure and `packages/commerce/entitlements/src`), `db-package-leaf`, `db-subpaths`; for the intentional `sql-free` overlap assert each rule name independently.
4. Computed specifiers (`import(x)`, `require(x)`) are recorded as not seen by dependency-cruiser (a fixture documents the miss; D01-06's ESLint rule refuses them). Literal dynamic `import('...')` and `require('...')` are followed.
5. Tests and stories files are excluded from all production rules (positive).

**Test:** `pnpm lint:deps:test`; `pnpm lint:web:negatives`.

**Negative:** the control run of T06 repeated for the new rules.

**Stop:** an ESLint case needs a rule change (that is D01-06, not this card).

**Receipt:** case table; `lint:web:negatives` case count before and after.

## T07a | Coverage assertion and retired-identity correction | DONE
DEPTH=PATCH

**Requires:** T07.

**May write:** `.dependency-cruiser.cjs` (`retired-identity` only), `scripts/repo-tools/dependency-rules.test.mjs`, fixtures directory.

**Steps:**
1. `retired-identity`: add the resolved-directory alternative `^packages/[^/]+/(<retired workspace names>)/` to the rule's `path` (verified to refuse a returned workspace whose directory name matches). Flip the T06 `RI-G` expected-gap fixture to a refusal asserting the rule name and resolved path; keep the specifier and retired-db-subpath cases.
2. Coverage assertion in `dependency-rules.test.mjs` (owner-approved residual): take the authoritative workspace list from `pnpm -r ls --depth -1 --json`, take the analysis inputs from the `lint:deps` command's globs, and fail when a workspace that contains tracked `.ts/.tsx/.js/.mjs/.cjs` production or test source is not matched by any glob. A legitimate source-free workspace (config only, no tracked source) passes. No workspace registry file, no duplicated path catalogue. Prove with fixtures: an omitted source workspace fails; a source-free workspace passes; the real repository passes.

**Test:** `pnpm lint:deps:test`; `pnpm lint:deps` still exits 0.

**Stop:** the assertion needs a hand-maintained list of workspaces.

**Receipt:** diff; fixture results; real-repo coverage result.

## T08 | CI admission, repository-scale refusal and instructions | DONE (source; CI NOT RUN)
DEPTH=PATCH

**Requires:** T07.

**May write:** `.github/workflows/code.yml` (job `code`), `ENGINEERING.md` (the Local commands paragraph, one in-place sentence), `REPOSITORY-STRUCTURE.md` (command list: add `pnpm lint:deps` beside the existing graph line; no other edit).

**Steps:**
1. Add `id: build` to the `Build` step. After it add `Dependency rules` (`pnpm lint:deps`) and `Dependency rule fixtures` (`pnpm lint:deps:test`), each with `if: ${{ !cancelled() && steps.build.outcome == 'success' }}`.
2. P3: repository-scale refusal in a disposable copy (`rsync -a --exclude .git ./ "$tmp"/`, symlinks preserved) with every rule changed to `error` in the copy only: one violation exits nonzero; exactly 256 distinct violations (generated planted files in the copy) are run and the exit code recorded. If it is 0, add the `jq -e '.summary.error == 0'` step to the CI job (JSON to a file, two lines of shell) and record the decision; otherwise record that no jq step is needed.
3. Instructions: say that `pnpm lint:deps` needs a prior `pnpm build`, that every rule is currently `warn`, and that dependency-cruiser does not read `'use client'` directives (ESLint does).

**Test:** `git diff` of `code.yml` shows only the named steps; `actionlint` is not available, so validate the YAML with `node -e` YAML parse using the root `yaml` dependency; run P2/P3.

**Stop:** the 256-case exit cannot be produced in the disposable copy; any real-tree planted file remains.

**Receipt:** diff; P3 table; G-ISO result restated; list of NOT RUN items.
