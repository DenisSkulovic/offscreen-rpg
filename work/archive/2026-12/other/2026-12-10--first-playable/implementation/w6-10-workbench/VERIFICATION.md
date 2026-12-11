# W6-10 | Proof

Current standing: nonfinal metadata/transport checkpoint joined with DWB-E3-01 (`463fadfbf`). The [E3 join qualification](../../../../story-workbench/2026-12-09--dwb-e3-01-embedded-workbench/VERIFICATION.md#join-qualification-2026-12-09) records 21/21 native metadata SQL tests in `inspection-{access,launch}.integration.ts`, 8/8 player HTTP integration, typed native heartbeat and the two browser profiles (13 workbench / 15 ordinary, with 3 held / 2 blocked cases). Reuse those exact witnesses and their recorded revision limits; full G02/G03 is not accepted. The SQL subset exercises actual `readDevEvents`, replay audit commit/failure, metadata authority loss, launch and idempotent designation. Selected-attempt expense T03c: [focused corrective confirmation](../../../../../../sessions/entries/2026-12-09/story-workbench--expense-corrective-confirmation--8bce3bec21514a0cb5eda8da08db3c47.md) ACCEPT at `a46ea3242` for nonfinal local-profile integration, with reported Usage 9/9 and Story Play expense 8/8 native PG18.7 plus metadata 34/34; source remains on the Change branch. Full expense and joint browser qualification, consumer 50+ paging, sensitive body/revision/diff, stale-cookie/tag HTTP concealment and preview/ACL obligations remain open to their existing owners. No held case is released by this record.

T03 main checkpoint (2026-12-09, nonfinal source availability under the Wave VI trunk-construction commission; planner review ACCEPT, zero Critical/High): the candidate was merged with `origin/main` `abdf48661` without conflicts (tested tree: source `ddd765c43` plus the L01 commit on this branch) and joined to main as recorded in the [group register](../EPIC.md#construction-state-and-dispatch-2026-12-07). Merged-tree checks: Story Play typecheck and unit 406/406 (includes the dev-stream, progress-stream and player-phase suites that changed on main); native `inspection-{access,launch,publication-changes}.integration.ts` 34/34, 0 skipped, on a fresh disposable PostgreSQL 18.7 with its own roles; API build and `dev-stories` 13/13 (route absent without local registration and outside `development-poc`); Workbench typecheck and vitest 20/20; eslint and prettier on every file this branch changes; `lint:deps` 0 errors (35 existing warnings, none in these files). Container stopped and removed. **Proof limits:** the W6-11 browser witness for T03a/T03b is not run and belongs to the W6-11 custodian (`access.spec.ts`); body, revision, diff, expense, preview, Redis ACL and the full `test:integration` suite are NOT RUN; main's Worker and tracing changes were not rerun here. **Residuals:** L01, M01 and M02 are corrected on `change/w6-10-workbench` after this checkpoint: the panel says when the manifest is loading or failed and retries it; the native historical witness reads edition 1 while it is the head and again after editions 2 and 3; the 101-skill case compares the exact first 100 ids; a component test delivers a late changes answer and a late manifest after a selection change. The no-op publication case is not producible, because every generated passage creates a chapter file. The W6-11 browser witness stays with its custodian. Focused checks on the corrected candidate (base main `fae502b57`, disposable PostgreSQL 18.7, container removed): native `inspection-{access,launch,publication-changes}` 34/34, 0 skipped; `inspection-reads` unit 21/21; Workbench vitest 23/23 and typecheck; Story Play typecheck; eslint and prettier on the changed files.

T03a/T03b candidate (2026-12-09, `change/w6-10-workbench` at `618fec59e`; source `9a8826135`, `a4fd025a0`): admission-pinned configuration metadata and committed publication changes, native-qualified on a disposable PostgreSQL 18.7 (loopback container, own `game_migrate`/`game_runtime` roles created and dropped by the fixture, no other resource touched). Serial run of `inspection-{access,launch,publication-changes}.integration.ts`: 34/34, 0 skipped. Story Play unit 378/378; typecheck, eslint and prettier PASS on every changed file; API `dev-stories` 13/13 and Workbench vitest 20/20 from the build run on `a4fd025a0` (source unchanged except one unused import). Witnessed natively: configured skills in id order and truncation at 100, reference pins with exact editions, the pinned revision surviving a later configuration revision, a missing pinned revision as `corrupt`; create, modify, rename and remove against `collection_document_version`, a 63-row edition paging 50 then 13 without duplicates, an earlier edition unchanged after later publications, a failed earlier attempt carrying no publication id, a corrupt edition as audited `corrupt`, audit INSERT refusal and COMMIT refusal disclosing nothing, and the runtime role holding only INSERT and SELECT on the audit table. The launch harness role needed the five configuration tables added to its mirrored grants; `game_runtime` itself needed no grant change. **NOT RUN:** browser G03 (W6-11 `access.spec.ts` extension), held body, revision, diff, expense and preview cases, the full `test:integration` suite and Redis ACL. The container was stopped and removed after the run.

Planner built-result review: [T03a/T03b metadata checkpoint review](../../../../../../sessions/entries/2026-12-09/story-workbench--t03-metadata-review--ec93f6d3761b4f819f3844a6ca5712a5.md) at `cbf428ed7`: zero Critical/High, accepted for nonfinal source checkpoint subject to merged-tree checks and existing checkpoint custody. M01/M02/L01 remain owned by W6-10/W6-11.

Native gates use a disposable PostgreSQL 18 (`DB_TEST_ADMIN_URL`) and a disposable Redis with a dedicated ACL user. Unset means NOT RUN. Provider-free.

| Gate             | Before        | Content                                                                                                                                                                                                                          |
| ---------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G01 source       | Join          | `@offscreen/story-play`, `@offscreen/api`, the Worker and `@offscreen/story-workbench-web`: build, typecheck, lint and unit or component tests; migrations tooling tests                                                         |
| G02 native (T07) | Join          | The cases below                                                                                                                                                                                                                  |
| G03 browser      | W6-11 T01/T04 | DWB §10 "Live and browser"; share the explicit ordinary and opt-in Workbench profile / N03 receipt, metadata portion independent of held exact-body and preview cases. Native G02 revocation and audit witnesses stay mandatory. |

## G02 cases

The metadata subset of these cases (authority, audit, launch, configuration pins, publication changes) has native witnesses; the held body, revision, diff, expense and preview cases below are NOT RUN, and full G02 is not accepted.

**Authorization (DWB §10):**

- An ordinary owner of their own story without a designation gets 404.
- Two developers cannot inspect each other's non-designated stories.
- A designation revoked during a queued read or preview leads to the close.
- A stale cookie or tag is refused.
- A direct detail URL for a foreign attempt gets 404.
- A reference is shown only at its exact edition.
- A fixture containing a reasoning part never shows it.

**Deployment gate:**

- `production`, `staging` and unset, each with `DEV_INSPECTORS` set: the API and the Worker refuse to boot.
- Unset without `DEV_INSPECTORS`: the routes are 404 and there is no preview publish (spy).

**Audit:**

- One row per sensitive detail read and per delivered preview batch.
- Bounded at 5 batches/s.
- Audit unavailable means no disclosure, and the scripted step still completes.

**Admission and publication metadata checkpoint (T03a/T03b, NOT RUN):**

- Actual pinned configuration/profile/skill and reference metadata, historical selection after configuration change, missing and authored coverage, metadata-only projection, no content or raw reasoning, current authority and audit commit/failure.
- Exact committed publication delta at its managed collection edition, additions/changes/moves/removals, earlier failed retry does not acquire later publication, scoped cursor, bounded pages, corrupt coverage and historical stability. Native runtime-role witnesses, guarded API and isolated Workbench browser through the existing W6-11 profile. No actual request-body, working-revision, diff, expense or preview case is released by these metadata witnesses. Candidate-bound native and focused source/component evidence is recorded above; W6-11 browser and the specific residual proof cases in the linked planner review remain open.

**Revisions:**

- Concurrent working mutations.
- Revisions A/B/C with discard, move and remove, read exactly.
- A crash after commit before the optional capture shows a coverage gap, and the receipt stays authoritative.

**Diff:** an erased, corrupt or busy side, the 1 MiB / 200 ms bound, and an authored publication with no trace.

**Stream:**

- Replay after `Last-Event-ID`; initial and later replay-page audit commits before frames are available, audit failure yields no affected page, revoked session/designation between queued private frames closes; typed heartbeat reaches native EventSource without advancing cursor. Preview activation remains held.
- Malformed and foreign cursors reset.
- Preview never advances the cursor.
- A slow client is closed.
- A Redis restart triggers reconcile.
- A broker loss never changes the paid step's outcome.

**Launch:**

- An inspection opt-in outside `development-poc` is refused with no rows.
- A replayed launch makes no second designation.
- `hold` is refused for a non-inspector.
- `GET /api/dev/capabilities` answers `{inspect, hold}` for an allowlisted developer in `development-poc`, `{false, false}` for others there, and 404 in any other deployment; `/me` is byte-identical to W6-08's.
