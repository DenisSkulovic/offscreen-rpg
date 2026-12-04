# MONO-D01 | Native-first monorepo engineering draft

Status: investigation, proposed E1 direction, not ratified, not Ready, no commissioned implementation. Baseline: `a2b201ef75e0c94b403b613b0e841d3f8299a4fc` on main. At a later remote observation, main was `074d6e9bedfbbd9127eb28b46867d1a4a851bd8a`; the comparison contained only counterpart AI/CACHE/OBJ design and session documentation. Uncommitted work and later commits are unobserved. All source claims below refer to the first immutable baseline, not to the evolving checkout.

## Decision and scope

Retain pnpm 11.19.0 and Turbo 2.10.13. Native workspace protocol, catalogs, tasks, filtering, package exports and ordinary configuration should carry the engineering system. Keep ESLint 10, TypeScript 5.9.3 and Prettier 3.9.7. Qualify dependency-cruiser as the narrow declarative source-graph alternative to bespoke graph machinery; do not approve installation or replacement before qualification. Nx is a credible alternative, not a second orchestrator to introduce speculatively. No package creation, movement, rename, dependency upgrade, lockfile change, CI edit, policy ratification or source construction is authorized here.

[SCRIPT-INVENTORY.md](SCRIPT-INVENTORY.md) enumerates 83 root commands and all 19 workspace manifests/scripts. The exhaustive reverse-caller and source-import census remains a planner evidence gate, not a commissioned implementation task. The source interface limits prevented an all-files AST scan; the graph below is measured manifest topology, not a claim about all actual imports or deployed closure.

## Actual workspace topology

All short names below denote `@offscreen/<name>`. Production/internal edges are from manifest dependencies, excluding shared config dev edges. A blank edge means no declared internal runtime dependency, not no external dependencies. Export subpaths are exact at baseline. Runtime capability labels are interpretations, not a new binding classification.

| Physical workspace | Name | Internal runtime dependencies | Exports |
|---|---|---|---|
| apps/api | api | authn, db, observability | ./app, ./config |
| apps/web | web | authn, authn-web, observability | none |
| apps/worker | worker | none | none |
| packages/ai/agents | agents | none | ., ./workflow |
| packages/ai/models | models | none | . |
| packages/commerce/entitlements | entitlements | none | ./policy, ./resolution, ./dispatch-authority |
| packages/domain/content-packages | content-packages | none | . |
| packages/foundation/cache | cache | none | ., ./core, ./codecs, ./redis, ./strategies, ./memory |
| packages/foundation/config | config | none | ./typescript/base |
| packages/foundation/db | db | none | ., ./migrate |
| packages/foundation/document-versioning | document-versioning | object-storage | . |
| packages/foundation/object-storage | object-storage | none | . |
| packages/foundation/observability | observability | none | ., ./startup |
| packages/platform/authn | authn | none | ., ./schemas, ./db |
| packages/platform/storyteller-developer | storyteller-developer | agents | ./profile, ./client |
| packages/web/authn | authn-web | authn | . (source entrypoint) |
| tools/api-integration | api-integration | api, db, authn | none |
| tools/db-migrations | db-migrations | authn | none |
| tools/verification | verification | cache | none |

14 declared runtime workspace edges, 17 config dev edges. No cycle in this manifest topology by inspection. Config and verification have no tasks, authn-web has no build; 16 workspaces have build and 17 have test/typecheck. `tools/dev-environments` has source but no workspace manifest; do not invent one merely to group scripts. `packages/*` matches no direct package manifest today. Keep family globs until all package discovery, Docker build input and tooling consumers are checked.

```mermaid
flowchart TD
  API[API] --> AUTH[Authn]
  API --> DB[DB]
  API --> OBS[Observability]
  WEB[Web] --> AUTH
  WEB --> UI[Authn Web]
  WEB --> OBS
  UI --> AUTH
  DOC[Document versioning] --> OBJ[Object storage]
  SD[Storyteller developer] --> AG[Agents]
  IT[API integration tool] --> API
  IT --> DB
  IT --> AUTH
  MIG[DB migrations tool] --> AUTH
  VER[Verification tool] --> CACHE[Cache]
```

Worker, Models, Entitlements, Content Packages and Config are additional isolated nodes in this runtime-only view. All 17 config consumers remain explicitly dependent on the shared TS configuration. Source evidence includes `apps/web/src/server/session.ts` importing `@offscreen/authn/schemas` and `server-only`; `packages/web/authn/src/account-screen.tsx` importing `CurrentUser` from the schema subpath; browser auth client uses `better-auth/react`; `apps/web/next.config.ts` transpiles `@offscreen/authn-web` and configures standalone output/tracing root. `packages/platform/authn/src/schemas.ts` defines the Zod CurrentUser contract without Node/DB dependencies. `packages/ai/agents/src/workflow.ts` reexports workflow execution and registry types; it is a separate entrypoint from the default package root. The full reachable graph is unqualified.

## Engineering standard proposal

### Workspace and versions

- Root pins tooling and package manager; packages declare the exact dependencies they use. Preserve `workspace:*` for internal edges. Introduce a default pnpm catalog for deliberately aligned versions (initial low-risk examples: TypeScript, shared testing/types packages once peers confirmed). Shared version is not a dependency declaration. Explicit named catalogs only when real intentional incompatible cohorts exist. Current Zod 4.6.5 vs AI 4.6.7 requires compatibility review, not blind alignment. Node is pinned to 24.x while Node types are 22.20.3; decide supported API floor with owners, not automatic major upgrade.
- Preserve Temporal seven overrides / adapter compatibility and existing exact 1.24.0 line, Drizzle 0.45.2 patch, allowBuilds list, frozen lockfile and deployment trace. Catalog conversion is a separate behavior-preserving packet, no incidental upgrades, no install scripts newly approved. `pnpm-lock.yaml` tree entry observed (383527 bytes), not audited in full; importer/peer/resolution diff required before this packet is ready.
- Export only meaningful public entrypoints. Node packages use existing dist-based typed exports; Next-transpiled source UI packages may retain their JIT entrypoints. No fake build, universal index barrel or cross-package TS path aliases. Export subpath is a resolution boundary, not a security sandbox: relative/absolute paths can bypass it. Consumers must declare dependencies even if hoisting happens to resolve them.

### Module policy (proposed; owner consensus required)

| Importer | Ordinary allowed target | Prohibited/default refusal |
|---|---|---|
| API/worker host | owner-approved Node capabilities and infrastructure | other apps; domain internals; undeclared deps |
| Web server host | web UI, browser-safe public contracts, explicitly server-only integration (e.g. observability) | direct DB/domain service imports absent a selected contract; app-to-app imports |
| Web UI packages/browser-reachable source | own local files, pure exported contracts, browser libraries | Node builtins, DB, server SDKs, Temporal client/worker/workflow runtime; imports of other feature packages by default (host composes) |
| Domain | declared approved capability dependencies, pure contracts, lower foundation/platform as agreed | apps, web feature UI, cross-domain internals |
| Platform, commerce, AI | owner-approved dependencies for their capability (e.g. storyteller-developer to agents) | apps, web feature UI, domain implementation by default |
| Foundation | lower/peer foundation dependencies explicitly justified | app, domain, web, higher-level business owners |
| Workflow execution files and transitive closure | deterministic code, workflow SDK APIs, explicitly workflow-safe entrypoints, type-only contracts | Node APIs, DB/Redis/provider clients, activities implementation or Node SDK runtime; runtime imports from unsafe barrels |
| Test/integration tooling | explicit test-only exported composition seams | being imported by production; leaks of test credentials or privileged fixture helpers |

No family directory alone proves runtime safety. `authn` is a mixed package (server implementation plus pure `./schemas`); `agents` likewise exposes `./workflow`. A simple package tag would wrongly reject the safe contract or wrongly permit the whole server package. Use both family/path classification and exact entrypoint rules; retain named narrow exceptions rather than global allowlists. No new package merely to satisfy a tag scheme. Same-family imports are not automatically legal: dependency owner must approve the public contract and no cycle may result. Counterpart designs will resolve their own interfaces.

Example specifiers (illustrative unless noted actual):

| Source context and import | Rule |
|---|---|
| Web `import type { CurrentUser } from '@offscreen/authn/schemas'` (actual) | allowed contract; type-only, declared dependency |
| Web server `import { currentUserSchema } from '@offscreen/authn/schemas'` (actual) | allowed pure schema runtime |
| Web UI `import { ... } from '@offscreen/authn'` or `@offscreen/authn/db` | forbidden server entrypoint |
| Web UI `import 'node:fs'` / `import { ... } from '@offscreen/db'` | forbidden Node capability |
| API `import { ... } from '@offscreen/db'` | allowed declared public API |
| Domain `import { ... } from '@offscreen/api/app'` | forbidden package-to-host edge; test-tool exception does not apply |
| API `import { ... } from '../../packages/foundation/db/src/internal'` | forbidden relative cross-package private path, even if compiler succeeds |
| Workflow `import { ... } from '@offscreen/agents/workflow'` | only after reachable determinism proof, not automatically safe by suffix |
| Workflow runtime import `node:crypto`, `@offscreen/models` or `@temporalio/client` | forbidden unless separately qualified as deterministic (Node/SDK runtime not allowed) |
| Workflow `import type { ActivityContract } from '<approved public contract>'` | permitted type-only contract once real owner/entrypoint exists; no invented export |

Enforcement layers, smallest practical stack:

1. pnpm frozen install + workspace declarations; Node exports + TS NodeNext/Bundler resolution; no `paths` aliases into sibling sources. Build/typecheck expose invalid entrypoints. Use pnpm/Turbo package graph for manifest cycle checks; prove it rejects cycles in pinned fixtures or retain a narrow existing manifest check until a native alternative passes.
2. ESLint flat config owns readable `no-restricted-imports` restrictions by source context (e.g. browser runtime paths, workflow paths). Consolidate overlapping blocks: later flat configs override same rule. Example browser paths `packages/web/**/*.{ts,tsx}`, `apps/web/**` browser entrypoints, explicit schema allow via exact patterns `@offscreen/authn` and `@offscreen/authn/db` rather than blanket `@offscreen/authn/*`. Ban node builtins including bare names, forbidden SDK specifiers and undeclared/deep imports through qualified tooling. ESLint static restriction alone does not catch all dynamic imports, reexports or transitive edges.
3. Candidate dependency-cruiser rules (`.dependency-cruiser.cjs` or supported native config): forbidden edge from package to app, circular runtime source edges, undeclared runtime package dependency, production to tests, browser/workflow reachability. Start with native rule primitives such as `from.path` / `to.path` and `to.circular: true`, `to.dependencyTypes: ['npm-no-pkg']`; qualify rule syntax, type-only edges, package cycle aggregation, `combinedDependencies` behavior and resolution to actual source instead of stale dist. For transitive reachability use supported reachability options only if proven. If resolver/graph cannot cover a critical edge, retain the smallest existing check until a demonstrated replacement, not a new analyzer. Do not add a homemade tag registry. Directory family is already a classification; optional narrow runtime metadata only when necessary.
4. Next `server-only` markers at actual Next server wrappers; production Next build/bundle negative fixture catches client reach of server-only code, even through reexports. Package-level bans and transitive source checks complement the bundler. Do not inject Next poison packages into unrelated Node modules. Temporal native workflow bundle and replay/fixture proof for deterministic execution, no provider work on workflow isolate; type-only activity contract, side effects in activities. No claim that lint proves determinism or permission. Credential/network/runtime isolation remains a deployment responsibility.

Minimum discriminating fixture matrix: allowed public contract, valid workspace import, same package relative import; denied undeclared dep (including hoisted), unknown export, relative escape, app-to-app, package-to-app except named tool, prod-to-test, direct browser server import, client leaf via mixed barrel, node bare and node: forms, literal dynamic import/require/reexport, alias bypass, workflow-to-Node directly and via barrel, file cycle, package cycle without file cycle, type-only legal contracts; test source locations outside `src` (Next app/instrumentation, scripts/tools). Verify actual TS/ESLint/graph/Next/Temporal failure and diagnostics. Do not run negative files in production graph. Fixture failure expectation must be for the intended rule, not arbitrary failure. Computed imports cannot be proven generally by static analysis; prohibit unreviewed dynamic loading of internal runtime capabilities, keep runtime/bundle proofs.

### Shared configurations, tasks, cache and CI

Keep shared config owner at `packages/foundation/config/typescript/base.json`: ES2023, strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes, noImplicitOverride, casing, interop and skipLibCheck. NodeNext for Node, Bundler/noEmit for Next/React. Add shared variants only if repeated real settings justify them. Keep one root ESLint flat config with scoped rules and one Prettier config; preserve exclusions for lockfile, generated DB migrations, Helm templates and owned outputs. No formatter migration or mass reformat in an engineering packet. Keep TypeScript strict; formatting debt is separate.

Target Turbo graph: `build` depends on `^build`, cache actual dist and `.next` outputs (exclude `.next/cache` and dev artifacts); `typecheck` and unit test depend on required upstream builds; compiled unit tests depend on their own build, JIT unit tests use source without fake build. Native transit task or explicit task input propagation for build-less workspace dependencies is required and must be proved on authn-web changes; don't assume `^build` catches all source changes. Make all shared config and relevant env inputs part of hashes using native inputs/globalDependencies/env mechanisms, not secret values or live credentials in logs. Cache deterministic build/typecheck/lint/unit only after hermetic classification. Distinct integration/schema-generation/migration/dev/release/operational commands are noncacheable, explicitly scoped and never implicitly launched by broad test. DB integration is real PostgreSQL, not a mocked substitute. Keep CI manual full option, explicit base/head for PR/push, full fallback on missing refs, shallow histories, deleted/renamed packages or root/shared config changes as required by evidence. Native Turbo `--affected` and `--dry=json` are candidates for replacing the 726-line affected-check dispatcher. Verify staged/unstaged/untracked local semantics separately; do not assume committed CI scope covers local work. No remote caching until output sensitivity and authorization reviewed.

Current CI issues: `.github/workflows/code.yml` calls missing `storybook:build`; only `lint:web` rather than full active sources; stale Web-negative/infra guards need census; repeated compilation from task+script; identity direct filtered build may lack prerequisites. Existing scope classifier and final aggregate `ci_gate` are useful safeguards. Preserve fail-closed classifier/full fallback and required gate semantics; do not silently skip failed tasks. Keep dedicated docs and maintenance checks until WIKI agreement. Keep integration lanes distinct from provider-free code lanes. Source findings are not test results. No CI executed.

Proposed human command surface (not quota): `pnpm dev` (DEV-owned), `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm format`, `pnpm format:check`, `pnpm test`, `pnpm check:boundaries` (once qualified), `pnpm check` (only if useful composition of pure gates). `pnpm exec turbo run test --filter=@offscreen/api`, `pnpm --filter @offscreen/db --fail-if-no-match run test:integration`, `pnpm exec turbo run build typecheck test --affected` with explicit refs/full fallback. Specific deployment and migration via existing owner commands/runbooks; no generic `pnpm deploy` pretending to select safe credentials. Keep repo lifecycle/commit/handoff helpers and discovery aliases where they carry real unique purpose. Use concise root README command index and owner-local help, not bespoke universal CLI. Script inventory dispositions remain provisional until complete caller census and counterpart decisions.

## Before / after structure (illustrative; no moves commissioned)

```
CURRENT                                 PROPOSED E1
package.json (83 scripts)              package.json (common tasks + justified operator aliases)
pnpm-workspace.yaml                     pnpm-workspace.yaml (catalogs + existing controls)
pnpm-lock.yaml                          pnpm-lock.yaml (same resolution for initial catalog migration)
turbo.json                              turbo.json (native tasks, inputs, outputs, env)
eslint.config.mjs                       eslint.config.mjs (active paths, scoped native rules)
.prettierrc*                            .prettierrc* (preserved)
packages/foundation/config/typescript  same shared config owner
apps/*, packages/*, tools/*             same layout and public contracts unless owner approves
scripts/repo-tools/module-graph.mjs     candidate .dependency-cruiser.* + focused fixtures
scripts/repo-tools/host-domain-imports  retire only after coverage and import consumers resolved
scripts/repo-tools/affected-check.mjs   native Turbo selection + smallest necessary scope guard
scripts/repo-tools/* lifecycle          retain real Git/custody/recovery safeguards
.github/workflows/{code,docs,maintenance}.yml  same lanes; reconciled task selection and gates
```

Do not consolidate all operational scripts into a new developer framework. Script discoverability is a documentation and ownership problem. Directory moves are optional and separate from removal of root aliases.

## Upstream comparison and qualification

- pnpm [catalogs](https://pnpm.io/catalogs), [workspace protocol](https://pnpm.io/workspaces), [filtering](https://pnpm.io/filtering): native package/version ownership. Catalogs simplify version changes while packages still declare each dep. Pinned pnpm 11.19 capability/behavior needs local verification; latest docs may describe later fixes.
- Turbo [run](https://turborepo.dev/docs/reference/run), [configuration](https://turborepo.dev/docs/reference/configuration), [package types](https://turborepo.dev/docs/core-concepts/internal-packages), [official basic example](https://github.com/vercel/turborepo/tree/main/examples/basic): compact root tasks, native package graph, compiled and just-in-time libraries. `turbo boundaries` is experimental in upstream documentation; no reliance until pinned availability and coverage established. Current docs/main examples are references, not proof for pinned 2.10.13. Inspect actual CLI help and fixtures at the pinned version.
- Nx [module boundaries](https://nx.dev/docs/features/enforce-module-boundaries), [multidimensional tags](https://nx.dev/docs/guides/enforce-module-boundaries/tag-multiple-dimensions): strong project/tag rules and graph; migration cost includes project graph, configuration, CI, caching and ESLint plugin compatibility. No compelling evidence for orchestration migration at 19 manifests. Even Nx requires entrypoint-aware mixed-runtime checks. Reconsider only if native+declarative approach fails at a real invariant, or maintenance cost becomes higher than migration.
- Dependency-cruiser [rules reference](https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md), [maintained examples and source](https://github.com/sverweij/dependency-cruiser): graph with rules for circular/undeclared imports, source paths and type-only edges; lightweight candidate, not installed. Validate pnpm link resolution, TS source mapping, generated/dist exclusions and package-level cycles. License, version and supported Node/ESLint ecosystem checked before adoption. No double graph framework retained indefinitely.
- [Node package exports](https://nodejs.org/docs/latest-v24.x/api/packages.html), [ESLint restricted imports](https://eslint.org/docs/latest/rules/no-restricted-imports), [Next server/client boundaries](https://nextjs.org/docs/app/getting-started/server-and-client-components), [Temporal TypeScript workflows](https://docs.temporal.io/develop/typescript/core-application), [Temporal testing](https://docs.temporal.io/develop/typescript/testing-suite): complementary native boundaries and runtime qualification. Public docs describe capabilities, not repository proof.

## Findings and staged migration

| ID | Evidence and consequence | Owner / target |
|---|---|---|
| H1 | CI code.yml calls absent Web storybook:build; obsolete code check cannot be truthful | MONO with main custodian: reconcile current CI and remove only superseded storybook gate |
| H2 | eslint.config.mjs references obsolete identities; scoped Web lint misses packages/web; custom direct-import rule cannot establish transitive safety | MONO+WEB: qualified boundaries and full active-source checks |
| H3 | host-domain-imports.mjs unconditionally reads deleted apps/game-authority/src, and module-graph imports its stripComments helper | MONO: preserve helper until consumers replaced; no deletion by name |
| H4 | root manifest references missing test:longform and admin:bootstrap-staff implementation files; root-command-surface.test.mjs expects missing tools/chamber/package.json and fixture:import | MONO+owners: reconcile docs/callers and explicit administrative replacement/withdrawal; no substitute privileged command |
| M1 | test:stories absent from tools/api-integration manifest, duplicate Web test aliases, repeated compile in test scripts | MONO+test owners: normalize only with coverage proof |
| M2 | module-graph.mjs reads TS/TSX under src roots, plus selected repo scripts; misses actual Next app paths, other JS and no-manifest tools; hardcoded old Story Engine/SQL roots | MONO: negative fixture coverage; avoid conflating manifest dependency on mixed authn with browser runtime reachability |
| M3 | Zod drift, duplicate shared version declarations | MONO+AI: intentional version alignment/candidate catalogs, no incidental upgrades |
| H5 | db:baseline uses removed flat packages/db/migrations; reset-test-db drops a fixed named DB with force; cannot infer safety from test label | DB+MONO: retire/replace only under native migration authority; no execution during census |

These IDs classify affected scope only, not a new main integration hold or proof of current branch status.

Ordered implementation-plan candidates, **not Ready** until owner ratification, independent readiness review and source refresh. No packet authorizes live operations.

| Candidate / dependencies | Anchors and decided intent | Focused proof and stop conditions |
|---|---|---|
| MONO-E0 (planner evidence, before implementation) | pinned snapshot; full root/script/CI/runbook callers; AST graph of every relevant source; pnpm lock importers; actual current rules and counterpart target interfaces | report exact caller/edge rows; diff against baseline; missing source, ambiguous operational authority or unresolved interface returns to planner. No paid implementation agent research. |
| MONO-P1 (after E0, foundation construction completed and approved) | package.json; .github/workflows/code.yml; root-command-surface.test.mjs; explicitly stale commands/fixtures | prove absent retired targets, current test command existence, caller updates, CI plan and same safety gates. Stop if current successor unclear or active owner changed. No live command execution. |
| MONO-P2 (after E0; no competing manifest/lock edits) | pnpm-workspace.yaml, selected manifests, lockfile; native catalog syntax, same versions, preserve patches/overrides/allowBuilds | compare resolved lock packages/importer peers; frozen install; package closure unchanged; reject unexpected resolution or postinstall permission drift. |
| MONO-P3 (after E0; boundary matrix accepted) | eslint.config.mjs, proposed declarative graph config, existing module-graph/host-domain-imports and negative fixtures; keep current check until equivalent new gate | all fixture matrix cases, actual source graph and Next/Temporal bundle proof; compare old check on meaningful valid/invalid cases; no unresolved resolver false negative, no blanket bypass; stop on mixed-entrypoint ambiguity. |
| MONO-P4 (after P1, P2, P3; native tasks chosen) | turbo.json, relevant per-package test scripts, affected-check, code CI classifier; no redundant builds, preserve JIT hash propagation; affected full fallback and noncached integration | dry task graph; cold/warm build and unit; change authn-web/shared config; staged/dirty/untracked, shallow refs, deletion/rename, missing filter; CI aggregate behavior, prove correct task selection and no paid/live action. Stop for unexpected test loss. |
| MONO-P5 (after P1-P4 and counterpart ratification) | root aliases and owner runbooks; old graph/check adapters, tests and docs with complete callers | no remaining active callers or uncovered guarantee; keep recovery with explicit owner/scope; smoke help/read-only tasks only; native qualification owner handles operational proof. |

Only P1's exact missing-target fixes may become independently ready earlier if the latest source and relevant caller subset are fully verified and custodian releases shared files. Other tasks are bounded planning candidates, not an instruction for executor to resolve architecture. Concrete packet task files, exact edit algorithms, source/negative tests and acceptance commands follow ratification under repo standards.

## Coordination and open decisions

- WIKI-D01 owns documentation semantics and inventory. MONO owns invocation/task placement. Keep link/content/change guard/retirement reports until their purpose and replacement agreed; avoid duplicate reports and any new wiki engine.
- DEV-D01 owns dev-slot/custody/Tilt/native dev entrypoint and host repair. INFRA-D01 owns deployment, Helm/Gateway, release target and credential guards. OBS owns telemetry operations. MONO does not select native operation syntax or remove recovery safeguards without their contracts.
- DB-D01 owns explicit migration/check:schema and integration credentials; no application startup DDL, no destructive recovery by default. AI-D01 owns real model/agent/workflow boundaries; DOC/OBJ/CACHE own public interfaces. WEB/API own pure contract and server-side imports. Ask counterparts to provide actual public entrypoints, runtime classes, integration proof conditions, and obsolete-route authority; acknowledgements not yet received in this session.
- Selection recommendation: pnpm/Turbo retained; catalogs only for intentional common versions; declarative graph candidate qualified before replacement; Nx deferred. Owner ratification still requires complete caller census, version-matched tool qualification, actual source graph and confirmed counterpart contracts. No arbitrary target number of scripts.

Evidence: complete tree and 83 root script keys, 19 workspace manifests, key source/CI/config entrypoints inspected, source links immutable at baseline. All 83 dispositions proposed. No runtime tests, installs, builds, scripts, live operations or source changes. Local dirty work and exhaustive call graph unverified. Next checkpoint: source refresh + full census + targeted native/declarative proof on isolated fixtures under explicit authority, then ratification and implementation-ready packets. Do not count this draft as readiness or owner approval.
