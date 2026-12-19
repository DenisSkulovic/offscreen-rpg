# Audit: 15 library units (foundation, platform, ai, commerce) — read-only, HEAD e6c836bb8

Method: grep/find/git only. No tests, builds, coverage run. Counts are from regex over bullets `- **PFX-n**`, `it(`/`test(` calls under test/ (incl. _.integration._ and native/), set files. "Untraced" = it/test title not beginning with an ID. Coverage-based claims NOT assessed (no run).

## Per-unit table

| Unit                          | Set (lines)                                 | Prefix | Stmts | tests / ID-titled | stmts cited by a test ID | (not built) / todo | Grade                |
| ----------------------------- | ------------------------------------------- | ------ | ----- | ----------------- | ------------------------ | ------------------ | -------------------- |
| foundation/cache              | REQUIREMENTS 64                             | CA     | 24    | 33 / 30           | 20                       | 4 / 0              | B+                   |
| foundation/config             | REQUIREMENTS 31                             | CFG    | 5     | 5 / 5             | 5                        | 0/0                | A                    |
| foundation/db                 | REQUIREMENTS 96                             | DB     | 45    | 58 / 47           | 39                       | 0/0                | A-                   |
| foundation/object-storage     | REQUIREMENTS 81                             | OBJ    | 32    | 40 / 40           | 31                       | 0/0                | A                    |
| foundation/observability      | REQUIREMENTS 88                             | OBS    | 40    | 41 / 40           | 37                       | 2 / 2              | A-                   |
| foundation/temporal-payloads  | REQUIREMENTS 72                             | TP     | 24    | 22 / 22           | 21                       | 0/0                | A                    |
| foundation/text-versioning    | CONTRACT 77                                 | TV     | 25    | 20 / 19           | 24                       | 0/0                | A                    |
| platform/authn                | REQUIREMENTS 131                            | AN     | 59    | 56 / 56           | 55                       | 6 / 4              | A-                   |
| platform/document-collections | REQUIREMENTS 203                            | DC     | 102   | 269 / 181         | 98                       | 13 / 15            | B+                   |
| ai/agents                     | REQUIREMENTS 154                            | AGT    | 79    | 96 / 96           | 73                       | 0/0                | B+                   |
| ai/models                     | CONTRACT 83                                 | MOD    | 37    | 135 / 65          | 36                       | 1 / 0              | B                    |
| commerce/billing              | none (README 34, "README-only reservation") | –      | –     | –                 | –                        | –                  | n/a (not a unit yet) |
| commerce/pricing              | none (README 31, same)                      | –      | –     | –                 | –                        | –                  | n/a                  |
| commerce/entitlements         | CONTRACT 66                                 | ENT    | 20    | 24 / 24           | 15                       | 0/0                | B+                   |
| commerce/usage                | REQUIREMENTS 128                            | USG    | 59    | 80 / 77           | 57                       | 0/0                | A-                   |

## Checks that passed uniformly (confirmed, all 13 real units)

- Set present; README links it in its first 12 lines (13/13). Authn README links it twice.
- First line pattern "Component requirements of `@offscreen/x`, ID prefix `PFX`. **Owns:** … **Does not own:** …": 13/13 (line 3, or line 3 of CONTRACT.md).
- Heading order matches the template (Purpose, Required behavior, Owned data, Invariants, Bounds, Best effort, Not required); empty headings omitted; all have Not required.
- Owned data present for every unit that persists (db, authn, document-collections, entitlements, usage, temporal-payloads); none for stateless units. No schema copied (links only, not checked line by line).
- Bounds: every statement under Bounds starts `**Limit:**`/`**Objective:**` (cache 3/3, db 3/3, obj 2/2, obs 2/2, tp 1/1, tv 2/2, an 3/3, dc 8/8, agt 3/3, mod 3/3, ent 2/2, usg 4/4).
- No "shall/should/must" except 1 in db and 1 in agents; vague words ≤2 per set. No standing/PASS/SHA text found inside any set (grep hits for "accepted"/"pass" were behaviour words).
- Public surface: every package.json exports entry is named in its set, and every unit has test/public/exports.test.mjs (or .ts) with `deepEqual` on exact names; counts of deepEqual/keys assertions equal export entries for db(3/3), obj(2/2), tp(1/1), tv(1/1), an(3/3), dc(3/3), agt(2/2), ent(2/2); usg/obs/cache/mod assert per entry with IDs. Cache also has declarations.ts type check. config: 3 export entries, CFG-5.
- Dangling IDs: zero. Searched all .md/.ts/.mjs/.tsx in docs, packages, apps, tools, infra for IDs of these 13 prefixes: every cited ID exists as a bullet in its owner set.
- Statement-without-method: only OBS-33 (REQUIREMENTS.md:79) and AGT-79 (REQUIREMENTS.md:113; only cited in a src comment ai/agents/src/composition/index.ts:29) have neither a test-title ID nor (inspection/analysis/demonstration). Every other uncited statement (db 6, an 4, dc 4, ent 5, usg 2, tp 3, cache 4, obs 3 …) carries a method or is (not built).
- Source traceability is group-level: each capability group opens with "Constrained by [link]" (cache 3, db 4, obj 6, obs 4, tp 2, tv 1, an 8, dc 18, agt 5, mod 3, ent 3, usg 8 intro lines). Inline per-statement links/consumers are few (cache 1/24, tp 1/24, an 2/59, db 3/45, dc 19/102, usg 10/59). Confirmed pattern; whether each group's source is complete is NOT checked.

## Per-unit findings

### foundation/cache (B+)

- Confirmed defect: `(not built)` on CA-3, CA-7, CA-12, CA-15 (REQUIREMENTS.md:15,22,30,33) but no `todo`/`it.fails` anywhere in the unit's tests, and ordinary passing-looking tests titled CA-3 (test/unit/config.test.ts:28), CA-7 (unit/client.test.ts:86), CA-12 (unit/subscriber.test.ts:92,108), CA-15 (unit/subscriber.test.ts:177). src/subscriber.ts:109-110 implements the not-connected refusal and src/config.ts documents the 6379 default. The markers look stale (suspicion: statements are built; markers were never removed) — either way the rule "not built ⇒ expected-failure test" is broken for 4/4.
- test/integration/acl.test.ts:125,143: two untraced tests (skip-gated on CACHE_TEST_ADMIN_URL, not run by CI per its own header) prove channel/user isolation; no CA statement states that isolation (grep ACL in set: none). Lead: missing statement, or move to Known gaps (README:53 already says no deployed config uses it).
- Size: src 233 loc vs 911 test loc; 3 src files, none >400. Dist/README: README lists Source map/Using it/Development/Known gaps; fine.

### foundation/config (A)

- 5 statements, 5 tests (test/presets.test.mjs, 74 loc), CFG-5 surface = 3 JSON exports. Only one with no src. Small and clean. No public-surface test separate from presets.test.mjs (surface asserted via CFG-5 title in the same file; not verified further).

### foundation/db (A-)

- 10 of 11 untraced tests are test/unit/scripted-database.test.ts:20-125 (the `@offscreen/db/testing` scripted Db). The set mentions /testing once (DB-45 export list) but no behavioural statement for the scripted double → either missing statements or implementation tests; judge: legit implementation tests of a test double, but the double is a public export so it needs its own statements. unit/migration.test.ts:105 ("ledger must be an exact prefix of the history") untraced although migration statements exist → missing ID in title (lead).
- 25 migration files; Owned data present; schema is not in src (migrations/), good.

### foundation/object-storage (A) — 40/40 ID-titled, 31/32 cited (OBJ-33 max id, 32 statements; one uncited has method). Set cites TP/OS/UTF IDs as links.

### foundation/observability (A-)

- OBS-33 (best-effort export) unverified: REQUIREMENTS.md:79. OBS-16/17 `(not built)` have `{ todo }` at test/integration/postgres-metrics.integration.mjs:70,79 — correct pattern. 1 untraced title is the templated public test `${id} ${specifier}` (fine). 17 test files incl. helpers at test root (export-child.mjs, otlp-receivers.mjs, pool-metrics-support.mjs) not in a fixtures dir (layout inconsistency).

### foundation/temporal-payloads (A) — 22/22; one statement (TP-10, line 31) contains "accepted"-word hit only. test script uses native `test:native` with unshare/no-network. 5 statements without test ID have methods (3 inspection/analysis + 2 elsewhere).

### foundation/text-versioning (A) — reference model. 1 untraced test: test/unit/codec.test.mjs:255 "admission: the 65th waiter gets CodecBusyError…" belongs to TV-13/TV-14 (admission) → add ID. A `qualification/` dir under test/ is unusual (not run by `test`).

### platform/authn (A-)

- 56/56 tests ID-titled; 55/59 statements cited; AN-54..57 (not built) have `todo` at test/session.test.ts:77,93,96,99; AN-22 is "(not built: the display settings)" (line with partial marker) with a passing AN-22 test and a todo AN-22/AN-54 test: partial marking is non-standard.
- Layout inconsistency: tests sit at test/*.test.ts, not test/unit/; native/ and public/ subdirs. tests spread over 10 files, 2021 loc vs src 603.

### platform/document-collections (B+)

- Largest unit: src 7263 loc / 37 files; tests 11,660 loc / 29 files; set 203 lines / 102 statements.
- Src files >400 lines: src/search/search.ts 919, src/documents/edit.ts 582, src/editions/read.ts 514, src/db/tables.ts 489, src/content/content.ts 401. (search.ts at 919 is the single largest file in the audited set.)
- 88 of 269 tests untraced; concentrated: unit/grep.test.ts (14 of 18 untraced: SQL-statement shape, narrowing decisions, decode batches — "implementation tests of a hard internal algorithm", plausible but they assert SQL text, which verification.md discourages), unit/documents.test.ts 10 of 17, unit/content.test.ts 9 of 10, unit/search.test.ts 9 of 22, unit/bounded-match.test.ts 6 of 7, unit/tables.test.ts 4 of 5, indexed-search.integration 4 of 11, unit/grep-lines, grep-dialect, indexed-text, eligibility, preview-bounds (all 0 IDs) . Judge: mostly implementation tests of search/grep internals; content.test.ts and documents.test.ts look like missing-ID leads (content is a public concern).
- 13 `(not built)` statements (DC-10..15, 36..38, 49, 65, 66, 93) all have a `todo` (test/integration/spec-unbuilt.integration.ts:193-650, plus DC-49 also at unit/list-collections.test.ts:176 → duplicate expected-failure for one statement). Good.
- README (58 lines) has Layout/Storage and search/Known limitations; links an external design (LIB-D01 E2 §1, GitHub URL) from README:9 — history/rationale pointer, acceptable but a link to a work record.

### ai/agents (B+)

- Confirmed drift: README.md:51 names `src/workflows/attempt.workflow.ts` and `src/writing/run.ts` (Story Play consumer paths); neither exists (story-play/src now has attempt/run.ts, attempt/turn.ts, commands/run.ts). The renewal merged e6c836bb8 changed them.
- README.md:5 pins "The source map below was inspected at `cdfa111c1` plus AGT-SIMP-04": a commit SHA/standing in the README (the forbidden kind in sets; README tolerance is looser, still a history leak).
- AGT-79 has no test or method (see above). 96/96 tests ID-titled; 73/79 statements cited; 7 test files, 2816 loc; largest src file <400. No root export; two entries ./turn ./composition, both exact-name tested (AGT-78 etc.).
- 1 statement >600 chars.

### ai/models (B)

- Set is named CONTRACT.md (not REQUIREMENTS.md) — allowed by the skill's "rename nothing", but inconsistent (3 of 13 units: tv, mod, ent).
- 70 of 135 tests untraced. test/unit/proposal-lane.test.mjs: 40 tests, 0 IDs, 962 loc (header says it proves the lane's own ordering/classification/settlement); stream-guard.test.mjs 17/0 (446 loc); live-receipt.test.ts 7/0; preview-handoff.test.mjs 5/0 (the unit also exports `createLiveExchangeReceipt`, `runtimeObservationAuthentic`, `createPreviewHandoff`, but CONTRACT.md mentions receipt/commitment/qualified only 2 times total). Judge: these exercise public exports of the unit through requirement-like behaviour (proposals from tool-calls, continuation markers, stream caps, receipt authentication). They are specification-grade tests missing their IDs, or the set lacks statements for the live receipt/preview handoff (confirmed gap: MOD set has 37 statements for a 12-file/3384-loc unit; exports listed in MOD-33 include createLiveExchangeReceipt, runtimeObservationAuthentic, createPreviewHandoff).
- MOD-26 marked `(not built)` (CONTRACT.md:61) yet tests MOD-26 pass-style at test/unit/invoke.test.ts:460,543 and unit/coverage-statements.test.mjs:50; no todo. Same stale-marker pattern as CA. Also a file named `coverage-statements.test.mjs` is a coverage-chasing name (suspicion).
- src/execution/execute-generation.ts 446 loc (>400); only src folder `execution/` with 14 files.

### commerce/billing and commerce/pricing (n/a)

- Directories hold only README.md (34 and 31 lines): "README-only architectural reservation. No package manifest, export, dependency or source." They match `packages/commerce/*` in pnpm-workspace.yaml but have no package.json; neither appears in docs/architecture/building-blocks.md (only usage and entitlements do). They state Owns/Excludes, i.e. design intent with no requirement set, no owner approval trail visible, and no home in the building-blocks view → candidates for either the roadmap/product docs or deletion; not a defect in tests. Lead for owner.

### commerce/entitlements (B+)

- CONTRACT.md naming. 24/24 ID-titled but only 15 of 20 statements cited by tests; 5 rely on methods. Only 3 test files / 635 loc; ENT-docs say "No runtime consumer" (building-blocks.md:103) — fine by design.
- 1 statement >600 chars.

### commerce/usage (A-)

- 4 statements exceed 600 chars (up to 887) — compound, violates "Singular". README.md:19 references `src/db/permissions.ts` which does not exist in usage; it is packages/domain/admin/src/db/permissions.ts (relative-path drift).
- 3 untraced tests: test/unit/money.test.ts:15,64,99 clearly prove USG-41 (money exact/normalization/limits) → add ID. 57 of 59 statements cited. README has a "Specification tests" section (OK) and claims one advisory lock `714092631` for all changes (README:46) — a realised-mechanism claim; not verified against code.
- Tests: 12 test files (7 integration, 5 unit).

## Cross-unit findings

1. Prefix collisions: NONE among 46 sets found in packages/apps/tools/infra (AD ADW AGT AN API AW CA CFG DB DC DEV DS DV ENT GW IMG KND KUB LW MOD MQ OBG OBJ OBP OBR OBS OS PG RDS SP SPW STW STY SWB TMP TP TV USG WEB WH WL WRK). Near-collisions by cognitive load only: OS (infra object-storage) vs OBJ; OB* x4.
2. Sets with no declared prefix or no statement bullets (leads, outside the 15): infra/host (0 ID bullets, no prefix), infra/monitoring (0, "Type:" header style differs), tools/api-integration (0), tools/storyteller-publish (0), tools/db-migrations and tools/verification (no set at all), packages/domain/content-packages and storyteller (no set). packages/domain/admin has 3 ID bullets for an 80-line set (AD) and Stories 7 for 152 lines (STY) — different statement format than the `- **ID**` bullet convention (suspicion: tables or paragraphs; not verified).
3. First-line style varies: 13 units "Component requirements of `…`, ID prefix `…`" vs admin/stories "The requirement set of `…`, ID prefix" vs monitoring "**Type:**".
4. File-name convention: REQUIREMENTS.md in 10/13 library units, CONTRACT.md in 3 (text-versioning, models, entitlements). Skill says do not rename; but the worked example itself uses CONTRACT.md, so the exemplar sets the inconsistency.
5. Test runner: all 13 units use only `node:test` (0 files import vitest) while code-quality.md "(D) Test conventions" says "Vitest is the one test runner; node:test suites are migrated to it" and file pattern `*.test.ts(x)`. Confirmed rule/practice conflict, in every audited unit (and the skill's own text names both runners). Decide which is law.
6. Test file naming: three schemes coexist: `*.test.*` (unit), `*.integration.*` (db 1, obs 2, tp 2, dc 10, ent 1, usg 7), tests at test/ root (authn, config, obs helpers). Cache uses `integration/*.test.ts`. A naive `find -name '*.test.*'` misses 22+ integration files (dc, usg).
7. ID-in-title discipline by unit (ID-titled / all it+test): CA 30/33, CFG 5/5, DB 47/58, OBJ 40/40, OBS 40/41, TP 22/22, TV 19/20, AN 56/56, DC 181/269, AGT 96/96, MOD 65/135, ENT 24/24, USG 77/80. 8 of 13 units are ≥95%; the exceptions (DB 81%, DC 67%, MOD 48%) are where tests exercise public exports or internals without statements. Overall 702 of 879 counted it/test calls begin with an ID (80%; sums of the numbers above).
8. Stale `(not built)` marker without expected-failure test: cache (4), models (1). Where markers are right they use `todo` (obs, authn, dc). One-off partial marker form in authn AN-22.
9. READMEs leak history/stale paths after the Story Play renewal: agents README:5,51; usage README:19. Probably more in other packages (suspicion; only these 12 READMEs were path-checked: all `src|test|scripts|migrations` paths verified to exist except these).
10. Skip-gated/not-in-CI tests are called specification evidence: cache acl.test.ts (explicitly NOT run by CI).
11. Public-surface discipline is strong and uniform (confirmed).
12. Test double rule: scripted/fake-DB used by tests in db(3 files), dc(10), usg(7), ent(2), models(5), agents(4) while code-quality.md says SQL "never a mocked Drizzle client". Suspicion only: the scripted Db may be used only for logic that issues no assertions on SQL; DC's grep.test.ts asserts SQL statement text ("page statement", "candidate where") against a scripted executor.

## Top 3 defects per unit (file:line)

- cache: REQUIREMENTS.md:15,22,30,33 stale `(not built)`; test/integration/acl.test.ts:125,143 untraced with no statement; README.md:52-55 gaps imply CA-3/CA-12 behaviours still not wired in the API.
- config: none material (test/presets.test.mjs has the only tests; no separate public-surface test).
- db: test/unit/scripted-database.test.ts:20-125 (10 untraced tests of a public export); test/unit/migration.test.ts:105 untraced; DB-45 REQUIREMENTS.md:63 packs the whole surface into one statement (non-singular, but acceptable for surface).
- object-storage: none material.
- observability: REQUIREMENTS.md:79 OBS-33 unverified; test helpers at test/ root; OBS-16/17 still not built.
- temporal-payloads: none material; 5 uncited statements verified by method.
- text-versioning: test/unit/codec.test.mjs:255 untraced; CONTRACT.md naming; qualification dir unrun.
- authn: REQUIREMENTS.md AN-22 partial "(not built: the display settings)"; tests not under test/unit; AN-54..57 not built.
- document-collections: src/search/search.ts (919 loc); 88 untraced tests (grep.test.ts, documents.test.ts, content.test.ts); DC-49 todo duplicated (spec-unbuilt.integration.ts:288 and unit/list-collections.test.ts:176).
- agents: README.md:51 stale paths, README.md:5 SHA; REQUIREMENTS.md:113 AGT-79 unverified; 1 statement >600 chars.
- models: test/unit/proposal-lane.test.mjs (40 untraced tests, 962 loc), stream-guard.test.mjs (17), live-receipt.test.ts (7) + preview-handoff (5); CONTRACT.md:61 MOD-26 stale marker; src/execution/execute-generation.ts 446 loc.
- entitlements: CONTRACT.md naming; 1 statement >600 chars; 5 of 20 statements verified only by method.
- usage: test/unit/money.test.ts:15,64,99 untraced (USG-41); REQUIREMENTS.md four statements >600 chars; README.md:19 wrong path.
- billing/pricing: no set, no manifest, not in building-blocks view.

## Not assessed / limits

Coverage, runtime pass/fail, whether tests assert the statements (only titles and IDs), correctness of "Constrained by" sources, and whether (inspection) statements are really inspectable.
