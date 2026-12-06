# MONO-D01 | Wave VII engineering renewal candidate

**Standing:** owner-reactivated investigation, 2026-12-06. Revision-bound checkpoint, NOT frozen or ready for ratification. Repository `DenisSkulovic/offscreen-rpg`, integration `main`, observed source `a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6`. Owner-operated scratch execution received; local worktrees and live resources not independently inspected. Existing A1/A2/B1 source completion and B2 deferral preserved; C/D reopened for investigation only. No construction, release, migration, CI or manifest edit authorized.

Main refresh: `baab6829d29e4b37128cd98f9e402491eed37d2b`; real-source proof at `44ec32954f317e920166e3190ccd0e1a796eb245`. 28 descendants, 75 changed paths, only executable drift four HOR-LEG-01 deletions and root-command-surface negative tests. Manifest/lock/CI/app/package graph unchanged; current 76 root scripts, 22 non-root manifests, 302 tracked scripts/tools files (4,541,763 bytes). Incoming Wave V refreshed to `10aaebc81` (includes WVW-10); not integrated proof. Coordinator refresh at main `6f93fcd1c370791c9b49d3d28f16de1a04d04947`: no manifest, lock, Turbo, CI, app or package graph change since `baab6829d`. Reconcile Worker, INFRA and repo-health ownership before freeze. [Real workspace receipt](WAVE-VII-REAL-PROOF.md) records bounded observed behavior and limitations.

## 1. Decision recommendation and evidence level

**Selection evidence is complete; recommendation T (§7), pending owner ratification.**

The two candidates compared:
- **N:** pnpm + Nx 24.1.1 core + dependency-cruiser 18.9.0, with Turbo prune kept for packaging.
- **T:** pnpm + Turbo 2.10.13 + dependency-cruiser 18.9.0, with the clean-output cure.

**Evidence.**
- Real task sets match in six plans.
- dependency-cruiser supplies the file-level analysis in both.
- Minimal Nx core changes no existing resolution.
- With the same cure, neither scheduler executes a deleted test. Turbo's only residual difference is unreachable local `dist/` leftovers after a cache restore (§3, §7).

**Keep, under either candidate:**
- pnpm, catalogs, workspace identities, explicit exports, direct package scripts, existing ESLint and the native framework/SDK checks.
- One permanent scheduler.
- The existing Turbo prune packaging route and exact migration Job contract, until a native replacement preserves the release contract.

**Not adopted:**
- No Nx plugins, generators or Cloud.
- No Conformance: its dependency chain alone caused the observed peer-context changes, and the recommended path does not need it. Required project-level rules stay with dependency-cruiser and ESLint.
- No bespoke graph engine.

**Before freeze:** owner ratification of the selection, settled caller dispositions and independent review.

The previous Nx dismissal was reasonable for A/B's narrower task, not binding for C/D. Nx 24.1 moved local Conformance and Owners to MIT; enterprise cloud-wide publication/reporting remains a separate service. Its stronger project/task navigation, project metadata, inferred targets, generators and project boundary policies matter for a growing repository with many contributors/agents. But the new Conformance rule is project-level, not a file-level reachability analyzer. In exact 24.1.1 source it loops local project edges, checks direct target constraints, cycles and app coupling; sourceTag/allSourceTags combine constraints; forbidden tags there are not proof of transitive runtime isolation. ESLint's Nx rule can examine transitive project dependencies but a whole mixed project is still the wrong unit of runtime permission. The API integration test project intentionally imports API public test/composition entrypoints: verify a narrowly scoped exception to Nx's app-import rule rather than rename production apps to libraries or weaken all boundaries. Do not globally require buildable libraries to depend exclusively on buildable libraries: Web source-consumed packages/config are legitimate.

Turbo's exact v2.10.13 boundaries is experimental. It supports package tags, allow/deny dependencies and dependents, package-level exceptions and implicit dependencies. Its package graph constraints do not distinguish `@offscreen/authn/schemas` from `@offscreen/authn` or a safe workflow entrypoint from activities. Keep production ESLint direct restrictions and public export enforcement. Do not make experimental `turbo boundaries` the only admission gate.

Dependency-cruiser 18.9.0 supports resolution, cycles, direct forbidden edges, reachability and path rules. Real Authn client fixture confirms safe schema and erased type-only positives and root/db/barrel/dynamic/require/private/relative-source negatives. Use real exports and realpath resolution (`preserveSymlinks: false`); no TS path aliases that bypass exports. Keep separate source type-contract checks and emitted runtime checks; file rules must distinguish Next client entrypoints from legitimate server composition and Workflow from Activity roots. The probe stopped following external node_modules; third-party closure and conditional export modes need targeted proof. Keep `combinedDependencies: false` absent explicit justified exception; qualify root-hoisted undeclared imports, cycles, computed import refusal and generic family rules. JSON reporter exits 0 even for reported violations; prove error reporter/CI nonzero refusal before enabling admission. Do not assume file rules prove permission, determinism or secrecy.

| Capability | Turbo | Nx | Turbo + dependency-cruiser |
|---|---|---|---|
| pnpm workspace/lock/catalog | existing | preserve native | existing |
| task graph, affected, local cache | native | native | native Turbo |
| project metadata and ownership | manifest / turbo.json | package.json nx metadata or project.json; local Owners optional | manifests plus rules |
| inference / generators | limited | Next/Vite plugins and generators, optional | limited |
| dependency policy | experimental tags, direct and transitive package restrictions | ESLint + project metadata; Conformance optional after necessity/parity proof | established file rules and native tasks |
| runtime subpath reachability | cannot certify alone | cannot certify alone | real Authn closure proven at bounded scope; native bundle checks retained |
| packaging | existing prune consumers | retain prune-only candidate; qualify frozen artifacts | existing prune consumers |
| local licenses | MIT | MIT core/local Conformance | MIT |

Evidence: [synthetic native comparison](WAVE-VII-NATIVE-PROOF.md) and [actual workspace qualification](WAVE-VII-REAL-PROOF.md) both received and adjudicated. Six real executable task sets match. Both restore exact Authn artifact; only Nx removes orphan. Real Next builds accept server root/DB import variants but existing lint rejects; dependency-cruiser detects the exact prohibited paths. Native Temporal bundles existing Workflow and rejects direct/transitive Node negatives. Actual Nx direct project rule works; Turbo additionally exposes 28 legacy tooling diagnostics. Combined candidate installation adds 228 package records and changes seven entries across five existing peer contexts; Nx plus Conformance alone adds 210 records and reproduces all seven changes. The lock resolves Conformance through @nx/js to babel-plugin-macros, which changes Next optional peer contexts and related Better Auth resolutions. Root ESLint peer incompatibilities also reported. [Lock/release receipt](WAVE-VII-LOCK-RELEASE-PROOF.md) records analyzer-only offline metadata failure and four successful structural prunes; all frozen pruned installs timed out on supply-chain registry metadata in the isolated network. No build/runtime or release compatibility PASS. Qualify minimal core plus analyzer, lock reconciliation, full boundary policy and replay at their respective gates. Nx ESLint plugin/Next plugin compatible peer ranges in inspected exact source do not establish installed compatibility; no plugin required for initial package-script scheduler. Upstream references:

- https://nx.dev/changelog ; https://nx.dev/docs/reference/conformance/overview ; https://nx.dev/docs/features/conformance; https://nx.dev/docs/features/enforce-module-boundaries ; https://nx.dev/docs/technologies/eslint/eslint-plugin/guides/enforce-module-boundaries ; https://nx.dev/docs/features/explore-graph ; https://nx.dev/docs/features/run-tasks ; https://nx.dev/docs/features/ci-features/affected ; https://nx.dev/docs/reference/project-configuration
- https://github.com/nrwl/nx/tree/24.1.1/packages/conformance ; https://github.com/nrwl/nx/blob/24.1.1/packages/conformance/src/rules/enforce-project-boundaries/index.ts ; https://github.com/nrwl/nx/blob/24.1.1/packages/eslint-plugin/src/rules/enforce-module-boundaries.ts ; https://github.com/nrwl/nx/blob/24.1.1/LICENSE
- https://github.com/vercel/turborepo/blob/v2.10.13/apps/docs/content/docs/reference/boundaries.mdx ; https://github.com/vercel/turborepo/blob/v2.10.13/crates/turborepo-boundaries/src/config.rs ; https://turborepo.dev/docs/reference/prune ; https://github.com/vercel/turborepo/blob/v2.10.13/LICENSE
- https://github.com/sverweij/dependency-cruiser/blob/v18.9.0/doc/rules-reference.md ; https://github.com/sverweij/dependency-cruiser/blob/v18.9.0/test/extract/__mocks__/reachable/.dependency-cruiser.js ; https://github.com/sverweij/dependency-cruiser/blob/v18.9.0/test/extract/resolve/__mocks__/package-json-with-exports/node_modules/export-testinga/package.json ; https://github.com/sverweij/dependency-cruiser/blob/v18.9.0/package.json
- https://pnpm.io/catalogs ; https://pnpm.io/filtering ; https://pnpm.io/cli/deploy ; https://nextjs.org/docs/app/api-reference/config/next-config-js/output ; https://docs.temporal.io/develop/typescript/core-application

## 2. Actual workspace graph and proposed policy

22 non-root workspace manifests, 20 declared internal production dependency edges in the inspected dependency fields; this is a manifest graph, NOT an AST/import/runtime graph. `@offscreen/` omitted below. Configuration dev edge is shown separately. No placeholder directories become workspaces.

| Node | Family | Declared runtime workspace targets | Proposed runtime class / noteworthy entrypoints |
|---|---|---|---|
| api | app | authn, db, observability | node composition; ./app and ./config test/composition |
| web | app | authn, authn-web, design-system, observability | mixed Next composition, not all browser |
| worker | app | none | node host skeleton, not activated |
| agents | ai | none | mixed/unqualified; ./turn, ./composition; no present workflow export |
| models | ai | none | node/private; only ./package.json exported, agents dev edge |
| entitlements | commerce | none | pure candidate; ., ./policy, ./resolution, ./dispatch-authority; prove purity |
| usage | commerce | db | node SQL; ., ./db |
| content-packages | domain | none | classify source before runtime allowlist |
| storyteller | domain | db | node SQL; ., ./db |
| cache | foundation | none | node infrastructure |
| config | foundation | none | config-only; ./typescript/base |
| db | foundation | none | node SQL; ., ./migrate |
| object-storage | foundation | none | node external I/O; ., ./testing (test-only consumers) |
| observability | foundation | none | node telemetry; ., ./startup |
| text-versioning | foundation | object-storage | node storage closure |
| authn | platform | none | mixed; ./schemas browser-safe, . and ./db server |
| document-collections | platform | db | node SQL; ., ./db |
| authn-web | web | authn, design-system | browser-capable source; only authn ./schemas |
| design-system | web | none | browser/SSR source, . and ./theme.css |
| api-integration | tool | api, db, authn | node test-only, exceptional app access |
| db-migrations | tool | authn, document-collections, storyteller, usage | node SQL tooling, schema registry not app runtime |
| verification | tool | none | node tooling; manifest no tasks |

All workspace config dev dependencies and models -> agents dev edge are separately classified; devDependencies can leak into bundles. Actual manifests are authoritative. No current live Story Play or durable writer workflow package proven by main graph. Incoming Wave V `@offscreen/stories` declares db, document-collections and storyteller edges; migration registry expands under its owner, and Story Play working/publication packages remain gated. Wave VI proposes `@offscreen/usage/composition` restricted to Story Play, native Temporal workflow/activity separation, and new Web features; Worker and Administration proposals add boundary requirements but are not accepted edges. Do not pre-create packages or let tag policy decide unresolved ownership. Reconcile actual branch and counterpart contracts at cutover.

Proposed orthogonal metadata: `kind:app|package|tool|config`, `family:domain|ai|commerce|platform|foundation|web` where relevant; `runtime:node|browser|mixed|neutral|unclassified` (one); capability tags only if useful (`cap:sql`, `cap:provider`, `cap:external-io`, `cap:ui`, `cap:test-only`). Prefer one metadata source (Nx project metadata if Nx chosen, package-local turbo.json if Turbo). Runtime-safe subpaths remain file/export boundaries, not project tags. No global tag allowing all mixed packages to browser or Workflow.

| Source | Proposed direct internal policy (owner decision pending) |
|---|---|
| app api/worker | Explicit accepted capability public entrypoints; no app imports; worker host composition only |
| app web | Web packages; own safe contract, server-only SSR/session/telemetry at named server entrypoints; no SQL/provider/domain mutation |
| web design-system | No feature/backend package; pure UI libraries |
| web feature | Own backend schema/contract subpath + design-system; no peer feature-web imports, no Node/provider/SQL |
| foundation | Foundation mechanisms only, e.g. text-versioning -> object-storage; no upward product policy |
| platform | Foundation + named platform services, acyclic, no app/web. No blanket privilege over commerce/domain |
| domain | Domain public contracts, platform/foundation as specifically justified; commerce/AI only via accepted direction and seam, no app/web or raw provider |
| ai | Reusable AI contracts/foundation as justified; no domain/application or financial authority imported through a generic agent |
| commerce | Commerce/foundation and accepted identity/policy contracts only; no creative domain/AI engine/app/UI |
| tools | Named read/test/schema/recovery surfaces; runtime packages never import tools; only api-integration test composition imports API |
| config | No executable product dependency |

Family direction is a proposal, not blanket permission to add new dependency or change accepted rules. Use package graph to disallow upward edges, cycles and app/tool dependencies. Use actual package exports + TS NodeNext/Bundler + real resolver for deep imports/undeclared dependencies. Native ESLint with exact restricted import diagnostics, dynamic/require restrictions and no suppressions for existing defects. File closure for browser and Workflow must follow direct, reexport, literal dynamic import and require where relevant. Source type-only imports resolved and checked as type contracts; emitted runtime graph must not confuse erased type-only edges with executable code. Computed dynamic imports in protected roots forbidden unless explicit owner-approved closed map with proof. Server-only marker/build, browser graph and emitted chunk inspection (not all installed node_modules), Temporal bundle and replay/negative tests remain indispensable. Do not infer sandbox determinism from a dependency graph.

## 3. B2 reassessment: correct outputs before faster tasks

Existing proof's buildless config/UI hash propagation passed; named transit unnecessary. Real affected plans agree on UI/config and source rename; tested Turbo root Node pin selects no executable tasks, Nx selects 19. Explicit root inputs remain mandatory. Real Authn `tsc` retains and executes deleted sentinel test; Turbo cache restores exact artifact but keeps orphan; Nx restores exact artifact and removes orphan on candidate lock. Fresh clean compile and exact restore are separate obligations. The defect's root cause is test discovery, not the scheduler: twelve workspace test scripts glob compiled tests from an uncleaned emit directory (for example Authn `tsc && node --test dist/test/*.test.js`), so plain `tsc` executes a deleted test with no scheduler involved. The repository already has both scheduler-independent cures: `packages/foundation/cache` cleans a dedicated test emit directory (`rm -rf build/cache-tests && tsc -p tsconfig.test.json`), and `packages/ai/models` already runs selected `.ts` tests directly on Node 24. With either cure, Nx's restore hygiene only protects stale non-test files under `dist/`, whose consumers (export wildcards, image `COPY`) are unmeasured. The cure is required under N and T alike, and the [discriminator](WAVE-VII-DISCRIMINATOR-PROOF.md) shows it prevents deleted-test execution under both schedulers and with or without cache restore. That resolves the obstacle that deferred MONO-D01-04 (B2) without a scheduler change; B2 stays deferred until its Change is re-planned on this cure.

Propose a fixed package-owned clean build output (`dist`, or actual declared output directory) before fresh compile, verified ownership and no concurrent consumer/writer. No arbitrary path or live output deletion; do not assume tsc build-clean removes unknown stale artifacts. Preserve direct self-contained package tests until migration. Task defaults (in the selected scheduler's configuration): build/typecheck depend on upstream build; compiled tests depend on build; source-consumed Web fast tests depend on upstream build, not Next build; validate per-package actual outputs and inputs. Serialize Next typegen/build or prove disjoint outputs; do not cache overlapping mutable output tasks until proven. Cache deterministic build/unit/type tasks only, never service/provider/migration/dev/ops. Prove real fresh delete/rename cleanup, cold/warm exact outputs and test list, concurrent writer avoidance. Under Turbo, build-output cache restore leaves only unreachable local leftovers (§7), so build caching stays on; disable it only for a task whose outputs a consumer can reach by wildcard or directory scan. No B2 commission yet.

## 4. CI, release and operational integration

Current code.yml has git scope classifier and aggregate gate, frozen install, format, lint:web, lint:web:negatives, typecheck, Web fast tests, non-Web Turbo tests, build, lab manifest checks; separate infrastructure, database (disposable postgres service with explicit admin URL) and provider-free identity jobs. Root global lint and module graph are not the current CI gates. docs.yml and maintenance.yml independent. Preserve required aggregate outcome even when docs-only skips legitimate lanes. Prove affected exact base/head against full baseline on changes to source-consumed UI/config, deletions/renames, new packages, lock/catalog/patch, toolchain/root config and CI/infra/docs, missing refs, shallow checkout, dirty/untracked local files. Invalid refs cannot be treated as no affected work; full fallback explicit and visible. Native affected task selection can replace 726-line wrapper, not all CI policy.

Actual API/Web Dockerfiles use globally pinned Turbo prune -> out/json frozen install -> out/full build; API production reinstall and migration CLI, Web standalone traced output. Four baseline/combined prune commands succeeded structurally with identical workspace membership. Combined API/Web build locks grew from 818/771 to 1070/1026 package records and include all three experimental tools; installed/runtime closure unmeasured. Frozen installs stopped at registry supply-chain verification timeouts, so no successful artifact build claimed. Keep Node24.19.0/pnpm11.19.0, catalogs, allowBuilds, patches, workspace linking, exact production closure and non-root runtime. Recommend existing Turbo prune as packaging-only utility, native pnpm dependency-ordered build, and unchanged compiled API migration CLI/journal path and Next standalone artifact; verify both actual build contexts and production-only closure. Pinned pnpm deploy requires injected workspace dependencies for shared-lock deployment; legacy mode relaxes frozen locking, so do not adopt it to avoid a second CLI. Candidate lock must preserve existing runtime resolution or receive explicit reviewed compatibility proof. Use normal supply-chain verification with public registry access and scrubbed environment for dependency acquisition, then isolate builds; fail fast on common setup errors. No release/CI edits now.

Current DEV native Compose host shell (`scripts/dev.sh`, `scripts/dev-actions.sh`) has identity/ports and role-separated config; `dev:service` handles explicit Redis/Temporal setup/up/ps/logs/stop/restart; `dev` builds upstream via Turbo and runs API/Web host; object-store evolution held pending feasibility. Preserve safeguards and native commands; do not revive Tilt or shared allocator. INFRA archive accepts native Kind test/Helm/Job, source only; legacy status/stop/release teardown and recovery remain held pending resource observations/owner consent. MONO proposes command interface, DEV/INFRA own semantics. Source retirement investigator owns active references/history/custody. WIKI owns knowledge checks; repo-health owns dead code/quality findings. Coordination offers, not counterpart approval.

## 5. Proposed physical tree and command surface

Prefer existing locations until callers proved. `apps/`, `packages/`, `tools/` pnpm workspaces only where genuine Node package and dependencies/tasks exist. `scripts/` thin repo entrypoints and Git/Python tools; `infra/` deployment/operations native source. No relocation for cosmetics. Candidate after retirement:

```
apps/{api,web,worker}/
packages/{domain,ai,commerce,platform,foundation,web}/<capability>/
tools/api-integration/     # provider-free composition tests
tools/db-migrations/       # exact schema/ledger/review custody
tools/verification/        # only real resource fixture adapters if retained
scripts/dev.sh
scripts/dev-actions.sh      # DEV owner; keep thin native launcher/refusals
scripts/check_docs.py
scripts/repo-tools/
  chatgpt-handoff.py, chatgpt-snapshot*.mjs, session-notes.py
  change-branch-guard.mjs, change-lifecycle.mjs, related tests
  check-commit-message.mjs, install-git-hooks.mjs
  maintenance*.mjs, work-selection.mjs, retirement-health.mjs
  repo-observatory/        # optional, read-only analytics
  wiki-* / wiki-core/      # WIKI owner; consolidate only with parity
  code-health*            # advisory metrics; simplify overlap with ESLint
  ci-change-scope.mjs     # residual non-workspace policy if needed
infra/                    # INFRA owner, explicit scoped native Helm/Compose
```

Root human commands: `dev`, `dev:setup`, `dev:db`, `dev:service`, `dev:migrate`, `dev:stop`; `build`, `typecheck`, `test`, `lint`, `format`, `format:check`; discoverable `repo:brief`, `repo:graph` (native project graph if selected), `repo:affected` (native thin route only if needed), `repo:maintenance`, `repo:snapshot:chatgpt`, `repo:observatory`, `repo:change-branch`, `repo:change-lifecycle`, `repo:hooks:install`, `repo:retirement`, `repo:code-health`; optional wiki navigation and tooling test grouping after owner agreement. Package-specific integration/DB schema checks via `pnpm --filter ... run ...` or selected orchestrator; root `test:db` and `test:auth` preserved until exact CI/runbook migration. Recovery-only explicitly documented and guarded, not discoverable as routine launch. No numeric maximum. No deletion of actual history or evidence.

## 6. Ordered bounded sequence and acceptance

| Slice | Outcome | Proof/stop |
|---|---|---|
| Investigation I | Current graph, root commands, path census, upstream research and owner-operated synthetic native comparison | Enumeration and experiment complete; semantic/caller census incomplete; no Ready status |
| Investigation II | Actual source/task/cache, Authn closure, Next and Temporal bundle, structural prune | Executed at bounded scope; see real workspace receipt; full runtime policy/packaging still gated |
| Investigation III | Lock/release evidence received; settle minimal Nx core + analyzer versus fallback, exact owner/caller dispositions and cutover configuration | Combined and Nx+Conformance lock delta proven; analyzer-only metadata and frozen release install unqualified. No repetitive matrix; next proof targets the selected minimal lock and actual packaging, stops on first shared setup failure |
| Decision | Ratify Nx or Turbo+file analysis, B2 output policy, explicit family exceptions and projected command organization | Independent review; owner explicitly selects; no dependency migration before this |
| Construction 1 | Selected native workspace/task baseline with output/cache correctness, preserve A1/A2/B1 | One exclusive root/lock custodian; compare effective pins; native clean/warm/rename/delete, CI selection and full test parity |
| Construction 2 | Native project boundary checks + required file/runtime closure | Positive/negative fixture and actual Next/Temporal proof; old graph remains until parity/refusal coverage |
| Construction 3 | Replace module-graph/affected dispatch, migrate documented callers | Exact invocation and return semantics; no silent skip; stable JSON consumers migrated; no stale legacy executable |
| Construction 4 | Tooling consolidation / owner-approved retirements | DEV/INFRA/WIKI/repo-health agreement, no live recovery loss; small per-owner changes, never mass rewrite |

Proof discriminator table (each candidate must show actual diagnostic/file or graph edge, not any nonzero exit):

| ID | Positive | Negative | Required evidence |
|---|---|---|---|
| C01 | feature -> own schemas + DS, allowed foundation direction | package -> app/tool; forbidden upward/peer web | Single project rule positive and retag negative demonstrated; full family/cycle/declared import rules outstanding |
| C02 | declared exact exports | missing declaration/export, private deep path, relative cross-package import | Actual Authn private and relative cases detected; root-hoisted/other exports and CI error status outstanding |
| C03 | browser -> schema only | browser -> root/db; barrel and dynamic/require transitive Node/SQL/provider | Real analyzer 10/10; direct Next build accepts forbidden roots, ESLint rejects; qualify all protected entrypoints, third-party and client chunk policy |
| C04 | deterministic workflow -> pure helper and Temporal workflow SDK | via helper -> activities, Node builtins/provider/SQL; non-deterministic behavior | Existing workflow bundle and direct/transitive Node negatives pass expectations; Activity/provider closure and replay pending |
| C05 | source-consumed config/UI change affects dependent | unrelated leaf unaffected, missing ref explicit fallback, deleted workspace | Synthetic and real UI/config/rename parity observed; explicit Node pin gap identified; full global/CI lane and deleted workspace proof pending |
| B02 | clean compilation and matching warm restored output/test list | orphan test survives delete/rename, shared output race, bad cache hit | Real Authn orphan/cache and deleted-test defects reproduced; demonstrate corrected fresh clean, exact cache and concurrent output policy |
| P01 | pruned Web/API frozen installs + non-root artifacts incl migrator | missing patch/catalog/config/CLI, unintended deps or secret | All four structural prunes passed; four frozen installs time out on policy metadata. Actual build, selected minimal lock, non-root/migrator closure pending |
| D01 | existing useful Git/knowledge/recovery commands preserve semantics | wrong target, dirty foreign path, credential exposure, stale recovery route | focused exact owner/refusal tests; no destructive test on live resource |

[Synthetic specimen and runner](specimens/run-comparison-v2.py), [synthetic proof](WAVE-VII-NATIVE-PROOF.md), [real proof](WAVE-VII-REAL-PROOF.md), [lock/release proof](WAVE-VII-LOCK-RELEASE-PROOF.md), [inventory](WAVE-VII-INVENTORY.md) and [static collector](specimens/static-census-v2.py) preserve evidence and method. Next work is exact caller/owner closure and a minimal candidate decision, not another synthetic graph demonstration or repeated owner proof loop. Use disposable committed source; no service or provider operations. For the selected candidate, resolve core-only tool footprint and existing peer compatibility, then qualify actual frozen release artifacts under ordinary supply-chain verification, with a fail-fast precondition and bounded retries. The failed offline matrix is not a reason to bypass policy. Qualify generic family and protected-entrypoint rules, explicit CI error reporter and native replay at the assigned acceptance boundary. Nx affected local command uses base without head, not base plus uncommitted. Do not delete based on lexical absence or infer PASS from generic exit status.

## 7. Cost, remaining decisions, risks

Cost estimates, not measured durations: Nx adoption 2–5 engineering days including task and packaging parity versus Turbo+analyzer 1–3; further owner-specific retirement 1–3 days, not necessarily serial. Avoid re-running demonstrated toy/native results without changes. With the shared clean-output cure, cache correctness no longer separates the schedulers (§7); no general speed win established. Measure separate tool footprint, install/runtime lock delta and meaningful task RSS/time only where it changes the choice. No hosted cache or subscription required.

**Selection discriminator result (owner-authorized run, 2026-12-06; [receipt](WAVE-VII-DISCRIMINATOR-PROOF.md)).**
- **Lock:** minimal Nx core changes no existing importer entry and no API/Web production closure. The earlier seven peer-context changes belong to Conformance. N adds 93 net package records, T adds 27.
- **Release prune:** structural prune passes for both. Pruned API/Web locks grow 13.7%/15.0% under N and 3.8%/4.0% under T. N keeps Turbo for packaging, so it carries two task tools.
- **Output correctness:** with the same cure in both, no variant executes a deleted test. The only residual difference is inert orphan files in a local `dist/` after a Turbo cache restore. They are unreachable by export maps or runtime code, excluded from images by `.dockerignore`, and absent from CI, which has no Turbo cache. Turbo with build caching off removes them at a measured 1.5–3.4 s per warm small closure.
- **Enforcement:** reused, identical dependency-cruiser rules under both candidates.

**Recommendation: T** — pnpm + Turbo + dependency-cruiser, with the clean-output cure and Turbo build caching kept.

Both candidates now meet the same guarantees. T does it with no scheduler migration, one task tool and a third of N's added dependency records. Its only weaker property, local restore hygiene for unreachable files, has no consumer.

N's remaining unique value is the Nx project graph, project metadata, navigation and generators. That is qualitative, and buying it costs a second permanent tool, 66 more lock records, more release-lock growth and the 2–5 day migration estimate.

If the owner values that navigation enough to pay those costs, it is a product-of-engineering trade-off for the owner, not an open technical question. Absent that, adopt T.

Selection still requires owner ratification. Downstream qualification is unchanged: frozen pruned install, image, runtime, migration CLI/journal and full CI. Preserve Git lifecycle/observatory; retire bespoke graph/affected only after equivalent safeguards and caller migration. Lock resolution and structural packaging no longer block selection (§7). Remaining freeze blockers: owner selection, complete semantic caller dispositions, projected counterpart ownership and independent review. Actual frozen release build and migration artifact proof remains an acceptance gate, not a successful result of the timed-out experiment. Full CI, corrected B2 outputs, all protected roots and replay remain assigned proof, not already passed. Keep the existing scheduler/lock/CI until an approved exclusive cutover; A1/A2/B1 source-complete, B2 deferred, C/D investigation-only. No construction, scope narrowing or retirement authorized.
