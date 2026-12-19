# Audit: domain packages (admin, content-packages, stories, story-play, storyteller) and apps (api, web, worker)

HEAD e6c836bb8, read-only. Counts are from grep; "test cases" = lines starting `it(`/`test(` (approximate: multi-line titles and table-driven cases are under-counted). Tests, builds and lint were not run.

## Summary table

| Unit             | Set (file, lines, prefix)                      | Statement IDs           | Test cases / title starts with ID | IDs untested                                          | (not built)                   | Grade |
| ---------------- | ---------------------------------------------- | ----------------------- | --------------------------------- | ----------------------------------------------------- | ----------------------------- | ----- |
| admin            | REQUIREMENTS.md 80, AD                         | 3 (public surface only) | 45 / 3                            | 0                                                     | 1, no ID, no todo             | D     |
| content-packages | README `## Requirements` 125-line README, CPK  | 2                       | 31 / 1                            | 1 (CPK-2)                                             | 0                             | D     |
| stories          | REQUIREMENTS.md 152, STY                       | 7                       | 93 / 9                            | 1 (STY-5)                                             | 6 bullets, no ID, no todo     | D     |
| story-play       | REQUIREMENTS.md 238, SP                        | 124                     | 247 / 237                         | 8                                                     | 0 (2 `todo` tests not marked) | B-    |
| storyteller      | README `## Requirements`, 226-line README, STL | 6                       | 94 / 10                           | 0                                                     | 1 (Portrait), no ID, no todo  | D     |
| api              | REQUIREMENTS.md 156, API                       | 74                      | 113 / 107                         | 11 (3 are explicit inspection etc.; 7 have no method) | 5                             | B     |
| web              | REQUIREMENTS.md 126, WEB                       | 57                      | 144 (incl. 37 e2e) / 47           | 8 (5 with no method)                                  | 4                             | B-    |
| worker           | REQUIREMENTS.md 136, WRK                       | 61                      | 61 / 60                           | 18 (17 carry a method; WRK-61 none)                   | 2                             | B+    |

## Per unit

### story-play (extra depth)

1. Set present, README line 2 links it. 124 distinct SP IDs, all defined as `- **SP-n**`. Headings: Purpose, Required behavior (13 sub-headings by capability, each "Constrained by" product/system links), Owned data (SP-160..165), Invariants (SP-170..176), Bounds, Best effort, Not required. Opening line has type, prefix, Owns and Does not own. This is the best-shaped set of the eight.
2. Shape defects:
   - IDs sit under the wrong heading: Public surface SP-150 is under Required behavior, SP-180..182 under Best effort (correct), and SP-191..199 under Bounds. IDs are not in numeric order and SP-201 sits mid-list after SP-69. Legal, but hard to scan.
   - SP-65..69 and SP-115 carry work-item vocabulary: "(I2, H02)", "(H01)", "(H05)", "(H06)", "SPG-D01", and a link to `work/open/story-play-generation-step/PROPOSAL.md` (REQUIREMENTS.md:80-88,140). That is rationale and provenance in a set, and work/ is temporary. The link dies at archive and the codes mean nothing without it.
   - SP-191, 196, 198, 199 are Limits with no value, "Policy" only, and have no test. SP-198 and 199 give no number or source constant. That breaks "name the source constant" (SKILL, Classification).
   - SP-150 states the surface in prose ("commands ... Nothing else is exported"), not as exact names per entry. The template and documentation.md want exact names per export-map entry.
3. Traceability: 53 links into docs/product, 109 links in total, only 1 broken (REQUIREMENTS.md:212, `src/renewal/compose.ts` does not exist; `src/compose.ts` does). Product pages it does not cite: story/knowledge-and-perspective, worlds-and-entities, storyteller/creative-behavior, experience/story-context, policies/content-safety (content-safety is cited by no unit set at all; see cross-unit). Product pages do not link down to components. That is by design, because docs/product has no SP refs.
   - Possible contradiction: SP-192 limits a passage to 2..5 options, sourced to ROADMAP "first increment". docs/product/story/options-and-choices.md:14,22 says "any number of options, including none; no required number". The Not required section holds this back, but the cap is a deviation from the product page, sourced to the roadmap, not to an owner decision on the page. Needs an owner decision or a product-page note.
4. Tests: 25 files (unit 5, integration 15, durable 2 plus harness). 247 cases, 237 titled with `SP-n`, no dangling IDs (116 of 124 IDs cited). SP-144..147 (inspection report content), SP-191, 196, 198, 199 have no SP-level test and no method. SP-147 is covered only at the API (`apps/api/test/dev-stories.test.mjs:138`).
   - Untraced cases: inspection.integration.ts:367 (sink failure; a lead for SP-141/182), owned-data.integration.ts:317 and 355, notices.test.ts:34, 48 and 60, content.integration.ts:85 and 108 (delta storage; implementation tests of a Text Versioning use, or a missing statement). These look legitimate, not noise.
   - Two `{ todo: true }` tests (inspection.integration.ts:162 SP-140 workspace diffs; owned-data.integration.ts:310 SP-160/165 index and uniqueness) name statements that are NOT marked `(not built)`. SP-140's todo says a diff is "needs target", yet `src/inspection/diff.ts` and unit tests `inspection-feeds.test.ts:19-33` exist. The todo may be stale (suspicion). Convention mismatch: todo without `(not built)`.
5. Surface: package.json has 6 exports. `test/spec/unit/surface.test.ts` asserts the export-map keys and the exact names of the root entry only. `./db`, `./inspection`, `./schemas`, `./worker` and `./workflows` names are not asserted. That is partial for SP-150.
6. Drift:
   - README has no "Known gaps" section although its line 4 says it holds them. `docs/guides/testing.md:76` points to the Story Play README for a "known hang" that is not described there (grep "hang" finds nothing).
   - README has no "Activity diagnostics" anchor. `apps/worker/README.md:28,56` link to `story-play/README.md#activity-diagnostics` (broken). The section was dropped in the renewal, but SP-182 still requires the behavior.
   - README "Source" links `work/open/story-play-renewal/PROPOSAL.md`, which becomes stale once it is archived.
   - No src file over 400 lines (max 300, `publication/publish-proposal.ts`). 96 src files, 9,369 lines. Tests are 11,056 lines (harness.ts is 1,290).
   - **Test wiring (confirmed):** `package.json:34-36` defines only `test:spec`, `test:spec:integration` and `test:spec:durable`; there is no `test` script. Root `test` is `turbo run test` (turbo.json:17) and `coverage` is `pnpm -r exec c8 pnpm run --if-present test` (package.json:23), so neither runs Story Play's 247 tests. The only CI reference is a build (`.github/workflows/code.yml:93`). `grep test:spec` finds nothing outside package.json.
   - Quote vocabulary left over: `src/compose.ts:99` `quoteOf`, `attempt/deps.ts:18`, `worker/activities.ts:23` use "quote" for a model-call concept. That may be legitimate (a model price quote), unverified.
     Grade B-: the set is strong and test-traced; the baseline is weakened by the unrun suite, leaked work-item codes, 8 unproven statements and broken README links.

### admin

- 80-line REQUIREMENTS.md, prefix AD, README line 5 links it. First line says what it is but not Owns / Does not own in the template's form. No Owned data heading although it writes `admin.access_audit` (Invariants "Audit content" covers part). Bounds is a good table with Limit/policy labels.
- **Only 3 IDs (AD-1..3, the public surface).** The 11 Required behavior bullets and 14 Invariants have none (30 bullets, 3 with ID). Tests cite no other ID (45 cases, 3 ID-titled). The set is not traceable to tests, against documentation.md "each statement carries a stable ID".
- "Features (not built)" has no ID and no `todo` test.
- Standing-ish text: "currently records no denial row ([known gaps])" (Invariants "Denial audit") and "(not built)" mixed in prose. Link at line 24 `docs/product/admin/accounts-and-spending.md#features` is broken (docs/product/admin does not exist; page is experience/operator-accounts-and-spending.md).
- README mentions `admin-allowance-grants.sql` (path check flagged it, probably under infra; unverified). Largest src file 240 lines. Grade D (content good, structure and traceability not done).

### content-packages

- No REQUIREMENTS.md; set lives in README `## Requirements` (allowed by REPOSITORY-STRUCTURE.md as the small-unit form). Prefix CPK. 2 IDs (CPK-1 surface, CPK-2 adjustments) for 15 bullets plus many paragraphs. CPK-2 is untested. 8 test files, 31 cases, 1 with an ID.
- README:113 cites `publication/verify-prepared.ts` (does not exist in story-play after the renewal) and "Story Play quote, launch" (README:112, 13). Stale vocabulary from before the renewal.
- No Owned data needed (stores nothing). 980 src lines, max 233. Grade D.

### stories

- 152-line REQUIREMENTS.md, prefix STY (declared in line 3, not in the "Component requirements of ... ID prefix ..., Owns, Does not own" first-line form). 7 IDs, 6 of them public-surface/read statements; 65 bullets without IDs. 93 test cases, 9 with an ID. STY-5 untested.
- **Six (not built) bullets** (Drafts block, erasure, configuration-edit route, capability-change route), no ID, no `todo`.
- Persists 5 tables but has no Owned data heading (retention appears under Invariants "Immutable history" and "Erasure").
- Bounds table has a "Standing" column ("Policy", "Product requirement") instead of Limit/Objective labelling. All are limits per the lead-in sentence, but the column is mislabelled.
- Text like "Today these copies are outside the reach of ..." (Invariants, Erasure) is current-state narration inside a requirement.
- README:96 refers to `reads/home.ts` (Story Play "home read"), which no longer exists after the renewal. This known-gap bullet is stale or needs to be re-pointed to `reads/story.ts`.
- 22 src files, 2,618 lines, max 307 (tables.ts). Grade D+.

### storyteller

- No REQUIREMENTS.md; set is README `## Requirements` (README 226 lines, so the "Requirements" is about 125 lines of it). Prefix STL, 6 IDs (surface STL-1..3, STL-4 manifest digest, STL-5 pin, STL-6 orientation). 59 bullets, 6 with IDs. 94 cases, 10 with an ID. Tests are not traced for the main profile lifecycle (create/save/restore/copy/members/visibility/idempotent mutations).
- Persists 8 tables (skill_blob, skill_version, storyteller profile tables); no Owned data heading.
- README holds `## Status and known gaps` with section 2 "Built and tested at package scope, not yet connected to production code": the lifecycle operations (create, save, restore, clone, members, visibility, getProfile...) are exported and tested but no consumer calls them. The set calls them intended capabilities; fine under the intent rule, but they are listed as Required behavior without `(not built)`, which is inaccurate for the API/UI part.
- "Structural debt, with baseline suppressions: create-profile.ts (createRoot) and mutation.ts (mutateExisting)" (README:~213). The owner's rule (memory: strict, no baselines) and AGENTS "structure gate" say no. grep finds no `eslint-disable` in src, so the suppression lives in a config or baseline file (not located; a lead).
- README:164 links `../story-play/src/inspection/context-metadata.ts` (does not exist). README:188 and 155 cite "Story Play quotes". 34 src files, 3,752 lines, max 299. Grade D+.

### api

- 156-line REQUIREMENTS.md, prefix API, README line 3 links it. First line correct (type, prefix, Owns, Does not own). Headings: Purpose, Required behavior, Invariants, Bounds, Not required (no Best effort, fine). 74 IDs, 113 cases, 107 ID-titled. No dangling IDs. 3 `todo` (API-68, API-70, API-71).
- Public-surface test `test/public-surface.test.mjs` exists.
- `(not built)` statements: API-68, 70, 71 have `todo`s. **API-31 and API-42 are marked not built but have passing tests citing them** (`integration/story-play-http.integration.mjs:152,228`, `http-contract.test.mjs:132`, `problem-details.test.mjs:91`), with no expected failure for the unbuilt part (API-42: `launch_unknown`/`certainAfter` still returned; API-31 needs a command identity).
- 7 statements with no test and no method: API-4, 8, 13, 24, 40, 44, 74.
- Broken ref: REQUIREMENTS.md:145 `src/http/launch-body-parser.ts` (does not exist). README:28,56,78 still say "quotes", `quotes.controller.ts` (no such file; `src/config/env.schema.ts:43` mentions "quote signer's ring").
- Thin: no SQL/drizzle in src; 59 files, 3,929 lines, largest 207. `catalogue.controller.ts` composes `listSelectableProfiles`; `dev-frames.ts` has heartbeat/interleave stream helpers (88 lines, transport mechanics, judged fine). `bootstrap/story-runtime.ts` (169) wires Temporal/Redis/object storage: composition, fine.
- Cites no docs/product page (0 product links, 8 system links). It does link the unit sets that own behavior. Acceptable for an app, but the product page-to-API path is by way of Story Play. Grade B.

### web

- 126-line REQUIREMENTS.md, prefix WEB, README line 3 links it. 57 IDs, 144 cases (e2e 37 + vitest in src/ and test/server), 47 ID-titled, so ~97 tests are untraced. That is the biggest untraced share in the audit. I did not sample all of them; many in `src/app/*.test.ts(x)`, `src/server/*.test.ts` and e2e are named by behavior. Suspicion: either statements are missing or the e2e journeys deliberately prove product pages, not WEB IDs.
- No method and no test: WEB-1, 4, 9, 23, 44. `(not built)`: WEB-36 (inspection), WEB-50, 56, 57 have no expected-failure test (the todo/fails grep finds none in web).
- 39 src files, 1,303 lines, max 252 (`server/request-telemetry.ts`). Thin: no domain logic found. Grade B-.

### worker

- 136-line REQUIREMENTS.md, prefix WRK, README line 5 links it. 61 IDs, 61 cases, 60 ID-titled (the tightest mapping). Template deviation: extra headings "Sources" and "Roles" between Required behavior and Invariants, with statements (WRK-45..55, 60, 61) inside them. IDs are out of order (WRK-59/60/61 appear after 45 to 55 and before 56..58).
- 18 IDs not cited by tests: 17 carry `(inspection)` / `(demonstration)` / `(analysis)`; WRK-61 (starter content release required) has neither test nor method. WRK-59 has a `test.todo`; WRK-58 is `(analysis)`.
- README:28,56 broken anchor into Story Play README. 10 src files, 1,383 lines, max 251. Thin composition root. Grade B+.

## Cross-unit patterns

Confirmed:

1. Two generations of sets. The sets written under the component-requirements skill (story-play, api, web, worker) number nearly every statement and prefix their tests; the older sets (admin, stories, storyteller, content-packages) number only the public-surface statements: 16 IDs on about 169 bullets, and their 263 tests carry 23 IDs. For those four, the rule "specification tests name the IDs they prove" is not met, and "which test proves requirement X" cannot be answered.
2. Persisting units (admin, stories, storyteller) lack an Owned data heading (self-audit item 16).
3. `(not built)` is applied inconsistently: ID-less bullets with no expected-failure test (admin, stories x6, storyteller), IDed ones with no `todo` (WEB-50, 56, 57; WRK-58), passing tests citing a "not built" statement (API-31, 42), and `todo` tests without the mark (SP-140, 160/165).
4. The Story Play renewal left stale references in neighbours: "quote(s)" in api README, storyteller README, content-packages README; `reads/home.ts` (stories README:96); `publication/verify-prepared.ts` (content-packages README:113); `context-metadata.ts` (storyteller README:164); `activity-diagnostics` anchor (worker README); `src/renewal/compose.ts` (SP set:212); `launch-body-parser.ts` (API set:145); `docs/product/admin/...` (admin set:24). 8 broken links/paths found by a link check over the 8 sets and 8 READMEs (out of 463 links checked).
5. Story Play unit tests are not reachable through `turbo run test`, `pnpm coverage` or CI (no `test` script). The strongest spec suite in the repo is excluded from the aggregate commands.
6. Work-item vocabulary and links to `work/` inside sets (SP-65..69, 115; admin set:78 links work/backlog/administration/PROPOSAL.md; Story Play README links work/open/...). These break when work is archived/deleted.
7. Content safety policy (`docs/product/policies/content-safety.md`) is cited by no unit set; no component claims to realize it (a lead for the product-to-component map; not verified against docs/system).
8. Apps are thin: grep finds no SQL/ORM in api/worker/web source, largest app file 252 lines, no src file over 400 lines in any of the eight units.
   Suspicions, not verified: web's ~97 untraced tests; stale `todo` for SP-140; the storyteller baseline suppressions (location not found); the SP-192 cap versus the product page's "any number of options".
   Not done: coverage, test runs, import-graph check for src modules no test imports (would need running tools), per-statement semantic check of the 124 SP statements against the product pages.
