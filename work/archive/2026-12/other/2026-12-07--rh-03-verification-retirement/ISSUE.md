# RH-03 | Retire dormant PostgreSQL and Redis verification resource managers

**State: Done at source scope (2026-12-07).** Independent source and contract review ACCEPTED `aa6429a6f99101b194b4aefb5d9fbc81c88a1eb0` (verdict relayed in chat). Owner direction relayed to Health: remove the 11 dormant files after remaining dependencies are reconciled; preserve verification and recovery guarantees using ordinary disposable infrastructure, not replacement machinery. Main independently verified `27cb2ed8e02bb20e0730460565ece339bfe4a392`. [Health evidence](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/undertakings/open/human-ownership-renewal/WAVE-VII-REPOSITORY-HEALTH.md). Compact direct route, standalone target `main`, `change/rh-03-verification-retirement` in its own linked worktree. Normal reviewed locked squash join, not direct source edits on main. No additional committee. No physical resource operations.

## Exact outcome and custody

Delete only the following blobs below `tools/verification/resources/` (6,130 physical lines at RH-03; independently re-pinned on current main). Git preserves history. Retain all other verification runner/suites, native infra helpers, DB/cache and package fixtures, migrations, data, and existing proof obligations.

| Relative path | Blob at base |
| --- | --- |
| `postgres/docker-fault.test.mjs` | `223b1354aab9ae6357a7c6653791f8ee91b5b0d3` |
| `postgres/docker-plan.mjs` | `b6982610c229b758fdc012e9527a81e62622c7ef` |
| `postgres/docker-plan.test.mjs` | `8529b9f147dc3f3277eb82952347696e5cacb396` |
| `postgres/docker.mjs` | `dba530fbc458add1aab4d06bbb8075d5b8b05f90` |
| `postgres/docker.test.mjs` | `641b3bde92be96fcf0d368c45dc0a63bb7fd920e` |
| `postgres/image.pin` | `e83271ef67892764639a0c4b3a62ef2fe05b0983` |
| `redis/docker-fault.test.mjs` | `f367e359ef18bef7140d3e81499f284848ad6628` |
| `redis/docker-plan.mjs` | `155633c1b9a0fa5f3826d4a374fadfb7b9bd27dc` |
| `redis/docker-plan.test.mjs` | `411f4796eccca1754027f6447e56a10ada92f199` |
| `redis/docker.mjs` | `ad49f436a8cfbc77cb9699e4d3e4632dbd6970e2` |
| `redis/docker.test.mjs` | `dfb7b41a39ab9378deb3714dde1af95ca76652d2` |


One local custodian. Check main/target, `git worktree list --porcelain`, tracked and occupied incoming refs once. Verify the exact resource subtree against the table and enumerate executable imports, dynamic registrations, scripts, CI, resource selectors and active proof references; prior local census found only own tests and Redis-to-PostgreSQL helper references. Search for `tools/verification/resources`, `resources/postgres`, `resources/redis`, `createPostgresDockerResource`, `planPostgresDockerResource`, `createRedisDockerResource`, `planRedisDockerResource`, `loadPinnedPostgresImage` and local basename/helper imports. Inspect any actual hits, including relative imports, not just string totals. Historical Git links and revision-bound receipts are not consumers. Compare incoming refs for changed/deleted exact paths or new callers; stop only for a material new consumer or real recovery need. Verify no open proof actually imports these managers; pending proof alone is not a consumer. The owner has resolved the substantive INFRA retention decision, not granted shared-file write custody. Serialize exact `package.json`/`.dependency-cruiser.cjs` changes with MONO; INFRA owns its E2 text and verification semantics. Obtain one narrow custody handoff or let existing custodian carry the exact shared-file delta in this join. Do not repair the missing `pg` import or edit unrelated work. If current source differs materially, report exact anchors before deletion; no broad reassessment.

## Implementation (one coherent deletion)

1. `git rm --` the eleven named paths (no wildcard removal outside that set). Reconcile current references in the same joined outcome. No new helper, resource adapter, package, dependency, lock change, image pull, Docker operation or migration. The existing runner remains infra-only; do not fix its unrelated package discovery gap.
2. Canonical `docs/technical/platform/verification-programmes.md`: L15 replace "Its runner, resources and registered suites own orchestration" with "Its runner and registered suites own orchestration". Rewrite only §Disposable PostgreSQL resource safety through the heading immediately before §AI, commerce and application verification: use the following current contract (keep the existing heading and historical subheadings to preserve links). Preserve the earlier §Database and cache verification, DB-R02/R03/R04 NOT RUN and all other gates unchanged.

```markdown
## Disposable PostgreSQL resource safety

The former PostgreSQL and Redis verification resource managers are retired at source scope (RH-03). Their last source is preserved at [the pre-retirement revision](https://github.com/DenisSkulovic/offscreen-rpg/tree/27cb2ed8e02bb20e0730460565ece339bfe4a392/tools/verification/resources). Use ordinary subject-local integration fixtures, externally supplied disposable endpoints or CI services. Any separately authorized native fault or recovery proof selects a run-owned disposable service and exact pin using conventional tooling; no generic replacement manager is required. Verify actual resolved image identity, target engine and capacity, loopback-only publication, bounded operations, isolated data and least-privilege roles, and exact immutable identity for faults and cleanup. No fallback to shared PostgreSQL. Retain acknowledged resource IDs on partial failures, stop on unknown outcomes, and prove absence independently. Replicated CNPG proof requires separately selected isolated run-owned topology; do not mutate dev-pg or lab-pg or claim native-server parity from a Docker fixture. Historical 17.11 single/constrained settings (100/20 connections, 768/384 MiB memory, 1/0.5 CPU, 256 MiB tmpfs) describe the retired fixture, not a new provisioning recipe. Preserve explicit data isolation and resource bounds in later proof.

### Docker Desktop on WSL: disk-capacity admission (VER02-R01)

Retain the 2 GiB free disk threshold for equivalent disposable PostgreSQL proof, memory, pin and verified local Unix endpoint checks. Native Linux measures the daemon root filesystem. Positively identified Docker Desktop on WSL must instead verify the actual running docker-desktop distribution, daemon identity and daemon process-root filesystem; Ubuntu/Windows free space is not a substitute. Keep a fixed read-only command, bounded timeouts, strict safe path and response validation, no automatic distro start, and fail closed on insufficient/unverified disk or mismatched engine. Capacity is point-in-time, not a reservation. Use native Linux Docker CLI on WSL, not an npipe Windows wrapper. The 2026-12-02 real read-only plan worked with an explicit bounded command adapter and process-local PATH; the then-generic resource factory and database suite lacked that adapter and refused. This is historical evidence only, not a claim of a current automated adapter or new run.

### PostgreSQL owner port lifecycle (VER02-R02)

For Docker-based proof distinguish requested publication from allocated port. Created/exited container: exact 5432/tcp, literal loopback 127.0.0.1, dynamic host port, no other mappings or host networking; allocated port may be absent. Running: additionally require one actual loopback binding with valid port. Verify before and after start, create no SQL client before running-state admission, and retain exact acknowledged ID on partial failure for cleanup. Restart checks identity and unchanged host/port, refuses change. Never delete by guessed name.

2026-12-02 bounded real Docker round trip observed correct created/running publication, non-superuser runtime authentication, 3/3 client closure and exact-ID removal with positive absence checks. Dynamic-port restart was not exercised. The historical generic absence helper accepted failed inspect as absent; preserve stricter independent absence checks where required. Do not promote inability to inspect to verified deletion.
```

3. INFRA `work/designs/open/application-deployment/E2-OPERATIONAL-OWNERSHIP.md` §4 L146 replace entire row beginning `tools/verification/resources/postgres/docker-plan.mjs::loadPinnedPostgresImage` with a row: `| Former disposable verification resource managers (RH-03) | Retired at source scope by owner direction; no replacement manager or pin required. Future authorized proofs use ordinary run-owned disposable infrastructure. Shared native helpers remain where other consumers require them. | Preserve explicit context, loopback, data isolation/tmpfs where applicable, role, cleanup and interrupted-result fences; canonical verification-programmes owns retained proof. |`. In §9 L339 remove only the parenthetical `(current PG verification uses it)` after `diagnostic-engine.mjs::runCommand`; keep the diagnostic helper and all other B1 obligations. No INFRA B2 change or operational resource release.
4. MONO root `lint:deps`: replace `tools/verification/{runner,resources,suites}` with `tools/verification/{runner,suites}`; retain all other roots and flags. Same current-command edit in `work/designs/open/monorepo-engineering/WAVE-VII-CANDIDATE.md` §4 command. In `.dependency-cruiser.cjs` L61 replace the stale two-findings comment with `// Non-workspace unresolved imports remain warn until current remaining findings are reconciled by their owners. RH-03 retires the obsolete verification pg importer; do not install pg for it or infer zero findings.` Keep actual rule severity and selectors; no blanket exception. L89 historic count is not a current measured total: clarify it as a pre-retirement observation and retain the outstanding INFRA/verification owners and escalation condition. MONO group README L18 replace `M01 tools/verification pg remains DB-owner conditional; no speculative install or D08 resurrection` (backticks around tools/verification and pg as actually present) with `M01's obsolete verification pg importer is retired by RH-03; no speculative install or D08 resurrection.` Retain the remainder of that paragraph and historic proof counts. Reconcile any still-current `resources` paths discovered in actual source/tests or live instructions; do not erase historical evidence. Root custody may already have updated the glob/warning: verify and keep equivalent current text.
5. `work/changes/open/README.md` §Cache reconciliation: replace stale `Use pnpm verify package cache` (backticks as present) with `Use current cache package tests and separately authorized disposable-loopback integration proof; retired verification runner subject is historical.` Do not commission VER07/08 or mutate old archived packets. Update existing RH-03 dossier disposition to actual results at join, not claim deletion before it lands.

## Focused proof and join

- Exact path/byte/line census before and after, no remaining executable/registered reference to either manager, no incoming live caller. Preserve the existing verification and recovery contract; no native proof inferred. Verify no third-party dependency is added or removed.
- In the owned checkout, `node tools/verification/runner/cli.mjs list` and `node --test tools/verification/runner/*.test.mjs tools/verification/suites/infra/adapter.test.mjs`. First inspect retained tests to ensure they remain offline. Compare actual failure/counts to base if necessary; no change to unrelated failed paths. Run `pnpm lint:deps:test` under installed existing dependencies and focused dependency-cruiser scan `pnpm exec depcruise "tools/verification/{runner,suites}" --config .dependency-cruiser.cjs --output-type err-long` (report exact errors/warnings and base differences; no invented full-graph PASS, no broad build). `git diff --check`; confirm root glob retains all other roots. Keep existing CI and native qualification status; DB-R02/R03/R04 remain NOT RUN. No live DB/Redis resource or fault execution.
- One focused independent source/contract review of exact removal, absence of incoming dependencies, current documentation, retained proof and actual test receipt. No new packet readiness review. Return exact branch SHA and review candidate; after required review, normal standalone locked join, reconcile open/archived record and group/custody in current target. Report actual joined SHA and line delta, not promised 6,130 net after documentation edits. Stop on material overlap, indispensable missing proof or new consumer; continue RH-MAINT-01 independently. No production, shared data, provider or physical resource mutation.

## Receipt (2026-12-07)

Branch `change/rh-03-verification-retirement` from main `d4502798ead404f5c9c6fedbf6bc8848c770aa97`.

- **Pins and consumers:** all eleven blobs matched the table (6,130 lines, 178,357 bytes). No executable import, registration, script or CI caller outside the subtree. No local or remote ref changes the subtree or adds a caller. The cache distributed harness that once imported it no longer exists.
- **One consumer the census had not named:** `scripts/repo-tools/infra-layout.test.mjs` asserted that `image.pin` exists. That line is removed.
- **Custody:** no incoming writer of the INFRA text. MONO-D01-07 (`a517f50b4`, join held) rewrites the same `lint:deps` line and still names `resources`; RH-03 carries the one-token delta here, and MONO keeps `{runner,suites}` when it reconciles. Its other edits to the shared files touch other lines.
- **Proof, base and candidate:** runner and adapter tests 36/36 and 36/36; runner `list` output identical; `infra-layout.test.mjs` 6 PASS / 2 FAIL and the same two failures; `pnpm lint:deps:test` 20 PASS / 1 FAIL and the same failure (T07a); focused depcruise over `{runner,suites}` identical, 0 errors and 8 warnings. `git diff --check` PASS. No manifest dependency or lockfile change. No Docker, database or Redis operation. DB-R02/R03/R04 stay NOT RUN.
- **Left as history:** revision-bound MONO `IMPORT-CENSUS.tsv` and `SOURCE-CENSUS.md` rows.
- **Independent review:** ACCEPT of `aa6429a6f`: exactly eleven pinned deletions, 178,357 bytes, retained runner, suites and lockfile unchanged, no changed-path overlap with main `ed71500b4`, recovery predicates preserved. The failures equal to base do not block this deletion.

## Reconciliation ledger

| Plane | Disposition | Evidence |
| --- | --- | --- |
| Product | unchanged | no player-facing behavior |
| Technical | changed: verification-programmes and INFRA E2 rows state the retained proof obligations | review ACCEPT |
| Code | eleven files deleted; selector, comments and one layout assertion reconciled | receipt above |
| Related | health record, MONO register, open index and change ledger | this join |
