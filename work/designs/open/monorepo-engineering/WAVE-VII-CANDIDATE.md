# MONO-D01 | Wave VII engineering renewal candidate

**Standing:** owner-reactivated investigation, 2026-12-06. Revision-bound checkpoint, NOT frozen or ready for ratification. Repository `DenisSkulovic/offscreen-rpg`, integration `main`, observed source `a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6`. Owner-operated scratch execution received; local worktrees and live resources not independently inspected. Existing A1/A2/B1 source completion and B2 deferral preserved; C/D reopened for investigation only. No construction, release, migration, CI or manifest edit authorized.

Main refresh: `a5a049a012421ce31b669d081d960f0fce9053b4`, nine descendants from the inspected source baseline, policy/design/session documentation only. Owner census at `e5f160d129e33833d0dfa5a35b26247117bc8fbe` confirms counts. Runtime source/manifests/tools/CI unchanged in the comparison. Reconcile concurrent Worker, INFRA and repo-health candidate directions before freeze; proposals are not accepted contracts.

## 1. Decision recommendation and evidence level

Keep **pnpm + Nx 24.1.1** as the strategic challenger, with **pnpm + Turbo 2.10.13 + dependency-cruiser 18.9.0** as the lower-disruption alternative. The [native comparison receipt](WAVE-VII-NATIVE-PROOF.md) favors Nx on exact cache restoration in the toy fixture and confirms the usefulness of file-level reachability. Neither project-level rule alone meets runtime closure. Evaluate both orchestrators with the same required file/runtime policy; final selection needs actual Offscreen compatibility and migration-cost evidence. Do not treat Nx Conformance alone as a substitute for the current graph/lint safeguards. No commercial service is necessary. Keep pnpm, catalogs, workspace identities, explicit exports, existing framework-native builds and tests. Do not run two permanent task orchestrators. No mandatory custom graph service or package per tag.

The previous Nx dismissal was reasonable for A/B's narrower task, not binding for C/D. Nx 24.1 moved local Conformance and Owners to MIT; enterprise cloud-wide publication/reporting remains a separate service. Its stronger project/task navigation, project metadata, inferred targets, generators and project boundary policies matter for a growing repository with many contributors/agents. But the new Conformance rule is project-level, not a file-level reachability analyzer. In exact 24.1.1 source it loops local project edges, checks direct target constraints, cycles and app coupling; sourceTag/allSourceTags combine constraints; forbidden tags there are not proof of transitive runtime isolation. ESLint's Nx rule can examine transitive project dependencies but a whole mixed project is still the wrong unit of runtime permission. The API integration test project intentionally imports API public test/composition entrypoints: verify a narrowly scoped exception to Nx's app-import rule rather than rename production apps to libraries or weaken all boundaries. Do not globally require buildable libraries to depend exclusively on buildable libraries: Web source-consumed packages/config are legitimate.

Turbo's exact v2.10.13 boundaries is experimental. It supports package tags, allow/deny dependencies and dependents, package-level exceptions and implicit dependencies. Its package graph constraints do not distinguish `@offscreen/authn/schemas` from `@offscreen/authn` or a safe workflow entrypoint from activities. Keep production ESLint direct restrictions and public export enforcement. Do not make experimental `turbo boundaries` the only admission gate.

Dependency-cruiser 18.9.0 supports resolution, cycles, direct forbidden edges, reachability and path rules. It is the strongest candidate for a narrowly scoped entrypoint/file graph if required by either orchestrator. Use Node resolution and real exports; no TS path aliases that bypass exports. Distinguish source graph/type imports from emitted runtime JS, compiled dependency closure from source-consumed Next packages, and server vs browser conditions. Do not globally exclude node_modules before establishing workspace symlink resolution. Set combinedDependencies false unless an explicitly justified exception, so a root dependency does not legitimize undeclared leaf imports. Rules cannot prove dynamic loading, SDK behavior, determinism, permission or secret absence by themselves. Do not introduce it merely for prettier graphs if actual native evidence is sufficient without it.

| Capability | Turbo | Nx | Turbo + dependency-cruiser |
|---|---|---|---|
| pnpm workspace/lock/catalog | existing | preserve native | existing |
| task graph, affected, local cache | native | native | native Turbo |
| project metadata and ownership | manifest / turbo.json | package.json nx metadata or project.json, local Owners | manifests plus rules |
| inference / generators | limited | Next/Vite plugins and generators, optional | limited |
| dependency policy | experimental tags, direct and transitive package restrictions | ESLint + Conformance tags and graph | established file rules and native tasks |
| runtime subpath reachability | cannot certify alone | cannot certify alone | candidate file closure plus native bundle tests |
| packaging | existing prune consumers | qualify replacement or temporary prune-only compatibility | existing prune consumers |
| local licenses | MIT | MIT core/local Conformance | MIT |

Evidence: exact upstream source and public docs inspected. Owner-operated pinned executable comparison complete at synthetic scope: safe schema positive and four transitive unsafe mutations distinguished by dependency-cruiser; Turbo positive falsely rejected by declared provider edge; Nx Conformance direct tagged restriction works but misses tested runtime closure violations. Both task graphs/cache restore and affected selection exercised; stale orphan survived Turbo restoration and was removed by Nx. Detailed diagnostic adjudication and runner limitations are in [Wave VII native proof](WAVE-VII-NATIVE-PROOF.md). Actual Offscreen qualification NOT RUN. Prior NATIVE-PROOF remains historical A/B evidence. Upstream package source compatibility: Nx eslint-plugin peer ESLint ^9 || ^10, TS ^5.8 || ^6, typescript-eslint ^8; Nx Next plugin Next >=14 <17; dependency-cruiser Node ^22 || ^24 || >=26. The synthetic install succeeded for the tested core tools; Nx ESLint/Next plugin installation and execution remain unqualified. Exact references:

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

All workspace config dev dependencies and models -> agents dev edge are separately classified; no claim that devDependencies never leak into bundles. Actual workspace manifest source is authoritative, not the older table in packages/README.md. Main has no live Story Play or durable writer workflow package proven by this graph. Proposed later graph: `web capability -> own contract + design-system`; `API/worker -> accepted domain capability`; `stories -> document-collections/storyteller` only when actual accepted contracts/imports require; Story Play/publication and durable execution compose via their owner-selected public entrypoints, not automatically a new package. Wave V register: 01/03/05/06/R01 merged source checkpoint; 02/04/07/08/09 remain planned per register, subject to refresh. Wave VI profiles, prepared content, first story, durability, streaming and delegation proposals are not licenses to pre-create edges. No pricing/billing/admin packages until selected. No graph policy may decide unresolved commercial, domain or workflow ownership.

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

Existing proof's buildless config/UI hash propagation passed; named transit unnecessary for that topology; `.node-version` global input is missing. Prior review identified stale compiled JS after delete/rename. Actual DB/usage/storyteller/document-collections/authn/entitlements and tools compile tests to dist; DB tsconfig includes src and test with rootDir '.'; plain tsc cannot remove renamed outputs. More compiled consumers now exist. The Wave VII cache fixture confirmed an exact artifact hash restored in both schedulers but an injected stale orphan persisted under Turbo and was removed under Nx. This separates fresh compile cleanup from cache restoration. Keep B2 deferred until actual TypeScript/Next proof and owner decision, not another unqualified simplification.

Propose an ordinary fixed package-owned clean build output (`dist`, or its actual declared directory) before fresh compile, only with verified ownership and no concurrently running consumer/writer. Do not delete arbitrary paths or live app outputs; do not assume tsc build-clean removes unknown stale artifacts. Separate integration output if concurrent test tasks require it; otherwise serialize same-output producers. For Turbo, initially disable cache on compiled-test build outputs that can overlay stale files; for Nx, prove exact restoration with the real output directory before enabling cache. In both, require fresh compile cleanup and delete/rename/cache-hit proof. A successful task exit does not establish a correct output set. Preserve direct self-contained package test callers until migration; after proof, use `test -> build`, `build/typecheck -> ^build`, JIT web test -> ^build without unnecessary Next build. Next `next typegen` writes generated files; either serialize same .next writers or establish disjoint owned outputs; disable typecheck cache until proven. Cache only deterministic unit/type/build tasks, never integration/service/provider/migration/dev/ops. Preserve exact test coverage, isolation, refusal and nonempty task semantics. Reassess accepted B2 mechanism under selected orchestrator before commissioning; no duplicate Turbo migration if Nx selected.

## 4. CI, release and operational integration

Current code.yml has git scope classifier and aggregate gate, frozen install, format, lint:web, lint:web:negatives, typecheck, Web fast tests, non-Web Turbo tests, build, lab manifest checks; separate infrastructure, database (disposable postgres service with explicit admin URL) and provider-free identity jobs. Root global lint and module graph are not the current CI gates. docs.yml and maintenance.yml independent. Preserve required aggregate outcome even when docs-only skips legitimate lanes. Prove affected exact base/head against full baseline on changes to source-consumed UI/config, deletions/renames, new packages, lock/catalog/patch, toolchain/root config and CI/infra/docs, missing refs, shallow checkout, dirty/untracked local files. Invalid refs cannot be treated as no affected work; full fallback explicit and visible. Native affected task selection can replace 726-line wrapper, not all CI policy.

Actual Dockerfiles api/web use globally pinned Turbo prune -> out/json frozen install -> out/full build; API production reinstall and migration CLI, Web standalone traced output. Keep Node24.19.0/pnpm11.19.0, catalogs, allowBuilds, patches, workspace linking, exact production closure and non-root runtime. Nx candidate must prove native package pruning/deploy with catalogs (including pnpm deploy inject requirements), Next standalone tracing and API migrator runtime; a temporary isolated Turbo prune-only route acceptable as transition only after owner review, not two task graphs. Retained content-bootstrap prune caller also needs custody review. No replacement of packaging or CI now.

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
| Investigation II (next) | Actual source graph and discriminating native task, bundle and packaging checks on isolated copy, using same required policy for each candidate | Fail if valid case rejected, intended negative not diagnosed, unexpected graph edge, missing pin, unsupported resolver, or release closure lost; no main source edits |
| Decision | Ratify Nx or Turbo+file analysis, B2 output policy, explicit family exceptions and projected command organization | Independent review; owner explicitly selects; no dependency migration before this |
| Construction 1 | Selected native workspace/task baseline with output/cache correctness, preserve A1/A2/B1 | One exclusive root/lock custodian; compare effective pins; native clean/warm/rename/delete, CI selection and full test parity |
| Construction 2 | Native project boundary checks + required file/runtime closure | Positive/negative fixture and actual Next/Temporal proof; old graph remains until parity/refusal coverage |
| Construction 3 | Replace module-graph/affected dispatch, migrate documented callers | Exact invocation and return semantics; no silent skip; stable JSON consumers migrated; no stale legacy executable |
| Construction 4 | Tooling consolidation / owner-approved retirements | DEV/INFRA/WIKI/repo-health agreement, no live recovery loss; small per-owner changes, never mass rewrite |

Proof discriminator table (each candidate must show actual diagnostic/file or graph edge, not any nonzero exit):

| ID | Positive | Negative | Required evidence |
|---|---|---|---|
| C01 | feature -> own schemas + DS, allowed foundation direction | package -> app/tool; forbidden upward/peer web | native project graph + rule ID; app-integration narrow test exception |
| C02 | declared exact exports | missing declaration/export, private deep path, relative cross-package import | actual resolver plus direct lint, no alias bypass |
| C03 | browser -> schema only | browser -> root/db; barrel and dynamic/require transitive Node/SQL/provider | file path/chain + actual Next production positive/negative bundle, no secret/module leak |
| C04 | deterministic workflow -> pure helper and Temporal workflow SDK | via helper -> activities, Node builtins/provider/SQL; non-deterministic behavior | actual pinned @temporalio/worker 1.24.0 bundler, replay, diagnostics; not just graph |
| C05 | source-consumed config/UI change affects dependent | unrelated leaf unaffected, missing ref explicit fallback, deleted workspace | both synthetic affected checks agree for dirty/committed/untracked/deleted source and fail on missing refs; actual global/CI lane and deleted workspace proof still required |
| B02 | clean compilation and matching warm restored output/test list | orphan test survives delete/rename, shared output race, bad cache hit | synthetic output hash restored by both, orphan persists with Turbo only; actual artifact list/hash, executed assertions, repeated combined tasks still required |
| P01 | pruned Web/API frozen installs + non-root artifacts incl migrator | missing patch/catalog/config/CLI, unintended deps or secret | real Dockerfile paths or approved isolated equivalent; no production deployment |
| D01 | existing useful Git/knowledge/recovery commands preserve semantics | wrong target, dirty foreign path, credential exposure, stale recovery route | focused exact owner/refusal tests; no destructive test on live resource |

The [specimen](specimens/native-comparison-v2.py) and [runner](specimens/run-comparison-v2.py) preserve the actual experiment; [Wave VII native proof](WAVE-VII-NATIVE-PROOF.md) adjudicates observations. The [refreshed inventory](WAVE-VII-INVENTORY.md) and [static collector](specimens/static-census-v2.py) record the exact committed enumeration. These are investigation artifacts, not permanent tool entrypoints. The next comparison must correct the synthetic rule gaps (relative cross-package and direct project violations on a clean positive baseline; type-only, require, root-hoisted declaration and cycle cases), then establish real Next.js client/server import closure, Workflow SDK bundling/replay and packaging parity. Use a disposable committed source copy, provider-free and service-free for static/build proof; preserve current pnpm/lock, test policy, package exports and ordinary framework commands. Test Nx task/project metadata without forcing generators or Nx-specific build executors. Compare candidate-specific install footprint and CI task semantics. Nx affected local command uses base without head, not base plus uncommitted. Do not infer native proof from a zero exit alone or delete tooling based on lexical absence. No broad repository change is authorized.

## 7. Cost, remaining decisions, risks

Estimates, not measurements: remaining actual graph/caller adjudication and source qualification 0.5–1.5 planner days; Turbo+file analyzer construction 1–3 engineering days, Nx adoption 2–5 days including task and packaging parity; add 1–3 days of separate retirement/owner work, not necessarily serial. Dependency install size/lock diff, cold/warm wall time, cache hit correctness, peak RSS (20 GiB workstation budget), native graph latency and actual CI minutes must be recorded before selection. No hosted cache or subscription mandatory. No paid providers or coding-agent research swarms. The synthetic comparison used the same fixture, machine and pins; 1.316s/25ms Turbo versus 1.2s/10ms Nx cold/warm build is not a meaningful speed benchmark. Repeat actual-source measurements before attributing performance benefits.

Decisions recommended but not authorized: retain Nx as the leading strategic challenger; qualify a focused file-level analyzer independent of scheduler; choose exact clean/cache output policy; retain targeted Git lifecycle and observatory; retire legacy wrappers only after custody. Blockers: actual release/Next/Temporal bundle and replay, tsc/Next output safety, full semantic file/indirect-caller census, projected Wave V/VI/VII contract reconciliation, and independent C/D review. Nx ESLint plugin and broader capability/packaging fit are not yet proven. The synthetic evidence justifies continuing comparison, not adopting Nx or releasing B2. Complete current-source drift check before freezing. This candidate does not advance MONO-D01-04, ratify E2, commission changes, update the work selector or authorize retirements.
