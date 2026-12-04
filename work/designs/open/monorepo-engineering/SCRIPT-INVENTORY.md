# MONO-D01 | Root command disposition inventory

**Standing:** investigation checkpoint, not a deletion list or a commissioned Change. Source baseline `a2b201ef75e0c94b403b613b0e841d3f8299a4fc`, 2026-12-04. Root manifest: 83 scripts (selection baseline: 84). Every current root key is enumerated below, in manifest order. Direct target existence was checked against the complete recursive Git tree. Entry-point source/selected functions were inspected for the main custom routes; full transitive implementation and all historical/active caller searches remain incomplete. Known caller entries are positive evidence, not proof of exclusivity or non-use. No scripts executed. Preserve all live/recovery controls until the owning counterpart and a pinned caller scan confirm replacement.

## Legend

- K = keep; L = relocate command to owning workspace/runbook (not necessarily move source); C = consolidate aliases; P = replace implementation/route with native equivalent after proof; T = retire after caller/proof reconciliation; R = retain as explicitly scoped recovery. A question mark means provisional pending detailed owner/caller/proof review. Even unqualified T is a proposal, not removal authority.
- R/O = read-only with respect to tracked source and live resources; O = local ignored report/build/cache output; W = tracked working-tree/config mutation; LIVE = operational mutation or live probes; D = destructive; S = security/credential-sensitive. Unit fixtures may write temp files. A root command can be a valid interface while its implementation is superseded.
- `rt/` below means `scripts/repo-tools/`; `tool/` means `tools/`; `inf/` means `infra/`. `CI-code`, `CI-doc`, `CI-maint` mean `.github/workflows/{code,docs,maintenance}.yml`. `Structure` means `REPOSITORY-STRUCTURE.md` safe-scan section. `Agent` means inspected policy/adapter. `Self` means usage/help in entrypoint. `?` means caller search incomplete, not unused.

| Root command | Actual entry/operation | Purpose, prerequisites and side effects | Known caller / owner | Disposition |
|---|---|---|---|---|
| `obs:connect` | `inf/platform/observability/connect.mjs` | `runObservabilityConnect`: operational inventory, custody, Grafana secret/forwarding; selected cluster, kubectl/Helm, loopback; LIVE/S | offscreen adapter; OBS/INFRA | L? native port-forward or retained operational runbook; preserve custody and no credential logging |
| `obs:upgrade` | `inf/platform/observability/upgrade.mjs` | `runObservabilityUpgrade`: mutation custody and pending receipt, revision, forwards; cluster/Helm/host; LIVE/S | OBS/INFRA; ? | P? native Helm route only after upgrade/refusal equivalence |
| `offscreen` | `rt/offscreen.mjs` | `runOffscreenCli` dispatch plus Docker/Kind observations; delegates operational guards; R/O or LIVE according to verb | Self; DEV/INFRA | C? one native-facing operator route only if still valuable; otherwise retire adapter after callers |
| `dev` | `tool/dev-environments/src/cli/dev-tilt.mjs` | Tilt launch with allocator, old D08/image/proof seams; Kind/Tilt/local slot; LIVE | root-command-surface fixture; DEV | P? retain human entry, native DEV target |
| `dev:new` | same, `new` | allocate and launch new environment; local registry/cluster; LIVE | offscreen adapter; DEV | C? `dev` explicit subcommand or documented native flow |
| `dev:reserve` | same, `reserve` | `runDevReserveCli` reserve unattached slot, registry/custody; W/LIVE | offscreen adapter; DEV | C? retain ownership/reservation contract |
| `dev:attach` | same, `attach` | `runDevAttachCli` attach named reservation; registry/custody; W/LIVE | offscreen adapter; DEV | C? preserve attach authorization and conflict refusal |
| `dev:status` | same, `status` | selected status incl kubectl; R/O live probes | offscreen adapter; DEV | C? native status under DEV |
| `dev:stop` | same, `stop` | `runDevStopCli` stops selected environment; LIVE | offscreen adapter; DEV | C? safe owned stop only |
| `build` | `turbo run build` | workspace builds/dependency graph; Node/pnpm/deps; O | CI-code; Agent | K |
| `typecheck` | `turbo run typecheck` | TS checks with upstream build; Next typegen; O | CI-code | K |
| `test` | `turbo run test` | package tests incl own duplicate builds, no provider calls; O | affected-check/default; CI uses direct filtered Turbo | K, normalize tasks after coverage mapping |
| `test:fast` | `turbo run test:fast --filter=@offscreen/web` | Web Vitest; current app `test` and `test:fast` identical; O | CI-code; root-command fixture | C into normal test/filter after CI equivalence |
| `test:db` | build @offscreen/db then `test:integration` | real DB suite; explicit disposable DB and expected role/database; O/LIVE | CI-code database lane | L? package integration task; preserve role/custody, never cached |
| `test:auth` | Turbo build api-integration then package `test:integration` | auth options/config/email-disabled/bootstrap tests; build closure and test setup; O, possible DB fixture | tools/api-integration; CI identity uses separate command | L? migrate exact coverage, no identity proof loss |
| `test:stories` | Turbo build api-integration then package `test:stories` | second task absent in current package manifest; may build before failing; O | ? old domain | T, broken target |
| `test:focus` | `rt/focused-integration.mjs` | legacy named story/auth suites; disposable DB reset and old Web baseline/ports; O/D | Self; DB/API/WEB | P? retire old suites only after trace; keep focused package commands |
| `test:longform` | `rt/longform-acceptance.mjs` | file absent; invocation fails | ? historical story | T, broken target |
| `db:migrate` | build db then package `migrate` | native runner, DB credential and expected DB/role; DDL LIVE/S | DB/DEV/INFRA; ? | K? intentional cross-workspace operator alias if owners choose; no startup DDL/cache |
| `db:baseline` | `rt/baseline.mjs` | legacy `packages/db/migrations` path; copies/removes/generated SQL/meta; W/D | ? DB historical | T? stale path, preserve historical recovery separately; never execute to inspect |
| `db:reset:test` | `rt/reset-test-db.mjs` | force-drops fixed local `offscreen_auth_test`, recreates/migrates; D/S | focused-integration import | R? quarantine behind explicit disposable-target proof; do not make a normal alias |
| `admin:bootstrap-staff` | `rt/admin-bootstrap-staff.mjs` | file absent; former privileged operation | ? admin historical | T, broken target; no replacement without admin design |
| `repo:brief` | `rt/brief.mjs` | Git checkout/current work routing, optional maintenance report; R/O | root-command fixture; Agent | K? useful orientation; verify with WIKI |
| `repo:snapshot:chatgpt` | `rt/chatgpt-snapshot.mjs` | committed HEAD-only tar/index/manifest, excludes dirty files, temporary files/out; Git/tar, optional wiki deps; O/S sharing | CHATGPT.md; snapshot runbook | K, preserve exclusion and provenance |
| `repo:snapshot:chatgpt:test` | Node test `rt/chatgpt-snapshot.test.mjs` | temp fixtures; O | ? snapshot proof | L into owning tooling test group |
| `repo:docs-health` | `rt/docs-health.mjs` | advisory Change checkpoint/ledger/knowledge links; R/O | Structure; snapshot imports | C? WIKI + maintenance overlap; retain exact snapshot contract |
| `repo:maintenance` | `rt/maintenance.mjs` | lifecycle/freshness report, `--strict`, writes ignored report JSON; Git history; O | CI-maint direct; Structure | K, keep strict lifecycle and report distinctions |
| `repo:maintenance:test` | Node test work-selection/maintenance/archive-changes | lifecycle and archive selection temp fixtures; O | ? Agent | L into tooling tests; no deletion authorization |
| `repo:code-health` | `rt/code-health.mjs` | Git/FS source size/growth/naming diagnostics; baseline for strict-new; R/O | Structure; code-quality rule | K? report useful, remove overlapping style gates only with evidence |
| `repo:code-health:test` | Node test `rt/code-health.test.mjs` | source-health fixtures; O | ? | L into tooling tests |
| `repo:observatory` | Python `rt/repo-observatory/collect.py` | committed Git-tree history explorer/HTML ignored report; Python/Git; O/S sharing | tooling README | L? optional analytics, not routine CI |
| `repo:observatory:test` | Python `rt/repo-observatory/test_collect.py` | temp Git fixture proofs; O | tooling README | L into owning optional tooling test group |
| `repo:module-graph` | `rt/module-graph.mjs` | TS AST, manifest/exports, undeclared imports, cycles, SQL closure, retired domain rules; Git/TS; R/O | Structure, architecture law | P? declarative established tool + native export proof; parity before removal |
| `repo:module-graph:test` | Node test `rt/module-graph.test.mjs` | graph fixtures incl historical ownership rules; O | tooling README | P? migrate live invariants to new fixtures; retire obsolete cases only |
| `repo:host-domain-imports` | `rt/host-domain-imports.mjs` | regex guard for old application/story-engine ownership; walks missing apps/game-authority; R/O (throws on missing root) | module-graph imports `stripComments`; ? | T after removing that dependency and preserving relevant import law |
| `repo:host-domain-imports:test` | Node test `rt/host-domain-imports.test.mjs` | old host guard fixture; O | ? | T? with guard and replacement negative evidence |
| `wiki:health` | `rt/wiki-health.mjs` | links/heading graph, ignored metrics/issues/DOT output; Git/parser; O | Structure; snapshot import; WIKI | K? WIKI owns semantics |
| `wiki:content-health` | `rt/wiki-content-health.mjs` | document review signals, changed/self-test options, ignored JSON; O | Structure; WIKI | K? not semantic truth or auto-rewrite |
| `wiki:graph` | same `wiki-health.mjs --graph` | graph report/display alias; O | Self; WIKI | C? into `wiki:health --graph` |
| `wiki:bench:static` | `rt/wiki-bench-static.mjs` | offline retrieval benchmarks frozen datasets, ignored reports; O | tooling README evidence; WIKI | L? keep optional benchmarks with WIKI |
| `wiki:change-guard` | `rt/wiki-change-guard.mjs` | read-only plan/close scope and baseline guard; Git/history; R/O | Self; WIKI/Planner | K? preserve plan/close checks if still applicable |
| `wiki:find` | `rt/wiki-find.mjs` | static section retrieval; parser and Git routing; R/O | root-command fixture; WIKI | K? useful navigation; not authority |
| `wiki:read` | `rt/wiki-read.mjs` | exact heading/line read, outline/routing; R/O | root-command fixture; WIKI | K? useful navigation |
| `lint` | `eslint . --max-warnings 0` | root lint config, all discovered files; R/O | root-command fixture | K, normal code CI gate after baseline reconciliation |
| `lint:web` | ESLint `apps/web/**/*.{ts,tsx}` and `packages/web/**/*.{ts,tsx}` | broad globs but plugins/rules only app block; R/O | CI-code | C into root lint, correct grouped Web scope |
| `lint:web:negatives` | `rt/web-lint-negatives.mjs` | explicit three negative fixtures and positive fixture via ESLint; old /api/web/v1 policy; R/O | CI-code | P? keep tested negative coverage, replace obsolete HTTP path assumptions |
| `format` | `prettier --write .` | modifies all nonignored eligible files; W | developer | K; mechanical formatting separate from behavioral edits |
| `format:check` | `prettier --check .` | root format check; R/O | CI-code | K |
| `workload:check` | Node test `infra/workloads/tests/*.test.mjs` | old workload chart source checks; fixture prerequisites; O | INFRA; ? | L? native chart/source validation after INFRA retirement mapping |
| `stack:preflight` | `rt/stack-preflight.mjs` | release context, Docker/Kind/kubectl/Helm, loopback/memory probes; R/O live | root-command fixture, stack/acceptance imports | P? native targeted checks; retain wrong-context and unsafe-resource refusal |
| `stack:up` | `rt/stack.mjs up` | release plan/track/apply via stack lifecycle, edge lock; LIVE | offscreen adapter; INFRA | P? native release Helm path |
| `stack:status` | `rt/stack.mjs status` | live health observation/progress; R/O | offscreen adapter; acceptance | P? native kubectl rollout/status/smoke |
| `stack:down` | `rt/stack.mjs down` | release teardown plan, live target; LIVE/D | root-command fixture; INFRA | R? explicit recovery with scoped target, not everyday command |
| `stack:reset` | `rt/stack.mjs reset` | destructive release reset; LIVE/D | root-command fixture; INFRA | R? preserve only documented authorized recovery if necessary |
| `stack:acceptance` | `rt/stack-acceptance.mjs` | check/cold/warm with execution switch; release live status; LIVE as authorized | INFRA; Self | P? release qualification owns concrete smoke/acceptance |
| `stack:acceptance:test` | Node test `rt/stack-acceptance.test.mjs` | argument/target/proof fixtures; O | ? | L? migrate live invariant tests before retiring |
| `infra:plan` | `inf/environments/infra-cli.mjs plan` | native target/plan preview in inherited controller; host tools; R/O | offscreen adapter; INFRA | P? native Helm render/diff; preserve truthful plan semantics |
| `infra:up` | same, `up` | `runInfraUp` ensure/mutate platform; LIVE/S | offscreen adapter; INFRA | P? native infrastructure install with explicit profile |
| `infra:status` | same, `status` | `runInfraStatus` inventory/health queries; R/O live | offscreen adapter; INFRA | P? native cluster/resource status |
| `infra:postgres` | `inf/platform/postgres/topology-cli.mjs` | topology control, redacted receipts; CNPG/target credentials; LIVE/S depending verb | offscreen adapter; DB/INFRA | R? preserve rare guarded topology operations until owner review |
| `infra:repair` | PowerShell `rt/repair-docker-desktop.ps1` | Windows-only Docker process stop, local socket/secrets path repair and restart; D/LIVE/S | root-command fixture; INFRA | R, remove normal alias only once recovery runbook/guards verified |
| `infra:verify` | `inf/verification/verify.mjs` | source scenario catalog and diagnostic runner; Helm/fixtures, possible live scope; O/LIVE | verification adapters; INFRA | C? split source checks from explicit qualification; no new universal runner |
| `infra:monitor:status` | Python `inf/monitoring/report.py status` | workstation historical monitoring status; local store, possible endpoint queries; R/O/S | monitoring owner; ? | L? optional observability tooling |
| `infra:monitor:report` | same, `report` | historical spans/clock jumps/resources; local data; R/O/S | monitoring owner; ? | L? optional observability tooling |
| `infra:monitor:export` | Python `inf/monitoring/export.py` | bounded sanitized incident export, files; O/S | monitoring owner; ? | L? keep redaction and bounded export |
| `infra:render` | `inf/platform/common/cli.mjs render --format yaml` | platform service rendering, config/profile; R/O | INFRA; ? | P? native `helm template` per selected chart, explicit target |
| `lint:quality` | `eslint --config eslint.quality.config.mjs . --max-warnings 0` | opt-in stricter curly/no-nested-ternary/no-non-null; R/O | changed-code-quality; code-quality rule | C? accepted baseline in normal lint, scoped changed route during debt cleanup |
| `repo:commit:check:test` | Node test `rt/check-commit-message.test.mjs` | commit syntax fixtures; O | commit policy | L into tooling tests |
| `repo:hooks:install` | `rt/install-git-hooks.mjs` | sets local core.hooksPath only; preserves existing unless --force; W | commit policy | K or L documented bootstrap; never weaken hook |
| `repo:commit:check` | `rt/check-commit-message.mjs` | validate provided message file; R/O | commit policy, handoff engine direct | K? native hook still uses direct entrypoint |
| `repo:cursor-usage` | `rt/cursor-usage-window.mjs` | local CSV usage statistics; local file; R/O/S | optional owner analysis; ? | L, optional utility not core engineering |
| `repo:cursor-usage:test` | Node test `rt/cursor-usage-window.test.mjs` | CSV parser fixtures; O | ? | L into optional tooling test group |
| `repo:retirement` | `rt/retirement-health.mjs` | age/ledger/full-SHA/backlink scan; R/O | Structure | K? preserve review not deletion authority |
| `repo:archive-candidates` | same `--paths` | JSON candidate paths, not deletion; R/O | Self; retirement workflow | C? into retirement --paths after consumer update |
| `repo:retirement:test` | Node test `rt/retirement-health.test.mjs` | archive/ledger/backlink fixture proof; O | ? | L into tooling tests |
| `repo:change-branch` | `rt/change-branch-guard.mjs` | pre-edit commissioned branch/target ancestry check; Git; R/O | Self; Git lifecycle | K, keep exact target guards |
| `repo:change-branch:test` | Node test `rt/change-branch-guard.test.mjs` | branch/target refusal fixtures; O | ? | L into tooling tests |
| `repo:change-lifecycle` | `rt/change-lifecycle.mjs` | target lock, integration/ledger/archive/worktree retirement; W/D | Git lifecycle; helper shares lock convention | K, preserve custody; separate workflow design if ever changed |
| `repo:change-lifecycle:test` | Node test `rt/change-lifecycle.test.mjs` | temp Git lifecycle/refusal tests; O | ? | L into tooling tests |
| `repo:code-quality:changed` | `rt/changed-code-quality.mjs` | changed/new TS selection against base, invokes scoped ESLint; R/O | Self; quality rule | C? use native lint/explicit changed paths until full baseline clean |
| `repo:code-quality:changed:test` | Node test `rt/changed-code-quality.test.mjs` | selection tests; O | ? | L or T after equivalent check |
| `repo:affected` | `rt/affected-check.mjs` | 726-line fail-closed git scope/Turbo dry graph + dispatch, tasks list; O | Self, uses CI classifier | P? Turbo --affected with explicit refs/full fallback; preserve dirty/deleted/global guards |
| `verify` | `tool/verification/runner/cli.mjs` | plan/catalog/execute for infra/package/app, cache/infra adapters; O/LIVE depending suite | Self; verification owner | C? prefer package test + specific runbooks; no loss of native qualification gates |

## Workspace scripts (all 19 non-root manifests)

Standard scripts `build` (`tsc`, except Next), `typecheck` (`tsc --noEmit`, Next typegen before check), `test` are present in 16 workspaces; config and verification have no tasks, Web AuthN lacks build, and the root is not included. Exact per-workspace shape follows. Existing integration tests are not assumed pure from the name.

| Workspace | Scripts (current) | Disposition direction |
|---|---|---|
| `apps/api` | build, dev (tsc-watch), start, typecheck, test (build again + node:test) | keep native build/start; DEV chooses watch; remove duplicate compile only with native task prerequisite |
| `apps/web` | dev (fixed loopback API), build (Next), typecheck (typegen), test, test:watch, test:fast (Vitest) | keep Next; consolidate identical test aliases; watch local only |
| `apps/worker` | build, typecheck, test (build again + node:test), start | keep skeleton, no forced runtime activation |
| `ai/agents` | build, typecheck, test (unit MJS) | AI owns future boundary; compiled task |
| `ai/models` | build, typecheck, test (unit+integration MJS) | classify provider-free vs actual integrations before cache |
| `commerce/entitlements` | build, typecheck, test (build + compiled test) | compiled task; no production test imports |
| `domain/content-packages` | build, typecheck, test (build + MJS) | compiled task |
| `foundation/cache` | build, typecheck (incl test config), test (tsc + rm build/cache-tests + test tsc + node:test) | CACHE owner; avoid deleting live/unowned outputs; own test compile output and cache classification |
| `foundation/config` | none; TS base export | keep configuration workspace; no fake build |
| `foundation/db` | migrate, build, typecheck, test (tsc + unit), test:integration (tsc + serialized integration) | DB owns credentials/role; no cache for DB integration/migration; no startup DDL |
| `foundation/document-versioning` | build, typecheck, test (build + unit/integration MJS) | DOC owns native integration requirements |
| `foundation/object-storage` | build, typecheck, test (build + MJS unit) | OBJ owns new adapter/proof |
| `foundation/observability` | build, typecheck, test (build + MJS unit) | OBS owns native SDK lifecycle |
| `platform/authn` | build, typecheck, schema:generate, test (tsc + compiled node:test) | generated schema only explicit; no automatic mutations |
| `platform/storyteller-developer` | build, typecheck, test (MJS) | retained manifest; domain/AI owner assesses real consumers |
| `web/authn` | typecheck, test, test:fast (Vitest) | Next transpiled source package, no fake build; remove duplicate alias |
| `tools/api-integration` | build, typecheck, test (compiled), test:integration (four named auth tests) | test-only composition consumer of app; preserve isolation; `test:stories` absent |
| `tools/db-migrations` | build, typecheck, test (compiled + rolling guards), check:schema (Turbo build + node), check:history, review:change, generate (history + drizzle-kit) | DB owner retains exact generation/history/review guards, explicit write |
| `tools/verification` | none; `@offscreen/cache` and redis runtime deps | actual CLI sits under runner; retain only verified useful suites |

## Completion and caller scan

The complete tree contains 2,282 entries including directories. A full cross-file AST/caller analysis cannot be inferred from this manifest inventory. No claim is made that an unlisted caller does not exist. Before retirement, on a fresh immutable integration baseline: inspect active docs, CI, hooks, scripts, tests, package tasks, image builds and agent routes for each key and each implementation path; distinguish live owner from history, direct vs indirect call, shell dispatch strings and external/operator runbooks. Use `git grep -n -F -e "$key" -e "$entry" "$BASE" -- .` for lexical candidates and inspect matches; avoid interpreting archived mentions as live. Search script imports and test fixtures as well as root aliases. Check `git ls-tree`/manifest task presence, not a shell run of a legacy operation. The local pinned snapshot (see CHATGPT.md) or source read access is necessary to finish this census; this is a planner evidence gate, not a task for paid implementation agents. Do not remove any live, recovery, authorization or migration route solely on this checkpoint.
