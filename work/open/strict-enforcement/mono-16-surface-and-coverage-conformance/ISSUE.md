# MONO-16 | Every package's declared surface is specified and tested; unexercised code is classified

**Type:** Improvement (requirements and verification conformance)
**State:** In progress
**Standing:** public surface done for every unit with an `exports` map; coverage classification and unverified statements remain.
**Blocked:** no.
**Parent:** [Strict enforcement](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-18 (direct: the declared package interface belongs in the requirements, with tests)

## Outcome

The rules now say ([documentation](../../../../.agents/rules/documentation.md#requirement-sets), [verification](../../../../.agents/rules/verification.md#tests-are-specification)): a package's declared public surface is a requirement; a public-surface specification test proves it against the built export map; a designed but not yet exported name is a `(not built)` statement with a `todo` test; code no specification test exercises is a lead to classify. This issue brings every unit to that rule.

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
2. Providers before consumers (foundation, platform, ai, commerce, domain, web, apps, tools), one unit per change, with the [component requirements skill](../../../../.agents/skills/component-requirements/SKILL.md): write the surface and statements, then the surface test, then conform the export map. Each unit gets one statement per export entry (the exact runtime names, taken from the built package and its consumers, not invented intent) and the surface test; a name no consumer uses and no requirement names is a lead, not removed here.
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

**Platform, ai and commerce tiers.** Added (unit tests): authn 5 (AN-8, AN-9, AN-17..19, AN-28; coverage 68.65% to 87.89%), document-collections 2 files (DC-48 cursor tamper, DC-53, DC-76), entitlements 9 on a fake executor (ENT-1..3, ENT-10, ENT-14, ENT-17; its `test` script now runs `test/unit`), usage 7 (USG-44 transaction failures and dead lock, USG-47 limits), models 10 (MOD-21, MOD-22, MOD-24, and the legacy-lane receipt checks below). agents: no stated behavior lacked a test. B (NOT RUN, integration or native): authn `db/queries.ts`, `auth.ts` revoke and update hook (AN-26..34, AN-50, AN-51 in `test/native`); document-collections editions, documents, grants, lifecycle, managed, grep and search (DC-1..64, DC-87..92 in `collections`, `spec-collections`, `exact-reads`, `search-grep`, `search-lexical`, `indexed-search`, `storage` integration); entitlements `setFeature`, quota within and exhausted (ENT-3..9, ENT-12, ENT-16, ENT-17 integration); usage operations, attempts, settlement, accounts, limits, reads (USG-9..40 integration).
Leads for the owner, none removed: (C) `live-receipt.ts` `runtimeObservationAuthentic` and `commitRuntimeObservation` carry money integrity for the legacy lane that Story Play still uses, but no MOD statement names them (MOD-33 states only the export); the tests added have no statement ID. If the legacy lane stays, state it; otherwise it goes when Story Play moves to `invoke`. (C) document-collections: adoption admission requires READ COMMITTED, "indexed text is unavailable", the digest-input guard and content memo eviction have no stated behavior. (C) authn `auth.ts` 96-97 tolerates a non-string redirect field. (D, unreachable) `usd-decimal.ts` `negative` throw (the pattern forbids `-`); document-collections `documents/path.ts` 1,024-byte arm (320 UTF-16 units cap a path at 960 bytes; DC-86 states both limits) and `not-string`; usage `inputs.ts` rethrow of a non-`MoneyFormatError`; authn `revokeCurrentSession` `!headers`; agents canonical-JSON arms, three Mastra-unavailable guards and a no-filesystem guard that the pinned `@mastra/core` (AGT-66) cannot reach. Removal needs the owner.
Still unclassified in `ai/models`, each small and stated (A leads, tests not yet written): `native-mapping.ts` token counts and malformed cost (MOD-19, MOD-26), `classify.ts` unsupported parts (MOD-14), `stream-guard.ts` size and cap arms (MOD-29), `transport.ts` scripted-transport arms (MOD-6), `result.ts` guards (MOD-27).

**Domain tier and the rest of `ai/models`.** Added (unit tests): stories 4 (alias collision and truncation, request-intent equality, issue formatting, initial creative settings), storyteller 2 (skill path, size and description bounds), admin 2 (fail-closed recheck, exact profile key set), models 5 (MOD-6, MOD-19, MOD-26, MOD-27, MOD-29), story-play 15 in three files (execution modes, read fence, retry admission, funded and prepared transactions; four files went from 25 to 75 percent to 100). Tests PASS: stories 49, storyteller 39, admin 39, models 160, story-play 437; eslint 0, tsc 0.
**`story-play` is only partly classified.** The agent read the uncovered lines for the files above; for the rest it classified from file role and the existing integration tests, not from the lines. Files holding about 3,400 uncovered lines are recorded as class B (NOT RUN, named integration suites: erasure, publication and prepared opening, launch and funding, workspace and drafts, retrieval and grep, mission composition, expense and inspection, workflows, reads), `generate-step.ts`, `create-activities.ts` and `recover.ts` as SPG-01's, and `activities/types.ts` and `writing/preview.ts` (0 percent) as unexamined. Still open for A (small, stated): `story-list.ts` and `archive.ts` read branches, `recovery/reconcile.ts`, `writing/steps/authorize.ts` and `execution-state.ts` branches, `commands/admission-refusal-codes.ts` 62-73, `retry.ts` 50-51 and 119-157 (no named integration test located). One timing-sensitive test: `seal.test.ts` "an aborted or out-of-time seal is busy" failed once and passed on rerun.
Leads, none removed: (D, unreachable) `commands/transaction.ts` `case 'conflict'` (real `financeTransaction` returns committed, denied or commitUnknown; verify against Usage's contract), `identity.ts:50-51`, storyteller `canonical.ts` and `builtins/digest.ts` equal-key arms, admin `local-profile.ts:174-175`, `authorization.ts:130-131` (unverified). (A, not done) storyteller `binary-file` for base64 entries needs a fixture; models `stream-guard` admit branches, `transport.ts:180-181` and `212-213`, `classify.ts` unsupported parts (MOD-14) need fixtures. `content-packages`: c8 reports dist lines there (its `tsconfig` emits no source map), so its gaps are unmapped.

**Web tier** (nine Vitest packages; coverage by `vitest run --coverage.enabled --coverage.include='src/**'`, the node/happy-dom project only). Added (jsdom component tests): admin 8 (ADW-2, 5, 9, 19, 21, 27), authn 3 (AW-2, AW-5), document-viewer 2 (DV-1, DV-7), http 14 (WH-1, 5, 7, 11, 23), library 8 (LW-2, 7, 12, 14, 16), stories 7 (STW-16, 17, 20, 21, 26, 34), story-play 15 (SPW-13, 16, 17, 20, 23, 24, 25, 28, 29, 31), story-workbench 9 (SWB-6, 7, 10, 11, 12, 13, 15). Lines before to after: admin 95.4 to 99.4, authn 94.9 to about 97, document-viewer 86.8 to about 93, http 91.2 to about 99, library 92.6 to 97.9, stories 88.0 to about 92, story-play 91.2 to about 95, story-workbench 93.2 to 97.6. Tests PASS: admin 77, authn 58, document-viewer 19, http 35, library 31, stories 67, story-play 79, story-workbench 61; eslint 0, tsc 0.
`design-system`: 56 percent lines in the unit project; the rest of its `components/` is covered by one story file per family (DS-36, DS-37; run by the `stories-light` and `stories-dark` projects) and the browser project, NOT RUN here. None of those stories has a `play` function, so open, close and focus return beyond rendering and axe are not proven; popover, tooltip, scroll-area and separator have no unit test.
Leads for the owner, none removed: (C) `PageIdentity` throws outside `OwnerScope` (authn-web); an image without alt text is shown by its address (document-viewer, DV-2 says only 'its alternative text'); the focus-return release branches (AW-14 says only 'visible focus'); in stories-web the template selection, customization panel, reference picker and prepared-experience list have no statement beyond STW-12 and STW-13 (STW-13 is 'not built' and only describes the detail view, so the list is not a conflict). (D) document-viewer `markdown-mode.tsx` percent-escape catch and the exhaustive `default: return null`; admin `notSavedReason` non-ApiError arm; http `input.ts:107` origin re-check (keep: security boundary); workbench `parseEvent` non-string guard; stories `use-launch.ts:199` inner abort check. Not classified (branch arms or not read): library `queries.ts`, `document-list`, `document-tree`, `publication-picker`; stories `my-stories-screen`, `read-failure`, `shared-list`, `customize-panel`; story-play `live/use-story-events`, `paid-button`, `use-command.ts` 104, 297, 330, 373, 385, 394; story-workbench `queries.ts`, `attempt-selector`, `document-panel` 71, 78-92, `timeline` 94-98.

Remaining for MONO-16: classify each unit's unexercised code from `pnpm coverage` and `pnpm coverage:web` (owner requirement decides: missing test, missing statement, or removal), number the unnumbered statements of the five sets that had no IDs, and retire the 81 unverified statements (42 in two observability units). Then classify each unit's unexercised code from the coverage report, and retire the unverified statements.

## Scope

- **In scope:** the declared surface (the `exports` map) of every unit, specified and tested, and the classification of unexercised code, as the Outcome states.
- **Out of scope:** changes to production behavior; an unmet statement is `(not built)` and owned by its own issue.

## Specification impact

| Specification | Disposition | Evidence or decision                          |
| ------------- | ----------- | --------------------------------------------- |
| Product       | Unchanged   | No product behavior                           |
| System        | Unchanged   | No guarantee of the system changes            |
| Component     | Changed     | Each unit's requirement set gains its surface |
| Related pages | Unchanged   | The strict enforcement epic lists this issue  |

## Verification plan

- **Acceptance criteria:** every unit with an `exports` map has a surface statement and a passing test; unexercised code is classified.
- **Checks:** each unit's specification tests and `pnpm check:structure`.

## Footprint

Specifications and specification tests; counts are in `git log` for the branch.

## Progress

Public surface is done for every unit with an `exports` map; coverage classification and unverified statements remain (see Verification record and Coverage classification).
