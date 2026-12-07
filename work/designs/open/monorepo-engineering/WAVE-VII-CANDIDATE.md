# MONO-D01 | Wave VII selected design: workspace tooling, dependency rules and output correctness

**Standing:** Technology selected by owner (D2, 2026-12-06). **Independently defended:** one fresh-context defense at `fe2c55c88` returned DEFENDED WITH CONDITIONS (Critical 0, High 2: browser roots named nonexistent directories; undeclared workspace-import parity unproven; Mediums M1–M7); corrections applied in place and CONFIRMED by the same reviewer at `2e3082e01`, no new Critical/High. Residual Lows for D01-05–D01-07: `sql-free` target-list overlap with `schemas-pure`/`browser-no-server` (merge or state intentional), tool-to-`db-migrations` edges unchecked (as before), Story Play `./schemas` dist-path fixture when that package lands. Review was source reading only; the §7 incoming manifests were checked by the author with git, not by the reviewer. **Owner-ratified 2026-12-06 against `0b05212e5d1ebff1f022e643f665f74e2ae41801`**, including correctness-gated caching, the enforcement parity gates (27 codes, browser roots, computed-import restrictions, reporter/nonzero exit, protected entrypoints, native affected-selection cases as amended by the owner on 2026-12-07, §6.4) and the §4.3 conditional fallback: dependency-cruiser alone is not claimed to detect every undeclared workspace dependency; the native pnpm-isolation mechanism must pass the declared/undeclared production and test import fixtures, otherwise the narrowly reduced existing manifest-versus-specifier check stays until equivalent native enforcement is demonstrated. Ratification commissioned MONO-D01-04; MONO-D01-05–08 were commissioned on 2026-12-07. Construction standing: -04 to -06 source-complete on main; -08 source-complete, independently reviewed and on main as a non-final source checkpoint; -07 partly built, retirement held. Sections below state the selected design; the [construction register](../../../changes/open/monorepo-engineering/README.md) states what has landed. Qualification in §10 is outstanding.

**Source.** Repository `DenisSkulovic/offscreen-rpg`, integration `main` at `3a23a33037b8d5906a6ca857305ff316bca10c31` (tracked source inspected directly; local dirty state of other worktrees unobserved). Incoming topology read from `origin/implementation/domain-wave-v` `33affa4b5f4d6e023ab9a4e65bd0d906c5ba1eed` and `origin/implementation/wave-vi-first-playable` `84f88fd2eaf1220734f4a86d3ef94405c11b3c86` (its manifests match `664a8b6f9` except the `models` change in §7), plus their open Change packets. A1/A2/B1 remain source-complete under [owner acceptance](OWNER-ACCEPTANCE.md); B2 construction is owned by MONO-D01-04 (§5). No construction, lock, CI, manifest, release or migration edit is authorized by this document.

## 1. Owner decision D2 (2026-12-06)

| Responsibility | Selected |
|---|---|
| Workspace and dependency management | pnpm (workspaces, catalogs, `allowBuilds`, patches; unchanged) |
| Task scheduling, caching, affected selection, release pruning | Turborepo 2.10.13 (existing) |
| Dependency analysis and architectural enforcement | dependency-cruiser 18.9.0 (new, exact pin) |
| Everything else | Existing native package scripts, TypeScript, ESLint and Prettier conventions |
| Output and cache rules | Clean compilation and test-output hygiene; caching only where correctness is established (§5) |

Nx and Nx Conformance are not adopted. The selection rests on comparative evidence, not on a claim that Nx is obsolete; both are legitimate tools. Turbo fits Offscreen because its responsibility is narrower, its migration burden is lower, it runs native package scripts directly and it already carries the release packaging route. D2 sets the technology direction; it does not ratify this design or commission any Change.

## 2. Evidence behind D2

Receipts keep their own provenance and limits: [synthetic native comparison](WAVE-VII-NATIVE-PROOF.md), [real workspace receipt](WAVE-VII-REAL-PROOF.md), [lock/release receipt](WAVE-VII-LOCK-RELEASE-PROOF.md), [N-vs-T discriminator](WAVE-VII-DISCRIMINATOR-PROOF.md), [command inventory](WAVE-VII-INVENTORY.md) and [caller census](CALLER-CENSUS.tsv).

| Question | Observed (N = pnpm + Nx core + dependency-cruiser; T = pnpm + Turbo + dependency-cruiser) |
|---|---|
| Lock footprint | N +93 net package records, T +28 (re-measured on `b9ed25196`); 0 existing importer entries changed in both; API/Web production closure unchanged (519/97 snapshots) |
| Peer drift | Minimal Nx core did not reproduce the seven earlier peer-context changes; the `@nx/conformance` chain did |
| Release prune | All prunes exit 0. Pruned lock growth API/Web: N 13.7%/15.0%, T 3.8%/4.0%. N keeps Turbo for packaging |
| Deleted-test execution | The clean-output cure prevents it under both schedulers, with and without cache restore |
| Restore hygiene | Nx removed stale outputs on restore. Turbo cached restore leaves the sentinel files in local `dist/`. Turbo with build caching disabled removes them |
| Warm API closure (4 tasks) | Turbo cached 0.1 s, Nx 0.5 s, Turbo uncached 3.4 s. Single workstation samples, not benchmarks |
| Real task plans | Six executable task sets match (build 18, typecheck 29, test 38, web-fast 3, non-web-test 36, web-build 3) |
| File-level enforcement | dependency-cruiser identical under both; real Authn closure 10/10 expected diagnostics and allowances |
| Setup deviations | Nx scratch-path socket length and the insecure-directory override were sandbox setup, not Nx defects |

**What the cache evidence establishes.** The discriminator found no known consumer of the tested Authn sentinel leftovers: no workspace export map uses a wildcard, no runtime code scans `dist/`, and `.dockerignore` (and the development image ignore file) exclude `**/dist` and `**/.turbo`, while CI keeps no Turbo cache. That supports only this bounded conclusion. It does not prove every future stale artifact in every package harmless, and the runner measured sentinel presence and command output, not complete artifact-hash equality across consumers. §5 turns this into an explicit eligibility rule instead of a blanket claim.

## 3. Three separate concerns

| Concern | Owner mechanism | What it must guarantee |
|---|---|---|
| Task correctness | Package scripts (MONO-D01-04) | A fresh run of any task, with no scheduler, produces exactly the outputs and test set of current source |
| Cache correctness | `turbo.json` per-task `cache`/`outputs`/`inputs` | A restored task is indistinguishable, for every real consumer, from a fresh run; otherwise `cache: false` |
| Scheduler selection | Turbo (D2) | Dependency order, filtering, affected selection, pruning. It is not relied on to repair task or cache defects |

## 4. Dependency rules

### 4.1 Ownership and placement

- **Configuration:** one root file, `.dependency-cruiser.cjs` (the tool's conventional name and location; explicit `.cjs` because the root manifest has no `type`). MONO owns the file, its options and generic rules. Capability owners own the meaning of their protected entrypoints and restricted subpaths and change them in their own Changes; MONO reviews the rule form.
- **Command:** root script `lint:deps` = `depcruise "apps/*/{app,src,test}" "packages/*/*/{src,test}" "tools/{api-integration,db-migrations}/{src,test,scripts}" "tools/verification/{runner,resources,suites}" --config .dependency-cruiser.cjs --output-type err-long`. Graph sources are source trees only; `dist/**` is never a source, but edges are still followed into the `dist` files that `exports` resolve to, which then appear as resolved targets. No wrapper script, no custom reporter, no `--cache`. Locally it requires a prior `pnpm build`, which the root script documentation states.
- **Policy source:** rules encode only accepted law: [architecture boundaries](../../../../.agents/rules/architecture-boundaries.md) rule 2 and the `web` family law, package `exports`, and the specific existing invariants in §6.3. [packages/README](../../../../packages/README.md) states that family directories are navigation, not dependency permissions, so no family-direction matrix is encoded. architecture-boundaries L12 currently says direction is enforced by `pnpm repo:module-graph`; MONO-D01-07 must rewrite that sentence when it retires the tool (§11).
- **No registry:** rules match path conventions (`packages/<family>/<leaf>/`, `src/schemas`, `src/workflows`, `server/`, `./testing`). Rules need no per-workspace entries; the `lint:deps` globs name the tool trees explicitly, and a coverage assertion in `dependency-rules.test.mjs` fails when a source workspace is outside them. Named exceptions are the only lists.

### 4.2 Options (fixed)

| Option | Value | Reason |
|---|---|---|
| `preserveSymlinks` | `false` | pnpm workspace links resolve to real `packages/...` paths, so path rules see the real file (confirmed in the real Authn probe) |
| `enhancedResolveOptions.exportsFields` | `["exports"]` | Public surface is each `package.json` `exports`; a non-exported subpath is unresolvable |
| `enhancedResolveOptions.conditionNames` | `["import", "require", "node", "default"]` | Runtime resolution to emitted JS (`types` is skipped, so edges follow `default` into `dist`) |
| `tsConfig` | not set | No TS `paths` are honored, so aliases cannot bypass `exports`. `apps/web/tsconfig.json` L13–14 defines Next's `@/*`; no tracked file imports `@/` today. Under this config any `@/` import is unresolvable and fails `no-unresolvable`; a D01-05 fixture proves that. Adopting `@/` in Web later needs an explicit rule change, not a silent alias |
| `tsPreCompilationDeps` | `false` | Runtime graph; erased `import type` edges are not runtime reachability. Type contracts stay with `tsc` |
| `combinedDependencies` | `false` | Each file is judged against its nearest `package.json`; root devDependencies never legitimize a package import |
| `doNotFollow` | `node_modules` | Third-party closure is not certified here (§4.5) |
| `exclude` | `(^|/)(\.next|\.turbo|coverage|build)/` | Generated trees are neither sources nor followed. `dist` is deliberately not excluded, because edges must resolve into it |

Cross-package edges resolve into the dependency's emitted `dist`, so `lint:deps` requires a completed `pnpm build`. A missing `dist` makes the edge unresolvable and fails the check; it never passes silently. A D01-05 fixture proves both halves: a stale `dist`-only file that no source reaches never appears in the graph, and a source edge into an exported `dist` file is resolved and checked.

### 4.3 Rules

All rules are `forbidden` rules. Paths below use `pkg` for `(apps|tools)/[^/]+|packages/[^/]+/[^/]+`.

| Rule | From | To | Notes |
|---|---|---|---|
| `no-unresolvable` | any | `couldNotResolve` | Catches non-exported subpaths (`@offscreen/authn/src/...`), deleted packages and missing builds |
| `no-undeclared` | any | dependency types `npm-no-pkg`, `npm-unknown` | Third-party only. With `combinedDependencies: false` this is the root-hoisted undeclared import check (e.g. a package importing root `yaml` or `typescript`). It does not cover workspace packages (see below) |
| `no-dev-dep-in-production` | `src/` excluding tests | `npm-dev` | Production source imports only `dependencies` |
| `no-cross-package-relative` | `^(pkg)/` | local path not under `$1/` | Relative or absolute file imports into another workspace; use the package name |
| `no-cycle` | any | `circular` | Package and file cycles in runtime edges |
| `no-import-app` | `packages/`, `tools/`, another app | `apps/` | One exception: `tools/api-integration` to `@offscreen/api` exports `./app`, `./config` |
| `no-import-tool` | `apps/`, `packages/` | `tools/` | Runtime never reaches `tools/db-migrations` or any tool |
| `browser-no-server` | browser roots (below) | core modules; `drizzle-orm`, `pg`, `postgres`, `better-auth` server root, `@better-auth/drizzle-adapter`, `@nestjs/*`, `@temporalio/{worker,activity,client}`, `server-only`; any non-`web` workspace file outside its `src/schemas` closure; any `/server/` path | Direct edge from every browser root file. Bridges inside web packages are themselves browser roots |
| `schemas-pure` | `^packages/[^/]+/[^/]+/(dist/)?src/schemas` | direct edges from schema files to: core modules, the external server list above, `@offscreen/db`, any `/db/` path | Keeps `./schemas` subpaths (Authn now, Story Play incoming) browser-safe at the schema files; a helper outside `src/schemas` is a pinned gap (PROOF P5a) |
| `web-peer-isolation` | `^packages/web/([^/]+)/` | `^packages/web/` not `$1` and not a shared web leaf | Shared leaves: `design-system`; `document-viewer` joins when its Change creates it |
| `workflow-deterministic` | `src/workflows/` and `*.workflow.ts` | direct edges from workflow files to: core modules, `/activities/`, `@offscreen/db`, `drizzle-orm`, `pg`, provider SDKs, `@temporalio/{activity,client,worker}` | Graph pre-check only; the Temporal bundler and replay tests remain the authority |
| `testing-subpath-test-only` | non-test files | `./testing` export targets (`object-storage`, incoming `temporal-payloads`) | |
| `sql-free` | browser roots, `src/schemas` closures, `packages/commerce/entitlements/src` | direct edges from the listed roots to: `@offscreen/db`, `@offscreen/authn` root and `./db`, any `/db/` path, `drizzle-orm`, `pg`, `postgres`, `@neondatabase/serverless` | Carries `forbidden-sql-free-closure` at file level, including `@offscreen/entitlements` purity |
| `db-package-leaf` | `packages/foundation/db/src` | any workspace package except `@offscreen/config` | Carries source-import restriction; the existing `lint:deps:test` suite also checks the actual DB manifest (no workspace declarations except config as a devDependency) to preserve manifest-only parity |
| `db-subpaths` | any | `@offscreen/db/*` other than `./migrate` | Error on disallowed resolved paths; existing workspace-specific `no-unresolvable` errors on forbidden unresolved workspace specifiers; `lint:deps:test` asserts actual public export keys exactly `.` and `./migrate` |
| `retired-identity` | any | module names of retired workspaces (`@offscreen/{application,contracts,identity-persistence,story-persistence,story-engine,game,workflows,lab-interface,game-authority-protocol}` and retired DB subpaths) | Keeps the deliberate denial of retired names that `module-graph.mjs` carries today |
| restricted subpaths | per owner | e.g. `@offscreen/usage/composition` only from `story-play` and `usage` (W6-04) | One entry per accepted restriction, written by the owning Change |

**Browser roots.** `apps/web` contains only `app/`, `src/config`, `src/server` and `src/test` today, and the only `'use client'` files are `apps/web/app/error.tsx`, `packages/web/authn/src/components/sign-{in,out}-button.tsx` and `packages/web/design-system/src/components/button.tsx`. The roots are:

| Root shape | Path rule | Coverage |
|---|---|---|
| Web-family package source | `^packages/web/[^/]+/src/` excluding `/server/` | Direct edges checked per file. Every bridge inside a web package is itself a root, and `schemas-pure` covers the safe subpaths of server packages, so workspace closure is transitive |
| Next client entrypoints in the app | `'use client'` files under `apps/web/app/**` and `apps/web/src/**` | **Not covered by dependency-cruiser**, which cannot read directives. Their direct imports are covered by ESLint `offscreen-web/no-client-server-reach` and `webBackendPatterns`. Their closure through other `apps/web` modules is **not certified** by any graph rule. It relies on that direct rule, the architecture law that client components live in `packages/web/*`, and the Next build (§4.5) |

D01-05 adds one positive and one negative fixture per root shape: a web package component, a web package bridge reaching a server package root, and an `apps/web/app` `'use client'` file. The last one is asserted against the ESLint rule, not dependency-cruiser. Tests and stories files are excluded from all production rules.

**Undeclared workspace dependencies.** With `preserveSymlinks: false`, a workspace import resolves to a real path outside `node_modules`, so dependency-cruiser types it as a workspace or local edge; `npm-no-pkg` and `npm-unknown` never fire for it. No parity with `module-graph`'s `undeclared-production-import` is claimed from `no-undeclared`. The expected mechanism is pnpm isolation: a workspace package is linked only into the `node_modules` of packages that declare it, and the root manifest declares none, so an undeclared `@offscreen/*` import should be unresolvable and fail `no-unresolvable`. **Hard D01-05 precondition:** a positive fixture (declared workspace import resolves) and a negative fixture (undeclared workspace import from production source and from a test file) must show that refusal on a real pnpm install. If the negative passes resolution, the selected alternative is to retain `module-graph`'s manifest-versus-specifier undeclared check alone, reduced to that one check in its existing script. That retention would be owned by MONO, run in the `lint:deps` CI step, and removed only when a native mechanism passes the same fixtures. No new script and no new dependency would be added for it.

### 4.4 ESLint and `exports` boundaries (no duplicated rules)

| Mechanism | Owns | Does not own |
|---|---|---|
| `package.json` `exports` | The public surface; anything not exported is private | Who may import an exported subpath |
| ESLint (`eslint.config.mjs`) | Editor-time direct-import feedback already ratified in A2 (`webBackendPatterns`, `webClientServerPatterns`, `browserOnlyPaths`, design-system leaf rule, `consistent-type-imports`), React/Next/TanStack rules, the `'use client'` directive rule `offscreen-web/no-client-server-reach` (dependency-cruiser cannot read directives), and **computed import refusal**: `no-restricted-syntax` banning `import()` and `require()` with a non-literal argument in `packages/web/*/src`, in `apps/web/{app,src}` outside `src/server`, in `src/schemas/**` and in workflow roots | Transitive closure, cycles, undeclared dependencies, app/tool isolation |
| dependency-cruiser | Everything in §4.3 | Directive-level client detection, computed specifiers (it records only literal specifiers), type contracts, bundle contents |
| `pnpm lint:web:negatives` | Exact diagnostics of the production ESLint rules (A2) | Graph rules |

ESLint blocks whose `files` globs match no current or incoming workspace (`packages/game`, `packages/domain/story-interface`, `campaign-contracts`, `admin-interface`, `packages/lab-interface`, `packages/workflows`) enforce nothing and are removed in MONO-D01-06; retired names inside live patterns stay. ESLint rules that duplicate a dependency-cruiser rule on the same files stay only where they give editor feedback on direct imports; the graph rule is the admission gate.

### 4.5 Limits that stay with native tools

dependency-cruiser stops at external `node_modules`, so third-party browser closure and conditional exports are not certified by it. Next production build and emitted client chunk inspection, the server-only marker in `apps/web/src/server`, Temporal workflow bundling with Node-builtin negatives, Workflow replay (durable owner) and Activity/provider closure remain required where their owners assign them. A graph check proves no permission, determinism or secrecy.

### 4.6 CI admission and nonzero refusal

- Joins `.github/workflows/code.yml` job `code` as step "Dependency rules" running `pnpm lint:deps`, placed after `Build`. The `Build` step (L80) has no `id` today; D01-05 adds `id: build`, and the new step's condition is `${{ !cancelled() && steps.build.outcome == 'success' }}`. Results without `dist` are meaningless, and the build failure is already reported. The existing `ci_gate` covers the step through the `code` job result.
- `--output-type json` exits 0 even with violations (real receipt), so JSON is never the gate by exit status. The `err-long` reporter exits with the count of `error`-severity violations; the synthetic receipt observed exits 1 and 2 for planted negatives. A process exit code is truncated to 8 bits, so a count that is a multiple of 256 could exit 0. D01-05 proved at repository scale in a disposable copy that 73 errors exit 73, 329 exit 73 and exactly 256 exit 0 (the isolated single-violation case was not run). The CI job therefore also runs the step `Dependency rule error gate`: `pnpm -s lint:deps --output-type json > depcruise.json` then `jq -e '.summary.error == 0' depcruise.json`, two lines of workflow shell, not a wrapper script.
- Rules land as `warn` (reported, exit 0), and each moves to `error` only after its positive and negative fixtures pass and the baseline has no violations or an owner-dated resolution (§6.2).
- Fixtures run the unchanged production `.dependency-cruiser.cjs` against disposable copies, assert rule name and resolved path, and run under `node --test` in the tooling test group. No planted files in the real source tree, no custom resolver.

## 5. Output and cache policy

**Task correctness (MONO-D01-04 owns construction).** [MONO-D01-04](../../../changes/archive/2026-12/other/2026-12-06--mono-d01-04-tasks/CHANGE.md) is the single owner of clean-output construction and its task list; this design fixes only the policy it implements:

- Production compile cleans the package-owned output directory (`dist`, or the declared directory) before `tsc`, and compiles `src` only.
- Tests run either from a dedicated, cleaned test emit directory (the existing `packages/foundation/cache` pattern) or as native TypeScript on Node 24 (the existing `packages/ai/models` and incoming `temporal-payloads` pattern). No test glob reads `dist`.
- A test task no longer recompiles into `dist`. Today 13 workspace `test` scripts rerun `tsc` into `dist` (directly or through `pnpm run build`) while `turbo.json` declares `test` with `outputs: []`, and 8 run tests globbed from compiled `dist/test`. The `test` tasks therefore write undeclared outputs that dependents' builds may read concurrently. The cure removes that writer.

**Cache correctness (selected).**

| Task | Cache | Condition |
|---|---|---|
| `tsc` package `build` | on, per eligible package | Per package: clean compile; `exports` with no wildcard or directory export; no in-repo code or test scans its `dist`. A package that fails any condition sets `cache: false` in its package-level `turbo.json` (`extends: ["//"]`) |
| `@offscreen/web#build` (`.next`) | on only if proven | MONO-D01-04 proof shows outputs disjoint from `typecheck` (or the two serialized) and no local consumer of a restored `.next`; otherwise `cache: false` |
| `@offscreen/web#typecheck` (`next typegen`) | on only with declared outputs | Must declare `.next/types/**` as outputs (MONO-D01-04 selects this) or use `cache: false`; never cached with undeclared outputs |
| Other `typecheck`, unit `test` | on | Inputs include sources and tests; `.node-version` is a global dependency |
| `dev`, DB/identity integration, migrations, schema generation, operations | off / not Turbo-cached | Live or write effects |

**Order.** Build-cache eligibility depends on the task cure. Today the condition "no test scans `dist`" is false for the eight packages whose tests glob `dist/test`, so the current state is already defective: a cached `build` restore can leave a deleted compiled test that a later `test` run executes. The eligibility rule takes effect for a package only when MONO-D01-04 has removed its `dist` test glob and duplicated compile. Until then the existing configuration stays as it is, as known debt owned by D01-04. Tightening caching on the current shape is not an interim fix.

No custom cache engine, cleanup wrapper or bespoke scheduler; no remote cache. Restored stale files outside the export surface are a known, bounded imperfection of Turbo's overlay restore, accepted under the eligibility condition above. The condition is promoted to the [engineering tour](../../../../ENGINEERING.md#selected-monorepo-engineering-direction) at ratification.

**Required proof (MONO-D01-04, repeated in later Changes only where they touch tasks).** Fresh clean build; delete and rename of a source and a test file; cold and warm runs with exact output-file lists and executed test inventories; concurrent build of dependents with no shared writer; a cached restore followed by every real consumer (`exports` resolution, dependents' `tsc`, `lint:deps`); and `cache: false` behavior for each task where it is chosen.

## 6. Existing bespoke callers and cutover

### 6.1 Disposition per tool (anchors at `3a23a3303`)

| Tool | Size | Actual callers | Decision | Retirement trigger |
|---|---:|---|---|---|
| `scripts/repo-tools/module-graph.mjs`, `module-graph-core.mjs`, `module-graph.test.mjs` | 1,593 + 194 lines | Root `repo:module-graph(:test)`. Not in any workflow. Docs: architecture-boundaries L12, L136; code-quality L152; REPOSITORY-STRUCTURE L116, L123; `scripts/repo-tools/README.md` L3, L29–31; verification-programmes L100. Open packets: W6-04 T06 (adds `RESTRICTED_SUBPATH_IMPORTERS`), WVW-07 G01, W6-05 proof | **Replace** with dependency-cruiser | Every live invariant (§6.3) has an `error` rule with fixtures; docs and open packet references migrated with their custodians |
| `scripts/repo-tools/host-domain-imports.mjs` + test | 113 lines | Root aliases; `module-graph.mjs` L20 imports `stripComments` | **Retire** (guards `apps/game-authority/src`, which no longer exists) | Same Change as module-graph |
| `scripts/repo-tools/affected-check.mjs` + test | 725 lines | Root `repo:affected`. Not in any workflow. Docs: ENGINEERING L96–102, deployment-and-compatibility L55, architecture-boundaries L111, `scripts/repo-tools/README.md` L33. Imports `isDocsPath` from `ci-change-scope.mjs` | **Replace** with native `turbo run <tasks> --affected` (`TURBO_SCM_BASE`/`TURBO_SCM_HEAD`), `--dry=json` and `turbo ls --affected` for plans; no root alias | C05 (§6.4); docs migrated. MONO-D01-04 edits it only as far as its task renames require |
| `scripts/repo-tools/ci-change-scope.mjs` + test | 239 lines | `code.yml` job `scope` | **Keep.** It selects CI lanes (docs-only, code, integration) from non-workspace paths, which Turbo does not model | None; INFRA updates its stale infrastructure prefixes with B1/B2 |
| `scripts/repo-tools/changed-code-quality.mjs` + test | 93 lines | Root alias only | Out of this cutover (repo-health/code-quality owner) | Owner's own Change |
| `infra/images/common/workspace-graph.mjs` | 231 lines | Development image sync plan, release-acceptance content bootstrap | Out of scope; INFRA-owned image closure | INFRA retirement of those routes |
| `change-branch-guard`, `change-lifecycle`, wiki tools | | Git lifecycle, owner analytics, WIKI | **Keep** | No replacement exists |

CI today runs neither `module-graph` nor `affected-check`; the root `lint` is also not a CI gate. The live enforcement in CI is ESLint `lint:web` plus `lint:web:negatives`. `lint:deps` is the first CI graph gate.

### 6.2 Known baseline violations

The Turbo boundaries probe reported 28 diagnostics in `tools/api-integration` (18: relative imports, undeclared `pg`/`playwright`) and `tools/verification` (10). Equivalent dependency-cruiser findings are expected. Resolution belongs to their owners: D08 native scripts are an INFRA retirement candidate, so the outcome may be retirement rather than an exception. A rule with unresolved violations stays `warn`; no blanket exclusion.

### 6.3 `module-graph` parity table (MONO-D01-07)

Every result code in `scripts/repo-tools/module-graph.mjs` at `3a23a3303` has one row. MONO-D01-07 closes only when each "carry" row has a positive and a negative fixture against the production config.

| Code (line) | Live meaning today | Disposition |
|---|---|---|
| `undeclared-production-import` (L1059) | Workspace import missing from the importer's manifest | Carry: `no-unresolvable` through pnpm isolation, or the named retained check (§4.3, H2 precondition) |
| `undeclared-test-import` (L1064, non-failing) | Same, for test files | Carry with the same mechanism; a dependency-cruiser rule on test files is `warn` until the baseline is clean |
| `unknown-workspace-package` (L960) | `@offscreen/*` specifier that names no workspace | Carry: `no-unresolvable` |
| `unknown-export-subpath` (L1015) | Subpath not in the target's `exports` | Carry: `no-unresolvable` via `exportsFields` |
| `unresolved-relative` (L1084) | Relative import that resolves to no file | Carry: `no-unresolvable` |
| `parse-failed` (L264) | Source the parser could not read | Carry: a dependency-cruiser parse error fails the run; fixture with an unparsable file |
| `package-dependency-cycle` (L325), `package-source-cycle` (L339) | Manifest and source cycles between packages | Carry: `no-cycle` over runtime edges (manifest-only cycles also surface as `pnpm` cycle warnings) |
| `package-type-only-cycle` (L368), `domain-type-only-cycle` (L374) | Cycles through `import type` only | Drop. `tsPreCompilationDeps: false` erases type-only edges, and they create no runtime cycle |
| `domain-runtime-cycle` (L362) | Runtime cycle inside one package | Carry: `no-cycle` |
| `forbidden-db-workspace-dependency` (L736), `forbidden-db-domain-source-import` (L987) | `@offscreen/db` depends only on `@offscreen/config` as a devDependency | Carry: `db-package-leaf` plus actual manifest assertion in `lint:deps:test` |
| `forbidden-db-export-subpath` (L761), `forbidden-retired-db-import` (L969) | DB exports only `.` and `./migrate`; retired DB subpaths denied | Carry: existing `no-unresolvable` and `db-subpaths` hard refusal plus manifest export-key assertion in `lint:deps:test` |
| `forbidden-migration-tool-runtime-closure` (L892) | No runtime closure reaches `@offscreen/db-migrations` | Carry: `no-import-tool` |
| `forbidden-sql-free-closure` (L874) | Package-level SQL-free closure from `@offscreen/web`, `@offscreen/workflows` and interface leaves including `@offscreen/entitlements` (L83–95) | Carry at file level: `sql-free`, `browser-no-server`, `schemas-pure`. This removes the package-level false positive `@offscreen/web → @offscreen/authn → drizzle-orm` (verification-programmes L100) |
| `forbidden-persistence-leaf-dependency` (L785), `forbidden-persistence-leaf-source-import` (L824) | Allowed dependencies of `identity-persistence` and `story-persistence`, which no longer exist | Drop the rule; names carried by `retired-identity` |
| `forbidden-production-application-import` (L940) | No import of `@offscreen/application` (retired) | `retired-identity` |
| `forbidden-retired-contracts-dependency` (L244), `forbidden-retired-contracts-import` (L952) | No `@offscreen/contracts` (retired) | `retired-identity` |
| `forbidden-private-authority-protocol` (L1027) | `@offscreen/game-authority-protocol` only from named hosts (retired) | `retired-identity` |
| `forbidden-pure-to-application` (L1038) | Interface leaves must not import `story-engine` or `lab-support` (retired) | `retired-identity`; live purity of `@offscreen/entitlements` is carried by `sql-free` |
| `forbidden-engine-to-lab` (L1052), `forbidden-authority-writer-import` (L1132), `authority-writer-debt` (L1128) | `story-engine` internals (retired) | Drop; `story-engine` named in `retired-identity` |

### 6.4 Affected selection (C05)

Owner decision 2026-12-07: accept native Turbo Git-selection semantics and retire the bespoke conservative fallback. Native affected selection is a local optimization, not an acceptance gate, and it is not required to reproduce the retired tool's path classification.

Guaranteed and observed per case: a package change selects it and its dependents and leaves unrelated leaves unselected; uncommitted and untracked changes are included; lockfile changes select the affected packages; a missing or shallow base selects everything; the global inputs in `turbo.json` `globalDependencies` (toolchain pin, registry configuration, workspace and catalog file, root and shared TypeScript configuration, dependency patches) select and re-hash every task. The list is a short set of toolchain files, not a reproduction of path classification.

Not guaranteed: divergent history, a rewound base, paths that no workspace or global input covers, a workspace with no matching task, and a deleted or renamed workspace manifest can give an incomplete or empty plan. Full commands and the explicit checks that apply are required whenever selection cannot establish sufficient scope. An empty affected plan is never acceptance evidence. CI lane selection and mandatory checks do not use affected selection.

### 6.5 Shared root command and verification ownership

MONO owns the root command interface and policy: the `scripts` block of root `package.json`, `scripts/repo-tools/root-command-surface.test.mjs` (`REQUIRED_ROOT_KEYS` L16, `FORBIDDEN_ROOT_KEYS` L41), the structure of `code.yml` jobs and `ci-change-scope.mjs`. INFRA and DEV own the semantics of `infra:*`, `stack:*`, `dev:*`, `verify`/`infra:verify`, `workload:check` and the lab-manifest and DXK05 checks. INFRA B1 (planned in `infra-operational-ownership`, ratified D1) removes `infra:up` and `infra:plan` and moves them to `FORBIDDEN_ROOT_KEYS`; INFRA writes the `verify.mjs`, `verify.test.mjs` and `CAPABILITIES.md` selector edits (their semantics are INFRA's); MONO holds shared custody of those files only to serialize them with other root-surface work, as accepted in INFRA E2 §13, and adds no selector of its own. INFRA B1 and MONO-D01-04 both edit `package.json`, the root command test and possibly `code.yml`: they land serially through the one root custodian in either order, the later one refreshing on the landed tip. MONO-D01-05 follows both.

### 6.6 Cutover order and custody

1. One exclusive custodian for root `package.json`, `pnpm-lock.yaml`, `turbo.json`, `.dependency-cruiser.cjs` and `code.yml` at a time.
2. MONO-D01-05 is the only lock change: `dependency-cruiser@18.9.0` as an exact root devDependency, added by manifest pin and `pnpm install --lockfile-only --ignore-scripts` (`pnpm add` rewrites unrelated Better Auth/Zod peer contexts), 28 package records measured on main `b9ed25196` with 0 existing importer entries changed. The one owner-authorized existing-resolution change is `@typescript-eslint/eslint-plugin@8.70.0` resolving `ignore@7.0.17` instead of `ignore@7.0.9` (both already locked). Any other change to existing resolution stops the Change.
3. Rules land `warn`, then `error` only after parity and negative fixtures (§4.6).
4. `module-graph` and `affected-check` are retired only after their section's cases pass (§6.3, §6.4), in the same Change that migrates their callers. No intermediate parallel lane beyond that window.
5. **Restricted-subpath entries (W6-04 T06).** Whoever holds root-file custody when W6-04 T06 lands writes its `@offscreen/usage/composition` restriction. If `.dependency-cruiser.cjs` exists by then, the entry goes there. Otherwise the entry stays in `module-graph.mjs` (`RESTRICTED_SUBPATH_IMPORTERS`), and MONO-D01-07 must carry every such entry into the config with a fixture before deleting the script. The D01-07 stop condition is "no restriction present in `module-graph.mjs` is absent from the config".
6. No other dependency, version, catalog, override or patch change.

## 7. Projected incoming topology

No package is pre-created. Rules classify incoming workspaces by path convention when they land.

| Incoming (source) | Path / exports | How the rules apply |
|---|---|---|
| `@offscreen/stories` (Wave V branch) | `packages/domain/stories`; `.`, `./db`; deps db, document-collections, storyteller | Generic rules; `db-migrations` gains it as a dependency (tool, allowed) |
| Wave V edges | document-collections → text-versioning; text-versioning drops object-storage | Cycle and declared-import rules |
| `@offscreen/temporal-payloads` (Wave VI branch) | `packages/foundation/temporal-payloads`; `.`, `./testing`; deps object-storage, `@temporalio/{common,proto}`; `test` = `pnpm run build && node --test test/unit/*.test.ts` | `testing-subpath-test-only`. Its tests already run as native TypeScript; its leading `pnpm run build` is the duplicated compile that the D01-04 policy removes when the package lands |
| `@offscreen/story-play` (WVW-07, W6-03..10 packets) | `packages/domain/story-play`; `./admission`, `./reads`, `./progress`, `./schemas`, `./workflows`, `./worker`, `./inspection` | `schemas-pure` on `./schemas`; `workflow-deterministic` on `src/workflows`; Activities under `src/activities` |
| `@offscreen/usage/composition` (W6-04) | subpath of usage | Restricted-subpath rule: only story-play and usage. W6-04 writes it to `.dependency-cruiser.cjs` if that file exists when it lands; otherwise MONO-D01-07 migrates its `module-graph` entry |
| `@offscreen/models/execution` (Wave VI branch tip, W6-05) | `exports` gains `./execution` (`dist/execution`); `ai` and `@openrouter/ai-sdk-provider` move to `dependencies` | Generic rules; `no-dev-dep-in-production` confirms the move |
| `tools/storyteller-publish` (W6-02) | tool | `no-import-tool` |
| `stories-web`, `story-play-web`, `library-web`, `story-workbench-web`, `document-viewer` (W6-09, W6-10, W6-10b) | `packages/web/*` | Browser roots; `story-play-web` `server/**` excluded from roots and importable only by `apps/web` server code; `document-viewer` added as a shared web leaf by its Change |
| `apps/worker` activation, API edges (W6-07, W6-08) | apps | `no-import-app`; may consume exported `./worker` and `./admission` |

## 8. Construction sequence

| Change | Outcome | Proof / stop |
|---|---|---|
| **MONO-D01-04** (first) | Clean outputs and native task normalization per §5 ([packet](../../../changes/archive/2026-12/other/2026-12-06--mono-d01-04-tasks/CHANGE.md)) | §5 required proof; stop on any stale output or test-inventory mismatch |
| MONO-D01-05 | Add dependency-cruiser, `.dependency-cruiser.cjs` with all §4.3 rules at `warn`, root `lint:deps`, `id: build` and the CI step, fixture tests | Lock delta limited to the tool and its closure plus the one owner-authorized `ignore` edge. Fixture positives and negatives with rule name and resolved path, including one per browser-root shape, the `@/` alias, `dist` source exclusion and the **undeclared workspace dependency precondition** (§4.3). Repository-scale nonzero exit with 1 and with 256 violations in a disposable copy. Stop on any other change to existing resolution, or if the undeclared-workspace negative is not refused (then apply the named retained check) |
| MONO-D01-06 | Resolve baseline violations with owners; ESLint computed-import refusal and dead-glob removal; flip rules to `error` | Zero `error` violations on main; `lint:web:negatives` still exact; CI step refuses a fixture violation; stop if a violation needs an unapproved exception |
| MONO-D01-07 | Retire `module-graph` family and `host-domain-imports`; migrate docs (including the required architecture-boundaries L12 rewrite) and open packet references | Every carry row of the §6.3 table has fixtures; every restricted-subpath entry is carried (§6.6); no remaining executable caller |
| MONO-D01-08 | Replace `affected-check` with native Turbo affected; `globalDependencies`; retire it and `repo:affected` | §6.4 cases; docs migrated |
| Later, per owner | Command-surface consolidation from the [inventory](WAVE-VII-INVENTORY.md) (tooling test grouping, wiki aliases, operational aliases) | Each owner's agreement; no recovery loss |

D01-05 and later follow INFRA B1 on the shared root files (§6.5). D01-07 and D01-08 are independent of each other after D01-06.

## 9. Raised, not adopted (simplification authority)

| ID | Issue | Proposal | Benefit | Lost or changed | Affected scope |
|---|---|---|---|---|---|
| S1 | `repo:affected` wraps native selection in 725 lines with its own fallback rules | Use Turbo's native `--affected` with no root alias | One mechanism, less code | Selection semantics are Turbo's, including incomplete or empty plans in the §6.4 cases (owner-approved 2026-12-07); one root command disappears | D01-08; ENGINEERING, deployment docs |
| S2 | `offscreen-web/no-client-server-reach` is local ESLint code | Retire it once all client components live in `packages/web/*` (as the architecture law intends) and the path rules cover them | Removes bespoke lint plugin | Directive-based check for any client module left in `apps/web` | Later, after Web packages absorb client code |
| S3 | `infra/images/common/workspace-graph.mjs` reimplements workspace closure | INFRA evaluates `turbo prune` / pnpm filtering when it retires the development image and release-acceptance routes | Removes a third graph | None if parity holds | INFRA |
| S4 | CI runs the full code lane on every code change | Keep full; adopt Turbo affected in CI only if measured CI time warrants it | Simplicity now | None | None now |

## 10. Qualification still outstanding (not PASS)

Frozen pruned API/Web installs with the new lock (earlier attempts stopped at registry supply-chain metadata timeouts); image builds and content checks; non-root runtime; API migration CLI and journal closure; full CI on the changed workflow; actual policy integration of every §4.3 rule on main; third-party browser closure and Next client chunks; Workflow replay and Activity closure under the durable owner. These are acceptance gates of the Changes above, not results of the experiments.

**Current-revision full verification (MONO joint acceptance).** On the revision proposed for acceptance, run `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm format:check`, `pnpm lint:deps`, `pnpm lint:deps:test` and full CI. MONO-D01-08's P4 is not waived. Last observed: typecheck 34/34 and `test --continue` failing only `content-packages` (also on its base), both before the later main refreshes; `format:check` NOT RUN, with repository format debt known from MONO-D01-04; CI NOT RUN. No current full-test success is claimed ([receipt](../../../changes/archive/2026-12/other/2026-12-07--mono-d01-08-native-affected/PROOF.md#observed-p2p4)).

## 11. Durable owners after ratification

The selected direction is promoted to the [engineering tour](../../../../ENGINEERING.md#selected-monorepo-engineering-direction) and the [dependency rule](../../../../.agents/rules/code-quality.md#dependencies). Enforcement references in [architecture boundaries](../../../../.agents/rules/architecture-boundaries.md) (L12, L111, L136), [repository structure](../../../../REPOSITORY-STRUCTURE.md) (L116, L123) and [code quality](../../../../.agents/rules/code-quality.md) (L152) move from `module-graph` to `lint:deps` in MONO-D01-07. Rewriting L12 is a required consequence of the retirement, not an option. L12 says family direction is "owned by packages/README and enforced by lint and `pnpm repo:module-graph`", while packages/README says family directories are not dependency permissions. The rewritten sentence states the laws `lint:deps` actually enforces (§4.3) and encodes no family-direction matrix, because none is accepted. architecture-boundaries L111 already misstates current state ("no `web/*` package exists") and is corrected in the same Change.
