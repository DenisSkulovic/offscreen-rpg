# MONO-D01 | Frozen source and command census

**Baseline:** `3f3b228d05951c823bab6bc1f717b13518e069b3`, main, verified against published GitHub main after export. Lean source-only ZIP `offscreen-rpg-lean-3f3b228d0595-20261204T142507151Z.zip`. Manifest records one uncommitted path `apps/worker/README.md` (not included). No live checkout or resource observation; no native installs/builds/provider/SQL/cluster operations. Source analysis used Python 3 and the container's TypeScript 5.8.3 parser under Node 22.16.0, not repository pins. Parser diagnostics: zero on inspected JS/TS files; syntax recognition is not typechecking or package resolution.

## Measured coverage

| Measure                                                                                    |                  Result |
| ------------------------------------------------------------------------------------------ | ----------------------: |
| Root scripts                                                                               |                      81 |
| Nonroot workspace manifests                                                                |                      19 |
| Lockfile importers / packages / snapshots                                                  |      20 / 1,049 / 1,053 |
| Declared dependency/dev/optional specifier mismatches versus lock importer                 |                       0 |
| Workspace scripts build / typecheck / test                                                 |            16 / 17 / 17 |
| Tests repeating their own main build                                                       |                      10 |
| Exported JS/TS files parsed                                                                |                     812 |
| Literal import/reexport/require/import-type occurrences (includes literal dynamic imports) |                   4,213 |
| Computed import/require occurrences                                                        |                      15 |
| Literal `@offscreen/` import occurrences                                                   |                      55 |
| Manifest undeclared/absent workspace or exact missing export among those 55                |                       0 |
| Relative path references crossing a manifest owner boundary                                |                      29 |
| Undeclared external literal-import candidates in manifest workspaces                       | 3 occurrences / 2 names |
| Text files included in root command scan                                                   |                   1,698 |
| Candidate command references, excluding root declaration itself                            |  1,074 across 214 files |

[Caller anchors](CALLER-CENSUS.tsv) group exact alias, direct full entry-path text and relative AST entrypoint imports by path, line and kind. Generic aliases are counted only with an explicit pnpm command/argument array, colon aliases as exact token matches. Different verbs sharing one path intentionally share path references. Labels are path classifications, not proof of actual invocation; docs/history/proposals, test assertions, help output and workspace aliases are not production callers. Excludes root package.json, lockfile, SNAPSHOT.json and binary/media files from caller scan. Lean export excludes historical Change/evidence/research lanes and sensitive filenames. Assembled shell commands, indirect wrappers, package-manager lifecycle hooks, external scripts/automation and actual running resources are not exhausted by a token/AST scan. Before removal, verify exact affected callers and owner authority at actual candidate; no zero-hit deletion rule. [Import anchors](IMPORT-CENSUS.tsv) capture the interesting internal/relative/computed/undeclared occurrences, not every harmless external import. Relative ownership is lexical, not a complete TS/Node resolution. `createRequire` aliases, generated code and computed dynamic loads remain separate. No runtime bundle/closure certification.

| Reference classification | Candidate occurrences |
| ------------------------ | --------------------: |
| CI                       |                     9 |
| docs/policy/proposal     |                   509 |
| history/record           |                    68 |
| self dossier             |                    87 |
| source/config            |                   243 |
| test/fixture/legacy      |                   158 |

## Actual defects and consequence

| ID       | Severity / exact evidence                                                                                                                                                                                                                                                                                                                           | Disposition                                                                                                                                                                                                                                                             |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MONO-H01 | High: `.github/workflows/code.yml:85` invokes absent `apps/web/package.json` script `storybook:build`. `:70` invokes `scripts/repo-tools/web-lint-negatives.mjs:8–13`, all four paths absent.                                                                                                                                                       | Remove obsolete Storybook lane; replace negative fixture assertions with current contracts before keeping the gate. Do not mask failures.                                                                                                                               |
| MONO-H02 | High: `code.yml:129–150` supplies `DATABASE_TEST_URL` for DB suite; `packages/foundation/db/test/integration/db.integration.ts:24–25` asserts `DB_TEST_ADMIN_URL`; `:55` connects as `postgres`. Service config selects `offscreen` as bootstrap user, inconsistent with hardcoded `postgres` fixture.                                              | CI disposable service only: explicit postgres superuser and `DB_TEST_ADMIN_URL`, target `postgres` database, isolated per-job container; prove all 12 actual tests, no external DB/credentials. DB owner validates. Preserve native migration/refusal checks.           |
| MONO-H03 | High: `scripts/repo-tools/reset-test-db.mjs:12–30` drops and creates fixed DB then calls removed `@offscreen/db migrate`; `focused-integration.mjs:226–237` invokes reset before removed suite targets. `baseline.mjs:13–46` uses removed flat migration path and rewrites history.                                                                 | Withdraw obsolete destructive command routes and direct executable entrypoints, not retrofit new DDL. Keep existing Git history. Check exact active consumers, recovery owner agreement and tests that retired routes refuse before spawn/SQL; do not run old commands. |
| MONO-H04 | High: old `host-domain-imports.mjs:12–16,58,101` scans nonexistent `apps/game-authority/src`; direct read-only run reproduced ENOENT. `module-graph.mjs:20,588` depends on `stripComments`.                                                                                                                                                         | Retain needed helper until caller resolved; retire old guard only with equivalent retired-import coverage.                                                                                                                                                              |
| MONO-H05 | High: `module-graph.mjs:51–60,91,859–921` uses manifest-level authn/Drizzle closure as browser reachability; `:1430–1445` limits source to `src` TS/TSX + selected .mjs. Actual Web `app` tree omitted; `apps/web/src/server/session.ts:1–9` server-only, pure schema import; `packages/web/authn/src/account-screen.tsx:1` type-only same subpath. | Correctly distinguish installation/manifest closure from client/runtime reachable graph; never exempt all authn imports. Current law remains; old analyzer cannot be used as evidence of client isolation.                                                              |
| MONO-M01 | Medium: `tools/verification/resources/postgres/docker.mjs:576,943` dynamic import of pg, not in own package manifest (DB pins 8.23.0). Legacy D08 `tools/api-integration/scripts/d08-native-io.mjs:1069` similarly imports playwright.                                                                                                              | For retained verification PostgreSQL adapter declare same reviewed pg pin directly; prove with frozen install and mocked/isolated resource adapter tests. Do not install playwright to reactivate D08; hold old recovery closure.                                       |
| MONO-M02 | Medium: `scripts/repo-tools/offscreen.mjs:16–25,355–372` still advertises and delegates old dev/release launch verbs; current DEV/INFRA terminal dispositions deny active old launch and hold recovery.                                                                                                                                             | Make current operator surface truthful after owner review; no physical cleanup or recreation.                                                                                                                                                                           |
| MONO-M03 | Medium: `packages/ai/models/package.json` test script includes absent `test/integration/*.test.mjs` glob; exact Node 24 handling NOT RUN. `test:stories`, `test:longform`, `admin:bootstrap-staff` lack target; Web duplicate fast alias.                                                                                                           | Remove broken root aliases; AI owner reconciles actual unit glob, do not claim new provider integration coverage.                                                                                                                                                       |
| MONO-M04 | Medium: `packages/foundation/cache/test/distributed/harness.mjs:10,11,20` crosses into verification resources; 29 relative ownership crossings primarily old D08, verification/infra and tests. `scripts/repo-tools/plan-storyteller-saved-repair.mjs:4` imports private DB dist path.                                                              | Legacy or explicit fixture ownership, not new production permission. Keep recovery/test custody; no package-to-host production exemption. Cache/verification seam separately agreed if retained.                                                                        |
| MONO-M05 | Medium: 10 test scripts repeat main build; web Vitest forced through own Next build; root CI identity lane starts PostgreSQL yet runs only auth config unit tests; direct filtered build lacks graph prerequisite.                                                                                                                                  | Use native tasks, preserve named tests and distinguish unit/integration. CI identity lane may be consolidated only with same executed assertions; DB service only where required.                                                                                       |

First checkpoint's missing Chamber test issue resolved by DEV: current `root-command-surface.test.mjs` no longer reads removed Chamber manifest. Prior count and paths are superseded, not erased from Git history. New issue severity relates to affected scope; not a new block on owner-accepted unrelated foundation source.

## Evidence actually run

- `node --test scripts/repo-tools/root-command-surface.test.mjs scripts/repo-tools/ci-change-scope.test.mjs`: 8/8 pass on Node 22.16.0, read-only snapshot except isolated test fixtures. Not pinned qualification.
- `node scripts/repo-tools/host-domain-imports.mjs`: FAIL, ENOENT `apps/game-authority/src` (no writes).
- Called current exported `buildModuleGraph` with current manifests, its selected 208 source paths, snapshot SHA label, container TS 5.8.3 and actual file existence. FAIL, two `forbidden-sql-free-closure` findings: Web → authn → drizzle-orm and Web → authn. This is a pure specimen of the existing implementation, not the complete Git-backed CLI or a native bundle proof. Unresolved-relative warnings also observed. A replacement must distinguish schema and Node entrypoints and still reject transitive forbidden runtime paths.
- Snapshot exporter recorded full checkout docs-health FAIL (26 regressions), wiki-health FAIL (600 hard errors), portable index NOT RUN. These are exporter-reported results, not fresh local semantic adjudication; WIKI owns classification and remediation. Do not interpret omissions as defects or silence checks to green CI.

## Exact catalog candidates

Same existing version, at least two dependency/dev declarations. Preserve peer declarations, all lock resolution/peer contexts, patches, workspace protocol and allowBuilds. No dependency upgrade implied. The following candidate values were measured; Zod excluded due to two declared versions (4.6.5 eight declarations, 4.6.7 two). Node runtime 24.19.0 vs @types/node 22.20.3 is existing drift; do not silently upgrade in catalog-only work.

| Name                          | Existing exact version | Dependency/dev declarations |
| ----------------------------- | ---------------------- | --------------------------: |
| `@ai-sdk/provider`            | `4.0.39`               |                           2 |
| `@testing-library/dom`        | `10.4.1`               |                           2 |
| `@testing-library/jest-dom`   | `6.9.1`                |                           2 |
| `@testing-library/react`      | `16.3.2`               |                           2 |
| `@testing-library/user-event` | `14.6.1`               |                           2 |
| `@types/node`                 | `22.20.3`              |                          17 |
| `@types/react`                | `19.3.0`               |                           2 |
| `@types/react-dom`            | `19.3.0`               |                           2 |
| `@vitejs/plugin-react`        | `4.7.0`                |                           2 |
| `better-auth`                 | `1.7.5`                |                           4 |
| `drizzle-orm`                 | `0.45.2`               |                           4 |
| `happy-dom`                   | `18.0.1`               |                           2 |
| `next`                        | `16.3.5`               |                           2 |
| `react`                       | `19.3.0`               |                           2 |
| `react-dom`                   | `19.3.0`               |                           2 |
| `redis`                       | `5.8.2`                |                           2 |
| `typescript`                  | `5.9.3`                |                          18 |
| `vite`                        | `7.3.8`                |                           2 |
| `vitest`                      | `3.2.7`                |                           2 |

## Counterpart reconciliation and limits

- DEV is source-complete/archived (`work/designs/archive/development-environments/README.md`): native host/Compose entrypoint, no active Tilt launch; old status/stop remain; fixed API port 3001, ~90 stale tests reported, full native proof pending. Do not reopen it in MONO.
- INFRA archived `work/designs/archive/application-deployment/README.md`: separate deployment testing, retained recovery. No cluster/resource cleanup. `docs/runbooks/development.md` and `deployment-testing.md` own user-facing operations; historical local-development text with WIKI.
- WIKI draft `work/designs/open/knowledge-architecture/E1-DRAFT.md` proposes structural checks, optional native discovery, unchanged admission guarantees pending parity. `docs.yml` currently runs Python link self-test + check; `maintenance.yml` invokes `maintenance.mjs --strict` directly; snapshot depends on docs-health/wiki-health. This is compatible but not explicit counterpart ratification. Do not collapse distinct checks by name or remove any authority/admission check.
- AI/DOC/OBJ/CACHE ongoing designs own package interface and native SDK changes. No interface/manifest rewrite for their future scope; serialize root/lock/CI modifications and refresh before any packet.

The full exported tree was scanned; exact installed module resolution, computed calls, full historical archive, live recovery needs, toolchain and cold/warm task execution are NOT RUN/unobserved. These constrain retirement and final architecture selection; they do not prevent focused source repair of confirmed defects once authorized.

## Handoff impact revalidation

At published main `008eb01389c3f76c57a08b486759f943a01e33d2`, the five commits since the source census change only `apps/worker/README.md`, counterpart Design/committee documentation and independent session entries. WIKI E1 pass 2 and its independent review do not change the Tooling disposition or Coordination contract: tooling remains jointly gated and no admission or structural guard is retired. The original source scan and test observations remain bound to `3f3b228d05951c823bab6bc1f717b13518e069b3`; this is not a new whole-tree census. The original helper incorrectly byte-pinned advisory counterpart proposals and archive README observations. Those three historical references are not application prerequisites for this documentation-only delivery; active development/deployment runbooks, governing rules, manifests, CI and inspected engineering source remain guarded. Refresh counterpart scope and authority before any tooling retirement or implementation plan. No other changes to the selected proposal or proof.
