# MONO-D01 | Refreshed command inventory and tooling disposition checkpoint

Source baseline `a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6`; owner census `e5f160d129e33833d0dfa5a35b26247117bc8fbe` recorded 76 root scripts, 22 non-root manifests, 306 tracked scripts/tools files, 4,586,722 bytes. Current refresh `baab6829d29e4b37128cd98f9e402491eed37d2b`: 76 root scripts, 22 non-root manifests, 302 scripts/tools files, 4,541,763 bytes (untruncated Git tree); HOR-LEG-01 removed four gameplay-tool files and added four absence assertions. Actual manifest source unchanged since real proof baseline. Command/consumer notes combine current reads and historical SCRIPT-INVENTORY / SOURCE-CENSUS anchors; full semantic/indirect-caller census remains incomplete. Earlier lexical 262 matched paths/44 unmatched is historical, not deletion authority. [Real proof](WAVE-VII-REAL-PROOF.md) records actual graph/cache/closure evidence. No arbitrary script executed to discover purpose.

## Root commands (76)

Legend: K keep, I improve, C consolidate, P replace, L relocate/document, R recovery-only, T retire/delete after proof. O local output, W writes, LIVE operational effects, S credentials/target scope, D potential destruction. Paths `rt/` mean `scripts/repo-tools/`, `inf/` mean `infra/`. Tests and commands not recently executed are unqualified, even when source is complete. Consumers given are known examples/owners, not an exhaustive fresh call graph.

| Command | Entrypoint / actual purpose, effects | Known consumers / reliability / proposal |
|---|---|---|
| obs:connect | inf/platform/observability/connect.mjs; cluster inventory, Grafana secret/forwarding LIVE/S | OBS/INFRA, offscreen adapter; L/P guarded native kubectl port-forward only after custody |
| obs:upgrade | inf/platform/observability/upgrade.mjs; upgrade custody/revision/forward LIVE/S | OBS/INFRA; P native Helm only with refusal/effect parity |
| offscreen | rt/offscreen.mjs; operator dispatcher, old launch routes LIVE/S | DEV/INFRA, old adapters; R/P remove obsolete normal launch, preserve recovery |
| dev | scripts/dev.sh dev -> dev-actions.sh; owned DB health, upstream Turbo build, foreground API/Web LIVE/O | DEV/runbook, accepted source; K, update native task invocation if selected |
| dev:setup | scripts/dev.sh setup; per-checkout Docker context/ports/identity env W/S | DEV; K preserve role config and ownership |
| dev:db | scripts/dev.sh db; selected Compose PostgreSQL start/wait LIVE/S | DEV; K |
| dev:service | scripts/dev.sh service; Redis/Temporal setup/up/ps/logs/stop/restart LIVE/W/S | DEV E2, actual command present; K, OBJ extension held |
| dev:migrate | scripts/dev.sh migrate; explicit native migration with migrator role LIVE/DDL/S | DEV/DB; K uncached, preserve target role, migration history |
| dev:stop | scripts/dev.sh stop; owned DB stop, volume kept LIVE | DEV; K |
| dev:legacy:status | tools/dev-environments/src/cli/dev-tilt.mjs status; legacy observation LIVE/S | DEV recovery; R held |
| dev:legacy:stop | same stop; legacy resource stop LIVE/S | DEV recovery; R held |
| build | turbo run build; dependency builds O | CI, DEV, agents; K stable alias, selected orchestrator after proof |
| typecheck | turbo run typecheck; TS/Next typegen O | CI; K, fix owned outputs/cache |
| test | turbo run test; full package unit/default tasks O | developers/affected; K, classify true resource suites |
| test:fast | turbo run test:fast --filter=@offscreen/web; duplicate Vitest O | CI, root fixture, affected; C after identical coverage/task prerequisites |
| test:db | package DB build + integration; actual isolated PostgreSQL LIVE/DDL/S | code.yml DB lane; K until migrated, never cache |
| test:auth | Turbo build api-integration + named auth suite O/loopback | CI identity; K until exact equivalent package command, no unnecessary DB |
| repo:brief | rt/brief.mjs; Git/work orientation, optional maintenance report O | agents/root fixture; K/I retain human navigation, verify current selection truth |
| repo:snapshot:chatgpt | rt/chatgpt-snapshot.mjs; committed snapshot/archive/index O/S | CHATGPT.md; K preserve HEAD-only/exclusions/manifest, no secrets |
| repo:snapshot:chatgpt:test | snapshot fixture Node test O | snapshot proof; L tooling test group after coverage |
| repo:docs-health | rt/docs-health.mjs; docs/ledger/checkpoint links O | snapshot, WIKI; C conditional, distinguish lifecycle checks |
| repo:maintenance | rt/maintenance.mjs; freshness/lifecycle strict or advisory report O | maintenance.yml direct --strict; K, not deletion authority |
| repo:maintenance:test | work-selection/maintenance/archive-changes node tests O | lifecycle proof; L test group |
| repo:code-health | rt/code-health.mjs/core; Git/source size/growth/style diagnostics O | code-quality/repo-health; I keep advisory, avoid duplicate ESLint, audit stale owner pointer |
| repo:code-health:test | code-health.test.mjs O | code-health proof; L tooling test group |
| repo:observatory | rt/repo-observatory/collect.py; committed Git history offline HTML O/S | owner analytics; K optional, not default CI |
| repo:observatory:test | repo-observatory/test_collect.py temp Git fixtures O | observatory proof; L optional test group |
| repo:module-graph | rt/module-graph.mjs/core; TS AST, workspace imports/exports, cycles, SQL closure O | architecture rules, tool docs; P native project + file rules only after parity; stale identities |
| repo:module-graph:test | module-graph.test.mjs O | policy fixtures; P preserve meaningful negative tests, retire obsolete cases only |
| repo:host-domain-imports | rt/host-domain-imports.mjs; old host regex guard O | old graph imports stripComments; T after helper removal/migration; missing game-authority src, prior ENOENT |
| repo:host-domain-imports:test | host-domain-imports.test.mjs O | legacy guard fixtures; T after current replacement proof |
| wiki:health | rt/wiki-health.mjs; wiki links/headings/metrics/issues O | WIKI/snapshot; K/I owner semantics |
| wiki:content-health | rt/wiki-content-health.mjs; document review signals O | WIKI; K/I advisory only |
| wiki:graph | rt/wiki-health.mjs --graph O | WIKI; C into health --graph if callers migrated |
| wiki:bench:static | rt/wiki-bench-static.mjs; frozen offline retrieval evaluation O | WIKI evidence; L optional |
| wiki:change-guard | rt/wiki-change-guard.mjs; read-only plan/close scope guard O | planner/WIKI; K preserve boundary |
| wiki:find | rt/wiki-find.mjs; text section retrieval O | human/agent/root fixture; K navigation not authority |
| wiki:read | rt/wiki-read.mjs; exact section/outline/routing O | human/agent/root fixture; K |
| lint | eslint . --max-warnings 0; source check O | developers/root fixture; K, full CI only clean baseline |
| lint:web | eslint grouped Web/app TS(X) globs O | CI; C after full production lint parity |
| lint:web:negatives | rt/web-lint-negatives.mjs; production rule fixtures O | CI; K A2 repaired; strengthen closure separately, not false skip |
| format | prettier --write .; rewrites eligible source W | developers; K explicit write |
| format:check | prettier --check . O | CI; K |
| workload:check | node --test infra/workloads/tests/*.test.mjs O | INFRA; L/P precise native chart checks after retirement |
| stack:preflight | rt/stack-preflight.mjs; Docker/Kind/Helm/context/resources LIVE observation | stack/acceptance; P native targeted checks, retain refusal |
| stack:status | rt/stack.mjs status; old health observation LIVE/S | offscreen/acceptance; R/P target-specific native status |
| stack:down | rt/stack.mjs down; release teardown LIVE/D | INFRA; R scoped only, no execution during census |
| stack:acceptance | rt/stack-acceptance.mjs; check/cold/warm/live qualification LIVE | INFRA; P native exact smoke/qualification, custody |
| stack:acceptance:test | stack-acceptance.test.mjs O | refusal/evidence tests; L/P preserve relevant guarantees |
| infra:plan | inf/environments/infra-cli.mjs plan; profile preview LIVE observation | offscreen/INFRA; P truthful native Helm render/diff |
| infra:up | same up; mutate platform LIVE/S | INFRA; R/P native explicit install, no old estate reactivation |
| infra:status | same status; platform inventory LIVE/S | INFRA/offscreen; P native status |
| infra:postgres | inf/platform/postgres/topology-cli.mjs; topology operations LIVE/S | INFRA/DB; R, preserve exact role/custody |
| infra:repair | rt/repair-docker-desktop.ps1; Windows Docker process/socket repair LIVE/D/S | INFRA recovery; R not routine, retain explicit owner guards |
| infra:verify | inf/verification/verify.mjs; scenario diagnostic runner O/LIVE | verification adapters/INFRA; C/P source checks vs native live proof |
| infra:monitor:status | inf/monitoring/report.py status; local historical state O/S | OBS/INFRA; L optional |
| infra:monitor:report | same report; resource spans/clock jumps O/S | OBS/INFRA; L useful optional |
| infra:monitor:export | inf/monitoring/export.py; bounded incident export W/S | OBS/INFRA; L preserve redaction |
| infra:render | inf/platform/common/cli.mjs render --format yaml O | INFRA; P helm template with explicit profile |
| lint:quality | eslint --config eslint.quality.config.mjs . --max-warnings 0 O | changed-code-quality/rules; C after clean baseline, no blanket suppression |
| repo:commit:check:test | check-commit-message.test.mjs O | commit policy; L tooling test group |
| repo:hooks:install | rt/install-git-hooks.mjs; local core.hooksPath write W | commit policy; K/L bootstrap, preserve refusal |
| repo:commit:check | rt/check-commit-message.mjs; exact message file validation O | hooks/handoff engine direct; K underlying policy |
| repo:cursor-usage | rt/cursor-usage-window.mjs; local CSV statistics O/S | owner optional; L separate optional tool |
| repo:cursor-usage:test | cursor-usage-window.test.mjs O | optional analytics proof; L |
| repo:retirement | rt/retirement-health.mjs; age/ledger/SHA/backlinks O | repository structure; K advisory, never auto-delete |
| repo:archive-candidates | retirement-health.mjs --paths; candidate paths O | retirement workflow; C into explicit flag only after caller migration |
| repo:retirement:test | retirement-health.test.mjs O | lifecycle proof; L |
| repo:change-branch | rt/change-branch-guard.mjs; commissioned branch/target ancestry O | lifecycle/agents; K safety, not Nx replacement |
| repo:change-branch:test | change-branch-guard.test.mjs O | refusal proof; L |
| repo:change-lifecycle | rt/change-lifecycle.mjs; target lock/integrate/ledger/archive/worktree custody W/D | lifecycle, same join convention as handoff; K preserve |
| repo:change-lifecycle:test | change-lifecycle.test.mjs O | temp Git refusal proof; L |
| repo:code-quality:changed | rt/changed-code-quality.mjs; select changed TS then lint O | quality rules; C native scope when safe, until baseline clean |
| repo:code-quality:changed:test | changed-code-quality.test.mjs O | selection proof; L/T after equivalent native mechanism |
| repo:affected | rt/affected-check.mjs; Git scope, Turbo dry plan and dispatch O | CI classifier imported, agents; P native affected, retain fail-closed fallback and exact caller semantics |
| verify | tools/verification/runner/cli.mjs; catalog/plan/execute/report O/LIVE | INFRA/verification; C/P narrow resource fixtures rather than universal executor; cache suite removed |

A1 removed test:stories, test:focus, test:longform, db:baseline, db:reset:test, admin:bootstrap-staff; actual focused-integration.mjs, baseline.mjs, reset-test-db.mjs removed. No resurrection. DEV added dev:service, net 81 -> 76 since frozen census. Prior A2 Web rule repair preserved; actual eslint config still contains removed family paths, e.g. packages/game, packages/workflows, packages/lab-interface: remove only proven obsolete branches, not useful deny rules for old imports.

## Workspace commands (22 manifests)

`B` build, `T` typecheck, `U` test. Commands are literal or clearly abbreviated below; full literal command strings are produced by companion census. `tsc` outputs package tsconfig directory; test aliases with repeated build retain direct caller safety until B2 proof. Named unit tests are presumed intended offline but actual external resource usage requires source/receipt qualification. Schema generation is write, integrations may mutate disposable resources, not cacheable. All package owners must concur.

| Workspace | Actual scripts / behavior | Disposition/consumer |
|---|---|---|
| apps/api | B tsc -p tsconfig.json; dev,dev:host bash ../../scripts/dev.sh api; start same api-start; T tsc --noEmit; U pnpm run build && node --test test/*.test.mjs | DEV/CI, API composition tests; B2 duplication conditional |
| apps/web | dev,dev:host bash ../../scripts/dev.sh web; B next build; T next typegen && tsc --noEmit; U/test:fast vitest run; test:watch vitest | Next native; consolidate aliases, no own Next build for unit tests |
| apps/worker | B tsc; T tsc --noEmit; U build + node --test test/*.test.mjs; start node dist/main.js | keep skeleton; no activation |
| ai/agents | B tsc; T tsc --noEmit; U node --test test/unit/*.test.mjs | AI, Models dev consumer; B2 build prerequisite |
| ai/models | B tsc; T tsc --noEmit; U node --test test/unit/*.test.mjs; typecheck:openrouter/proposal/agent-turn/agent-durable use named tsconfig.*-test.json; test:openrouter, test:proposal, test:agent-turn, test:agent-durable, test:generation | provider-free isolated namespace tests as defined; timeout, env -i, unshare --net; durable explicitly TEMPORAL_CLI and loopback; never weaken sandbox/receipt/qualification; no default paid calls |
| commerce/entitlements | B tsc; T tsc --noEmit; U pnpm run build && node --test dist/test/unit/*.test.js | commerce; clean owned dist first in B2 |
| commerce/usage | B tsc; T tsc --noEmit; U tsc && node --test dist/test/unit/*.test.js; test:integration tsc && node --test --test-concurrency=1 dist/test/integration/*.integration.js | DB owner + usage; keep serialized isolated integration |
| domain/content-packages | B tsc; T tsc --noEmit; U build + node --test test/*.test.mjs | content owner; no legacy resurrection |
| domain/storyteller | B/T/U/test:integration same usage | Wave V source, preserve schema and native proof |
| foundation/cache | B tsc; T tsc --noEmit && tsc --noEmit -p tsconfig.test.json; U tsc, rm -rf build/cache-tests, tsc -p tsconfig.test.json, unit/public exports tests, declaration tsc; test:integration same compile then integration test glob | dedicated output owner; no arbitrary deletion, keep public declarations and real Redis proof |
| foundation/config | no scripts, exports TS base config | no fake task; hash propagation required |
| foundation/db | B/T/U/test:integration same usage | CI DB job; DDL/role/fence/rollback proof uncached |
| foundation/object-storage | B tsc; T tsc --noEmit; U build + node --test test/unit/*.test.mjs | OBJ provider/native proof separate |
| foundation/observability | same object-storage | OBS; no runtime credentials/exports exposure |
| foundation/text-versioning | B tsc; T tsc --noEmit; U build + node --test test/unit/*.test.mjs test/integration/*.test.mjs | DOC/OBJ; determine real integration effects before cache |
| platform/authn | B tsc; T tsc --noEmit; U tsc && node --test dist/test/*.test.js; schema:generate auth generate --config scripts/auth.generate.ts --output src/db/tables.ts --yes | generated schema explicit write, keep review/role custody |
| platform/document-collections | B/T/U/test:integration same usage | Wave V; preserve native DB and storage semantics |
| web/authn | T tsc --noEmit; U/test:fast vitest run | JIT, schema-only; no fake build, remove duplicate only after proof |
| web/design-system | T tsc --noEmit; U/test:fast vitest run | JIT, no fake build, preserve UI tests |
| tools/api-integration | B tsc; T tsc --noEmit; U node --test dist/test/*.test.js; test:integration four explicit auth-options/auth-config/auth-email-disabled/bootstrap dist test files | identity job, exact app test entrypoints; no production app import exception |
| tools/db-migrations | B tsc; T tsc --noEmit; U compiled tests + scripts/rolling-guards.test.mjs; check:schema Turbo upstream build + scripts/check-schema.mjs; check:history node scripts/check-history.mjs; review:change node scripts/review-change.mjs; generate check-history then drizzle-kit generate | DB tool, preserve canonical registry, role/DDL/history/rolling checks, explicit writes |
| tools/verification | no scripts, manifest has no current dependencies | resource fixtures/runner direct CLI; inspect real dependencies before retain |

## Physical census and exact replacement candidates

Untruncated current Git tree: 3,111 entries. `scripts/` 124 tracked files, 1,372,537 bytes; `tools/` 178 files, 3,169,226 bytes; combined 302 files / 4,541,763 bytes. All include docs/fixtures/tests. Counts not code lines. Historical owner-operated exact path enumeration remains evidence; fresh counts from current tree.

| Group | Files / bytes | Proposed disposition and proof |
|---|---:|---|
| scripts/check_docs.py, dev.sh, dev-actions.sh | 3 / 32,848 | K docs and thin guarded DEV native host launcher; current CI/runbook calls |
| scripts/repo-tools | 121 / 1,339,689 | mixed; four gameplay tools already retired, individual group findings below |
| tools/api-integration | 17 / 435,283 | keep actual auth suite; D08 native scripts/tests recovery/retirement candidates; 18 native Turbo relative/undeclared diagnostics, resolve owner/caller obligations rather than exempt |
| tools/db-migrations | 17 / 164,244 | keep explicit registry/auth/collections/storyteller/usage tables, canonical-snapshot, checks and fixtures; no mass move or history deletion |
| tools/dev-environments | 119 / 2,307,062 | legacy Tilt/slot machinery ~50% all footprint; recovery-only status/stop until DEV/INFRA/repo-health agreement, no broad removal yet |
| tools/verification | 25 / 262,637 | postgres/redis fixture adapters may merit preservation; obsolete universal runner/catalog conditional; 10 Turbo boundary diagnostics; INFRA owner/caller resolution required |

**Large graph and dispatch machinery (priority C).** `module-graph.mjs` 1,594 lines, 45,974 bytes, actual anchors `scanModuleGraph` :148, `buildModuleGraph` :195, specifier collection :476, export :536, require :586, DB checks :722/:747, SQL-free reachability :852/:908, classifySpecifier :933, relative :1074, source enumeration :1400/:1432, loadPackages :1449; `module-graph-core.mjs`, graph tests; historical constants story-engine root/debt at :100/:103, current obsolete host `stripComments` import :20. Old census recorded false SQL-free closure from whole authn manifest; not rerun at new head. Replace meaningful generic graph functions with native graph/declarative rules and actual exports; preserve specific invariants as focused negative tests. Retire module-graph family and obsolete host-domain-imports once coverage and JSON/caller migration proven. Current host guard reads missing apps/game-authority/src, not executed; previous ENOENT is historical evidence. Do not blanket-delete old names in negative rules: deliberate denial of retired names remains useful.

`affected-check.mjs` 726 lines (unchanged blob since prior source census): `isRootGlobalInput` :27, manifest/source path handling :40/:60, scope selection :80, args :160, dry-plan parser :177, dry graph :214, resolve tasks :271, execute :365, collectGitScopeState :483, CLI :618. Real Turbo/Nx affected UI/config/rename task selection agrees; tested Nx global Node pin coverage exceeds current Turbo configuration. Recommend replacing much of this with selected native affected, but preserve explicit ref validation/full fallback, dirty/untracked semantics and global/deleted/renamed manifests. `ci-change-scope.mjs` 240 lines distinct CI classifier, not duplicate entire native task graph. Keep minimal non-workspace operational/docs/aggregate classification if actual need. Replace affected dispatcher only after exact parity. `root-command-surface.test.mjs` and code.yml are known contracts. No source changes.

**Code quality and developer observatory (priority D):** `code-health.mjs` 623 lines plus `code-health-core.mjs` 35,156 bytes and test; Git baseline, top directory/file, AST metrics, changed/new checks. Keep useful report and historical growth, consolidate duplicate style gating with ESLint; old code-architecture-health design pointer needs current owner resolution. `changed-code-quality*.mjs` transitional changed lint route. `repo-observatory/{collect.py,dashboard.html,intelligence.js,ui.js,test_collect.py}` independent offline Git history matrices; retain value, ignored output, no secrets. `cursor-usage-window*` optional analytics, not CI. Do not mistake reporting for policy or package/task graph.

**Lifecycle and collaboration:** `chatgpt-handoff.py` current engine, `chatgpt-snapshot*.mjs`, `parallel-workspace-test.py`, `session-notes.py`, `brief*`, `change-branch-guard*`, `change-lifecycle*`, `change-paths.mjs`, `archive-changes*`, `work-selection*`, `maintenance*`, `retirement-health*`, commit validator/hooks. Keep live guards, exact target lock, Git artifact provenance, tests. Nx does not replace custody. `docs-health`, `knowledge-health`, wiki-core, wiki health/read/find/bench/change-guard and fixtures: WIKI owns, simplify only after comparing exact semantics and consumers. `process.mjs` and `node-user-info-shim.cjs` inspect actual indirect imports before deciding. `check-dxk05-ci-guards*`, `check-lab-manifests*`, `infra-layout.test`, `docs-workflow-paths.test`, `root-command-surface.test`, `web-lint-negatives` current/recovery policy checks; migrate in lockstep with exact scope. Do not remove merely because no root alias.

**Historical live/operational commands:** `offscreen*`, `stack*`, `headlamp-kubeconfig*`, `repair-docker-desktop.ps1`, `testlab-*`, `agent-trace*` require actual consumer/owner adjudication. Funding/grant, repair, launch, topology and DB effects are high risk; keep recovery routes scoped, do not execute. Gameplay tooling `story-play.mjs`, `story-session-report.mjs`, `story-session-report.test.mjs`, `plan-storyteller-saved-repair.mjs` retired in [HOR-LEG-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--hor-leg-01-retire-gameplay-tools/ISSUE.md), source squash `50184adf6ed5658e88868c4d43150c84b42ec47c`; focused 2/2 local integration reported, no independent runtime proof. New diagnostics belong to current Administration/DUR/Story Play owners, not compatibility executables. DEV legacy slot/allocator/watch/D08 and tool fixture paths still need exact recovery closure and resource observations before retirement.

## Changed paths since original frozen source census

Compared tracked blob identities against `3f3b228d05951c823bab6bc1f717b13518e069b3`. Added scripts/dev-actions.sh; modified scripts/dev.sh; repo-tools README, chatgpt-handoff.py, module-graph.mjs, parallel-workspace-test.py, root-command-surface.test.mjs, web-lint-negatives.mjs. api-integration README, manifest, test README/bootstrap test modified. db-migrations manifest, rolling guards, registry index, schema baseline and identity test modified; added registry collections/storyteller/usage. verification manifest, runner catalog/catalog.test/cli/cli.test/execute/execute.test/plan/plan.test/report.test modified. Removed baseline.mjs/focused-integration.mjs/reset-test-db.mjs, verification cache adapter/test/manifest. Unchanged blob != unchanged consumers or current behavior. Original detailed caller/source census remains evidence at old SHA, not a fresh guarantee.

## Completion condition

Review actual remaining call sites (CI, docs/runbooks, rules, tests, imports/require/spawn, aliases, indirect config, current branches). Full semantic review of 302 current files and indirect callers is NOT complete. Preserve historical counts/anchors as evidence. Native Authn closure and task/cache comparison completed; full policy, lock/packaging and caller closure remain open. No destructive operation or root/lock/CI change. Reconcile source-health, DEV, INFRA and WIKI; obtain owner explicit disposition before removing recovery, funding, migration, custody or qualified tests. Candidate not Ready.
