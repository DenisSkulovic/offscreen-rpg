# MONO-16 | Every package's declared surface is specified and tested; unexercised code is classified

**Type:** Improvement (requirements and verification conformance)
**State:** In progress (public surface done for every unit with an `exports` map; coverage classification and unverified statements remain)
**Blocked:** no.
**Parent:** [Strict enforcement](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-18 (direct: the declared package interface belongs in the requirements, with tests)

## Outcome

The rules now say ([documentation](../../../.agents/rules/documentation.md#requirement-sets), [verification](../../../.agents/rules/verification.md#tests-are-specification)): a package's declared public surface is a requirement; a public-surface specification test proves it against the built export map; a designed but not yet exported name is a `(not built)` statement with a `todo` test; code no specification test exercises is a lead to classify. This issue brings every unit to that rule.

## Requirements

- Each package or app with an `exports` map, or with consumers, has a requirement set that states the names each entry exposes.
- Each such unit has a public-surface test through its built export map, asserting the exact runtime names, and a type-level check where shapes matter.
- Each designed-but-withheld name is a `(not built)` statement with a `todo` surface test.
- Each unit's unexercised code is listed and classified: missing test, missing statement, or removed.

## Findings on 2026-12-18 (measured; the statement count is by `**PREFIX-n**` bullets and is approximate)

- Requirement sets: every unit has one. `ai/models`, `commerce/entitlements` and `foundation/text-versioning` keep `CONTRACT.md` (allowed by REPOSITORY-STRUCTURE); `domain/storyteller` and `domain/content-packages` state theirs in the README `#requirements` section. The first count of five missing sets looked only for `REQUIREMENTS.md` and was wrong.
- Statements named by a test: 935 of 1,169 in the sets that use the bullet layout; 142 verified by inspection, analysis or demonstration; 47 `(not built)`; 81 with no verification (two observability units under `infra/platform/observability/` hold 42 of them).
- Public-surface tests: `packages/foundation/cache` (`test/public/exports.test.mjs` and `declarations.ts`) is the only complete example; of 28 units with an `exports` map, entries are named in the requirement text for all but two (`foundation/db`, `web/admin`), and exact runtime names are asserted by a test in none but `cache`.
- Coverage: [MONO-17](../mono-17-coverage-run/ISSUE.md) adds the report (`pnpm coverage`, `pnpm coverage:web`); no unit has been classified from it yet. The 107 symbols un-exported by `99af52c2f` are in no requirement set except five limit constants, which now say so.

## Plan

1. A tooling issue adds a per-package coverage run (`node --test --experimental-test-coverage`, Vitest coverage for the web packages) as a script, with no threshold.
2. Providers before consumers (foundation, platform, ai, commerce, domain, web, apps, tools), one unit per change, with the [component requirements skill](../../../.agents/skills/component-requirements/SKILL.md): write the surface and statements, then the surface test, then conform the export map. Each unit gets one statement per export entry (the exact runtime names, taken from the built package and its consumers, not invented intent) and the surface test; a name no consumer uses and no requirement names is a lead, not removed here.
3. For each unit, run coverage, list unexercised code, classify it with the owner's requirement, and remove what no requirement needs.
4. Retire the 81 unverified statements (add the test or the verification method).

## Verification record

**Foundation tier** (`cache`, `config`, `db`, `object-storage`, `observability`, `temporal-payloads`, `text-versioning`): one `Public surface` statement per export entry (CA-23, CFG-1..5 with the first requirement set for `config`, DB-45, OBJ-33, OBS-36..40, TP-24, TV-25) and a test through each package's own export map. Unit tests PASS: cache 23, config 5, db 39, object-storage 34, observability 36, temporal-payloads 18, text-versioning 19. eslint 0 in each. Lead: `observability` OBS-35 (a fetch is a client span) fails intermittently on clean main too (2 of 3 runs), independent of this change.

Control change: `packages/foundation/config/package.json` is a protected quality control; it gains only a `test` script that checks the presets (nothing is weakened), joined with `--allow-control-change`.

**Platform, ai and commerce tiers** (`authn`, `document-collections`, `models`, `agents`, `entitlements`, `usage`): AN-58..60, DC-95..97, MOD-33..34, AGT-77..78, ENT-19..20, USG-52..55 and a test per entry. CommonJS packages (`authn`, `document-collections`, `entitlements`, `usage`) load each entry with `createRequire` so only real exports are compared. Unit tests PASS: authn 14 (+4 todo), document-collections 196 (+1 todo), models 145, agents 101, entitlements 2 (it had no `test` script; it now has one), usage 11; eslint 0. Leads, none removed: no consumer outside their package for `OWNER_TAG_PATTERN` (authn), `editDocument`, `getCurrentEdition`, `restoreCollection`, `retireCollection`, `searchDocuments` and three schemas (document-collections), `runtimeObservationAuthentic` (models), `FEATURES` (entitlements), `ATTEMPT_STATES` and `SETTLEMENT_KINDS` (usage `./db`); neither `@offscreen/usage/db` nor `@offscreen/entitlements/db` has an importer yet.

**Domain tier** (`stories`, `storyteller`, `content-packages`, `admin`, `story-play`): STY-1..3, STL-1..3, CPK-1, AD-1..3, SP-1..10 and a test per entry (story-play's in `test/unit`, so its unit glob runs it). Unit tests PASS: stories 45, storyteller 37, content-packages 30, admin 37, story-play 422; eslint 0, tsc 0. These five sets had no statement IDs; each now declares a prefix and numbers only its surface statements, so numbering the rest of each set is follow-up work (component requirements, one unit per issue). Leads, none removed: `createStory`, `saveConfiguration` and three constants and schemas (stories); nine profile-lifecycle names and `canonicalCreativeDefaults` (storyteller; the README already says the custom profile lifecycle has no production caller); `StarterReleaseError` (content-packages: the README claims API boot depends on it, check whether stale); `@offscreen/story-play/db` and `@offscreen/admin/db` have no direct importer (likely the db-migrations schema registry, not traced).

**Web and api tier** (nine `web` packages, `apps/api`): ADW-32..33, AW-27, DS-42, DV-15, WH-24..25, LW-21..22, STW-39..40, SPW-42..43, SWB-24..25, API-72..73 and a test per entry (vitest through the package's own name, which resolves to `src`; `apps/api` reads the built dist). Components are asserted by name and `typeof`, never rendered. Unit tests PASS: admin 69 (+2 todo), authn 55 (+1 expected fail, +4 todo), design-system 80, document-viewer 17 (+1 todo), http 21, library 22 (+2 todo), stories 60 (+7 todo), story-play 64 (+8 todo), story-workbench 52 (+1 expected fail), api 146; eslint 0, tsc 0. Defect caught in verification: authn's Vitest config includes only `*.test.tsx`, so the first surface test (`.ts`) never ran; it is renamed. Leads, none removed: `@offscreen/api/app` and `@offscreen/api/config` have no importer by name; `fetchHome` and `fetchStoryPage` (stories-web) are unchecked against `apps/web`; `PageIdentity` (authn-web) and several design-system sub-part names.

`apps/web` and the tools have no `exports` map, so they have no surface to declare; they take part in the later steps only.

## Coverage classification

Method: `pnpm -s exec c8 pnpm -s test` per unit (unit tests only); each uncovered range is read against the unit's requirement set and is classed A (stated, unverified: a unit test is written), B (covered by an integration test that cannot run in the agent environment: named, NOT RUN), C (not stated: a lead with a proposed statement) or D (unreachable by any input: a lead).

**Foundation tier.** Added: db 2 tests (DB-30, DB-32: `MigrationUnconfirmedError`), object-storage 1 (OBJ-13), temporal-payloads 2 (TP-6, TP-7, TP-11), text-versioning 1 (TV-10: payload not a Buffer, result over the limit; now 100%), observability 4 (OBS-13 now verified by test, OBS-14, OBS-21, OBS-27) plus a parent-link test and statement (OBS-34: a reduced span keeps its trace and parent identity, which no test covered). Fixed the OBS-35 flake: its test built a RegExp from random span-id bytes, so any regex metacharacter failed it; it now searches the bytes as text (six runs green). B (NOT RUN): `db/src/migrations/migrate.ts` and `cli.ts` success path and `database.ts` query timeout (db.integration, DB-18..41); `observability/src/postgres-metrics.ts` (postgres-metrics.integration, OBS-15/16).
Leads for the owner, none removed: (C) `scriptedDatabase` behavior is not stated (DB-45 states only the export); its `rowCount`, array-mode and bare-string arms are untested (proposal: state that it answers per its handler, including row counts and positional rows). (D) `db/src/migrations/cli.ts` outer `main().catch`: unreachable, kept as a guard against an unhandled rejection; `object-storage/src/s3-object-storage.ts:197` `!outcome.ok` after a clean stream: probably unreachable; `cache/src/subscriber.ts:28` `socket ?? {}` default arm; `scripted-database.ts:91-94` probably unreachable through Drizzle.

Remaining for MONO-16: classify each unit's unexercised code from `pnpm coverage` and `pnpm coverage:web` (owner requirement decides: missing test, missing statement, or removal), number the unnumbered statements of the five sets that had no IDs, and retire the 81 unverified statements (42 in two observability units). Then classify each unit's unexercised code from the coverage report, and retire the unverified statements.
