# MONO-D01 | Root command | Actual entry/operation | Purpose, prerequisites and side effects | Known caller / owner | Disposition |
|---|---|---|---|---|
| `obs:connect` | `inf/platform/observability/connect.mjs` | `runObservabilityConnect`: operational inventory, custody, Grafana secret/forwarding; selected cluster, kubectl/Helm, loopback; LIVE/S | offscreen adapter; OBS/INFRA; 8 candidate anchors | L? native port-forward or retained operational runbook; preserve custody and no credential logging |
| `obs:upgrade` | `inf/platform/observability/upgrade.mjs` | `runObservabilityUpgrade`: mutation custody and pending receipt, revision, forwards; cluster/Helm/host; LIVE/S | OBS/INFRA; ?; 11 candidate anchors | P? native Helm route only after upgrade/refusal equivalence |
| `offscreen` | `rt/offscreen.mjs` | operator dispatcher; obsolete dev/release verbs still delegate to legacy entrypoints; R/O or LIVE | DEV/INFRA; 29 candidate anchors | R/P? withdraw obsolete launch advertisements after recovery-owner agreement; preserve status/stop |
| `dev` | `bash scripts/dev.sh dev` | verify owned Compose DB health; build upstream dependencies once; host API and Web; no DDL; LIVE/O | DEV terminal disposition, development runbook; 71 candidate anchors | K, native accepted host route |
| `dev:setup` | `bash scripts/dev.sh setup` | per-checkout local config, explicit ports/context; ignored role-separated env files; W/S | DEV; 27 candidate anchors | K |
| `dev:db` | `bash scripts/dev.sh db` | explicitly start selected Compose PostgreSQL, wait healthy; LIVE/S | DEV; 28 candidate anchors | K |
| `dev:migrate` | `bash scripts/dev.sh migrate` | build DB and run native migration CLI using explicit migrator env; LIVE/DDL/S | DEV/DB; 31 candidate anchors | K, preserve target and role guards |
| `dev:stop` | `bash scripts/dev.sh stop` | stop selected Compose DB, preserve volume; LIVE | DEV; 54 candidate anchors | K |
| `dev:legacy:status` | `tool/dev-environments/src/cli/dev-tilt.mjs status` | legacy slot status, live observation | DEV recovery; 23 candidate anchors | R, held |
| `dev:legacy:stop` | `tool/dev-environments/src/cli/dev-tilt.mjs stop` | stop selected legacy slot; LIVE | DEV recovery; 21 candidate anchors | R, held |
| `build` | `turbo run build` | workspace builds/dependency graph; Node/pnpm/deps; O | CI-code; Agent; 14 candidate anchors | K |
| `typecheck` | `turbo run typecheck` | TS checks with upstream build; Next typegen; O | CI-code; 6 candidate anchors | K |
| `test` | `turbo run test` | package tests incl own duplicate builds, no provider calls; O | affected-check/default; CI uses direct filtered Turbo; 17 candidate anchors | K, normalize tasks after coverage mapping |
| `test:fast` | `turbo run test:fast --filter=@offscreen/web` | duplicate Web Vitest command; O | code.yml:76, root-command fixture, affected-check; 19 candidate anchors | C: native test filter with task prerequisites and same coverage after proof |
| `test:db` | build @offscreen/db then `test:integration` | real DB suite; explicit disposable DB and expected role/database; O/LIVE | CI-code database lane; 5 candidate anchors | L? package integration task; preserve role/custody, never cached |
| `test:auth` | Turbo build api-integration then package `test:integration` | auth options/config/email-disabled/bootstrap tests; build closure and test setup; O, possible DB fixture | tools/api-integration; CI identity uses separate command; 3 candidate anchors | L? migrate exact coverage, no identity proof loss |
| `test:stories` | Turbo build api-integration then package `test:stories` | second task absent in current package manifest; may build before failing; O | ? old domain; 5 candidate anchors | T, broken target |
| `test:focus` | `rt/focused-integration.mjs` | removed integration targets and obsolete DB reset before test invocation; D | legacy Web E1/DB; 11 candidate anchors | T: withdraw launch; keep historical evidence in Git |
| `test:longform` | `rt/longform-acceptance.mjs` | file absent; invocation fails | ? historical story; 3 candidate anchors | T, broken target |
| `db:baseline` | `rt/baseline.mjs` | obsolete flat migration path; destructive generated SQL rewrite; W/D | DB historical; 8 candidate anchors | T: withdraw executable route; preserve reviewed migration history |
| `db:reset:test` | `rt/reset-test-db.mjs` | drops fixed local database with FORCE, recreates then invokes removed migrate script; D/S | focused-integration.mjs; 5 candidate anchors | T: withdraw executable route, no live execution; DB custody |
| `admin:bootstrap-staff` | `rt/admin-bootstrap-staff.mjs` | file absent; former privileged operation | ? admin historical; 3 candidate anchors | T, broken target; no replacement without admin design |
| `repo:brief` | `rt/brief.mjs` | Git checkout/current work routing, optional maintenance report; R/O | root-command fixture; Agent; 18 candidate anchors | K? useful orientation; verify with WIKI |
| `repo:snapshot:chatgpt` | `rt/chatgpt-snapshot.mjs` | committed HEAD-only tar/index/manifest, excludes dirty files, temporary files/out; Git/tar, optional wiki deps; O/S sharing | CHATGPT.md; snapshot runbook; 16 candidate anchors | K, preserve exclusion and provenance |
| `repo:snapshot:chatgpt:test` | Node test `rt/chatgpt-snapshot.test.mjs` | temp fixtures; O | ? snapshot proof; 2 candidate anchors | L into owning tooling test group |
| `repo:docs-health` | `rt/docs-health.mjs` | advisory Change checkpoint/ledger/knowledge links; R/O | Structure; snapshot imports; 13 candidate anchors | C? WIKI + maintenance overlap; retain exact snapshot contract |
| `repo:maintenance` | `rt/maintenance.mjs` | lifecycle/freshness report, `--strict`, writes ignored report JSON; Git history; O | CI-maint direct; Structure; 17 candidate anchors | K, keep strict lifecycle and report distinctions |
| `repo:maintenance:test` | Node test work-selection/maintenance/archive-changes | lifecycle and archive selection temp fixtures; O | ? Agent; 1 candidate anchors | L into tooling tests; no deletion authorization |
| `repo:code-health` | `rt/code-health.mjs` | Git/FS source size/growth/naming diagnostics; baseline for strict-new; R/O | Structure; code-quality rule; 16 candidate anchors | K? report useful, remove overlapping style gates only with evidence |
| `repo:code-health:test` | Node test `rt/code-health.test.mjs` | source-health fixtures; O | ?; 1 candidate anchors | L into tooling tests |
| `repo:observatory` | Python `rt/repo-observatory/collect.py` | committed Git-tree history explorer/HTML ignored report; Python/Git; O/S sharing | tooling README; 2 candidate anchors | L? optional analytics, not routine CI |
| `repo:observatory:test` | Python `rt/repo-observatory/test_collect.py` | temp Git fixture proofs; O | tooling README; 2 candidate anchors | L into owning optional tooling test group |
| `repo:module-graph` | `rt/module-graph.mjs` | TS AST, manifest/exports, undeclared imports, cycles, SQL closure, retired domain rules; Git/TS; R/O | Structure, architecture law; 19 candidate anchors | P? declarative established tool + native export proof; parity before removal |
| `repo:module-graph:test` | Node test `rt/module-graph.test.mjs` | graph fixtures incl historical ownership rules; O | tooling README; 2 candidate anchors | P? migrate live invariants to new fixtures; retire obsolete cases only |
| `repo:host-domain-imports` | `rt/host-domain-imports.mjs` | obsolete application ownership guard, ENOENT on deleted app; R/O | module-graph imports stripComments; 3 candidate anchors | T after moving small helper or replacing its caller and proving current import gate |
| `repo:host-domain-imports:test` | Node test `rt/host-domain-imports.test.mjs` | old host guard fixture; O | ?; 1 candidate anchors | T? with guard and replacement negative evidence |
| `wiki:health` | `rt/wiki-health.mjs` | links/heading graph, ignored metrics/issues/DOT output; Git/parser; O | Structure; snapshot import; WIKI; 22 candidate anchors | K? WIKI owns semantics |
| `wiki:content-health` | `rt/wiki-content-health.mjs` | document review signals, changed/self-test options, ignored JSON; O | Structure; WIKI; 13 candidate anchors | K? not semantic truth or auto-rewrite |
| `wiki:graph` | same `wiki-health.mjs --graph` | graph report/display alias; O | Self; WIKI; 7 candidate anchors | C? into `wiki:health --graph` |
| `wiki:bench:static` | `rt/wiki-bench-static.mjs` | offline retrieval benchmarks frozen datasets, ignored reports; O | tooling README evidence; WIKI; 6 candidate anchors | L? keep optional benchmarks with WIKI |
| `wiki:change-guard` | `rt/wiki-change-guard.mjs` | read-only plan/close scope and baseline guard; Git/history; R/O | Self; WIKI/Planner; 32 candidate anchors | K? preserve plan/close checks if still applicable |
| `wiki:find` | `rt/wiki-find.mjs` | static section retrieval; parser and Git routing; R/O | root-command fixture; WIKI; 14 candidate anchors | K? useful navigation; not authority |
| `wiki:read` | `rt/wiki-read.mjs` | exact heading/line read, outline/routing; R/O | root-command fixture; WIKI; 11 candidate anchors | K? useful navigation |
| `lint` | `eslint . --max-warnings 0` | root lint config, all discovered files; R/O | root-command fixture; 3 candidate anchors | K, normal code CI gate after baseline reconciliation |
| `lint:web` | ESLint `apps/web/**/*.{ts,tsx}` and `packages/web/**/*.{ts,tsx}` | broad globs but plugins/rules only app block; R/O | CI-code; 5 candidate anchors | C into root lint, correct grouped Web scope |
| `lint:web:negatives` | `rt/web-lint-negatives.mjs` | all four fixture paths deleted, obsolete API prefix | CI-code:70; 2 candidate anchors | P: real current boundary positive/negative fixtures; no skipped gate |
| `format` | `prettier --write .` | modifies all nonignored eligible files; W | developer; 1 candidate anchors | K; mechanical formatting separate from behavioral edits |
| `format:check` | `prettier --check .` | root format check; R/O | CI-code; 5 candidate anchors | K |
| `workload:check` | Node test `infra/workloads/tests/*.test.mjs` | old workload chart source checks; fixture prerequisites; O | INFRA; ?; 2 candidate anchors | L? native chart/source validation after INFRA retirement mapping |
| `stack:preflight` | `rt/stack-preflight.mjs` | release context, Docker/Kind/kubectl/Helm, loopback/memory probes; R/O live | root-command fixture, stack/acceptance imports; 27 candidate anchors | P? native targeted checks; retain wrong-context and unsafe-resource refusal |
| `stack:status` | `rt/stack.mjs status` | live health observation/progress; R/O | offscreen adapter; acceptance; 23 candidate anchors | P? native kubectl rollout/status/smoke |
| `stack:down` | `rt/stack.mjs down` | release teardown plan, live target; LIVE/D | root-command fixture; INFRA; 24 candidate anchors | R? explicit recovery with scoped target, not everyday command |
| `stack:acceptance` | `rt/stack-acceptance.mjs` | check/cold/warm with execution switch; release live status; LIVE as authorized | INFRA; Self; 9 candidate anchors | P? release qualification owns concrete smoke/acceptance |
| `stack:acceptance:test` | Node test `rt/stack-acceptance.test.mjs` | argument/target/proof fixtures; O | ?; 1 candidate anchors | L? migrate live invariant tests before retiring |
| `infra:plan` | `inf/environments/infra-cli.mjs plan` | native target/plan preview in inherited controller; host tools; R/O | offscreen adapter; INFRA; 50 candidate anchors | P? native Helm render/diff; preserve truthful plan semantics |
| `infra:up` | same, `up` | `runInfraUp` ensure/mutate platform; LIVE/S | offscreen adapter; INFRA; 56 candidate anchors | P? native infrastructure install with explicit profile |
| `infra:status` | same, `status` | `runInfraStatus` inventory/health queries; R/O live | offscreen adapter; INFRA; 46 candidate anchors | P? native cluster/resource status |
| `infra:postgres` | `inf/platform/postgres/topology-cli.mjs` | topology control, redacted receipts; CNPG/target credentials; LIVE/S depending verb | offscreen adapter; DB/INFRA; 40 candidate anchors | R? preserve rare guarded topology operations until owner review |
| `infra:repair` | PowerShell `rt/repair-docker-desktop.ps1` | Windows-only Docker process stop, local socket/secrets path repair and restart; D/LIVE/S | root-command fixture; INFRA; 3 candidate anchors | R, remove normal alias only once recovery runbook/guards verified |
| `infra:verify` | `inf/verification/verify.mjs` | source scenario catalog and diagnostic runner; Helm/fixtures, possible live scope; O/LIVE | verification adapters; INFRA; 37 candidate anchors | C? split source checks from explicit qualification; no new universal runner |
| `infra:monitor:status` | Python `inf/monitoring/report.py status` | workstation historical monitoring status; local store, possible endpoint queries; R/O/S | monitoring owner; ?; 7 candidate anchors | L? optional observability tooling |
| `infra:monitor:report` | same, `report` | historical spans/clock jumps/resources; local data; R/O/S | monitoring owner; ?; 6 candidate anchors | L? optional observability tooling |
| `infra:monitor:export` | Python `inf/monitoring/export.py` | bounded sanitized incident export, files; O/S | monitoring owner; ?; 4 candidate anchors | L? keep redaction and bounded export |
| `infra:render` | `inf/platform/common/cli.mjs render --format yaml` | platform service rendering, config/profile; R/O | INFRA; ?; 25 candidate anchors | P? native `helm template` per selected chart, explicit target |
| `lint:quality` | `eslint --config eslint.quality.config.mjs . --max-warnings 0` | opt-in stricter curly/no-nested-ternary/no-non-null; R/O | changed-code-quality; code-quality rule; 2 candidate anchors | C? accepted baseline in normal lint, scoped changed route during debt cleanup |
| `repo:commit:check:test` | Node test `rt/check-commit-message.test.mjs` | commit syntax fixtures; O | commit policy; 2 candidate anchors | L into tooling tests |
| `repo:hooks:install` | `rt/install-git-hooks.mjs` | sets local core.hooksPath only; preserves existing unless --force; W | commit policy; 5 candidate anchors | K or L documented bootstrap; never weaken hook |
| `repo:commit:check` | `rt/check-commit-message.mjs` | validate provided message file; R/O | commit policy, handoff engine direct; 11 candidate anchors | K? native hook still uses direct entrypoint |
| `repo:cursor-usage` | `rt/cursor-usage-window.mjs` | local CSV usage statistics; local file; R/O/S | optional owner analysis; ?; 5 candidate anchors | L, optional utility not core engineering |
| `repo:cursor-usage:test` | Node test `rt/cursor-usage-window.test.mjs` | CSV parser fixtures; O | ?; 2 candidate anchors | L into optional tooling test group |
| `repo:retirement` | `rt/retirement-health.mjs` | age/ledger/full-SHA/backlink scan; R/O | Structure; 4 candidate anchors | K? preserve review not deletion authority |
| `repo:archive-candidates` | same `--paths` | JSON candidate paths, not deletion; R/O | Self; retirement workflow; 3 candidate anchors | C? into retirement --paths after consumer update |
| `repo:retirement:test` | Node test `rt/retirement-health.test.mjs` | archive/ledger/backlink fixture proof; O | ?; 1 candidate anchors | L into tooling tests |
| `repo:change-branch` | `rt/change-branch-guard.mjs` | pre-edit commissioned branch/target ancestry check; Git; R/O | Self; Git lifecycle; 10 candidate anchors | K, keep exact target guards |
| `repo:change-branch:test` | Node test `rt/change-branch-guard.test.mjs` | branch/target refusal fixtures; O | ?; 1 candidate anchors | L into tooling tests |
| `repo:change-lifecycle` | `rt/change-lifecycle.mjs` | target lock, integration/ledger/archive/worktree retirement; W/D | Git lifecycle; helper shares lock convention; 9 candidate anchors | K, preserve custody; separate workflow design if ever changed |
| `repo:change-lifecycle:test` | Node test `rt/change-lifecycle.test.mjs` | temp Git lifecycle/refusal tests; O | ?; 1 candidate anchors | L into tooling tests |
| `repo:code-quality:changed` | `rt/changed-code-quality.mjs` | changed/new TS selection against base, invokes scoped ESLint; R/O | Self; quality rule; 6 candidate anchors | C? use native lint/explicit changed paths until full baseline clean |
| `repo:code-quality:changed:test` | Node test `rt/changed-code-quality.test.mjs` | selection tests; O | ?; 1 candidate anchors | L or T after equivalent check |
| `repo:affected` | `rt/affected-check.mjs` | 726-line fail-closed git scope/Turbo dry graph + dispatch, tasks list; O | Self, uses CI classifier; 9 candidate anchors | P? Turbo --affected with explicit refs/full fallback; preserve dirty/deleted/global guards |
| `verify` | `tool/verification/runner/cli.mjs` | plan/catalog/execute for infra/package/app, cache/infra adapters; O/LIVE depending suite | Self; verification owner; 6 candidate anchors | C? prefer package test + specific runbooks; no loss of native qualification gates |

## Workspace scripts (19 manifests)

Standard scripts `build` (`tsc`, except Next), `typecheck` (`tsc --noEmit`, Next typegen before check), `test` are present in 16 workspaces; config and verification have no tasks, Web AuthN lacks build, and the root is not included. Exact per-workspace shape follows. Existing integration tests are not assumed pure from the name.

| Workspace | Scripts (current) | Disposition direction |
|---|---|---|
| `apps/api` | build, dev (tsc-watch), dev:host, start, typecheck, test (build again + node:test) | keep native build/start; DEV chooses watch; remove duplicate compile only with native task prerequisite |
| `apps/web` | dev (fixed loopback API), dev:host, build (Next), typecheck (typegen), test, test:watch, test:fast (Vitest) | keep Next; consolidate identical test aliases; watch local only |
| `apps/worker` | build, typecheck, test (build again + node:test), start | keep skeleton, no forced runtime activation |
| `ai/agents` | build, typecheck, test (unit MJS) | AI owns future boundary; compiled task |
| `ai/models` | build, typecheck, test (unit MJS and absent integration glob) | classify provider-free vs actual integrations before cache |
| `commerce/entitlements` | build, typecheck, test (build + compiled test) | compiled task; no production test imports |
| `domain/content-packages` | build, typecheck, test (build + MJS) | compiled task |
| `foundation/cache` | build, typecheck (incl test config), test (tsc + rm build/cache-tests + test tsc + node:test) | CACHE owner; avoid deleting live/unowned outputs; own test compile output and cache classification |
| `foundation/config` | none; TS base export | keep configuration workspace; no fake build |
| `foundation/db` | build, typecheck, test (tsc + unit), test:integration (tsc + serialized integration) | DB owns credentials/role; no cache for DB integration/migration; no startup DDL |
| `foundation/document-versioning` | build, typecheck, test (build + unit/integration MJS) | DOC owns native integration requirements |
| `foundation/object-storage` | build, typecheck, test (build + MJS unit) | OBJ owns new adapter/proof |
| `foundation/observability` | build, typecheck, test (build + MJS unit) | OBS owns native SDK lifecycle |
| `platform/authn` | build, typecheck, schema:generate, test (tsc + compiled node:test) | generated schema only explicit; no automatic mutations |
| `platform/storyteller-developer` | build, typecheck, test (MJS) | retained manifest; domain/AI owner assesses real consumers |
| `web/authn` | typecheck, test, test:fast (Vitest) | Next transpiled source package, no fake build; remove duplicate alias |
| `tools/api-integration` | build, typecheck, test (compiled), test:integration (four named auth tests) | test-only composition consumer of app; preserve isolation; `test:stories` absent |
| `tools/db-migrations` | build, typecheck, test (compiled + rolling guards), check:schema (Turbo build + node), check:history, review:change, generate (history + drizzle-kit) | DB owner retains exact generation/history/review guards, explicit write |
| `tools/verification` | none; `@offscreen/cache` and redis runtime deps | actual CLI sits under runner; retain only verified useful suites |



## Removed since first census

DEV/INFRA retired root `dev:new`, `dev:reserve`, `dev:attach`, `dev:status`, `stack:up`, `stack:reset` and root/package `db:migrate`. Do not reintroduce. Five new root commands are included above. Native deployment/host source baseline accepted separately; no blanket retirement or live proof claim.
