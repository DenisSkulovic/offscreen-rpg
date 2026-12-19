# SPR-03 | Story Play core: admission, publication and reads on the new tables

**State:** Done
Joined the renewal, merged to `main` in `e6c836bb8`; epic acceptance (built-result review, scripted journeys) pending.

Part of [SPR-E1](../EPIC.md). **Kind:** requirements change, baselined.

**Outcome:** a participant can start a story (prompt or prepared), read its start by client key, choose, retry a failed attempt and read everything they may read, through `createStoryPlay`, on the new tables. Attempts are admitted and their Usage operations opened, but nothing runs them yet (SPR-04). A prepared start publishes passage 1 at once.

**Requirements:** [Story Play](../../../../../packages/domain/story-play/REQUIREMENTS.md): Starting (SP-11 to SP-19), Continuing (SP-20 to SP-24), Admitting (SP-30 to SP-39), Retrying (SP-40 to SP-42 and SP-44, admission), Publication (SP-80 to SP-85, the publication function), Reading (SP-89 to SP-99), Progress (SP-100, SP-101, SP-180), Erasure (SP-130 for stories with no running attempt), Owned data (SP-160 to SP-165), Invariants (SP-170, SP-171, SP-174 to SP-176), Bounds (SP-191 to SP-195, SP-198); [Stories STY-4 and STY-5](../../../../../packages/domain/stories/REQUIREMENTS.md#required-behavior).

**Accepted at SPR-03:** `test/spec/unit/proposal.test.ts`; the cases of `starting`, `continuing`, `admitting`, `reading`, `progress`, `owned-data` and `erasure` that need no running attempt (a prompt start up to admission, a prepared story, choices on a prepared story's passage 1, refusals, reads of a prepared story). **Accepted at SPR-04:** every case that calls `startedStory`, `runAttempt` or `recover`, because a prompt story reaches a passage only by a run. The coordinator records the split by test title in the handoff; no fixture writes passages around the public commands.

**Mechanism map:**

| Mechanism                                                           | Disposition                                                                                                                                                       |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Old source and tests                                                | stay in place; deleted in SPR-05                                                                                                                                  |
| Text storage (`legacy/content/`)                                    | **Add `src/renewal/content/`** on the new `story_text` table, judged against SP-130 and SP-164; the handoff records, per legacy file, reused or rewritten and why |
| Tables                                                              | **Add** the [data model](../EPIC.md#data-model) (T01)                                                                                                             |
| Stories creation read and refusal subject                           | **Add** `readCreation` (STY-4) and the `not-available` subject (STY-5) in Stories (T03)                                                                           |
| Commands (quotes, receipts, launches, opening start)                | **Remove** with the legacy folder; **Add** `src/commands/` (T03)                                                                                                  |
| Browser-safe shapes, `checkProposal`, `activityOf`, the refusal set | **Add** `src/schemas/` (T03)                                                                                                                                      |
| Publication (foundation, passage, prepared)                         | **Add** `src/publication/` (T04): `publishStep` and `publishPrepared`                                                                                             |
| Reads, progress                                                     | **Add** `src/reads/`, `src/progress/` (T04, T05); the handoff records whether the legacy event stream was reused and why                                          |

## Subtasks

Base: the integration branch at its cut; recheck before dispatch.
Shared resources: the migration, `src/db`, `src/content`, package `exports`, scripts and `tsconfig.json` → T01; `test/spec/harness.ts` → T02 (later SPR-04); the root entry, `createStoryPlay`, `src/schemas` and Stories' `readCreation` → T03.
Order: T01 → T02 → T03 and T04 in parallel → T05.

### T01 | data model and text storage | Ready

Mechanism: the source layout, the new tables and their migration, text storage.
Outcome: the old code and its suites are unchanged; migration `0022_story_play_renewal.sql` creates the [data model](../EPIC.md#data-model) with its keys and indexes; `src/content/` stores and reads text by content id with the four distinct states of SP-164; the migration registry registers both table sets.
Start from: `src/db/tables/*`, `src/content/*`, `packages/foundation/db/migrations`, `tools/db-migrations/src/registry/story-play.ts` and its `schema-registry-identity` test, the package scripts and tsconfigs.
Requirements: SP-160 to SP-165, SP-130 (content erasure), the epic's data model and coexistence rules.
Boundaries: no command, read or publication logic.
Algorithm: the move is `git mv` plus import-path rewrites, plus exactly the script, tsconfig and export-map edits the [coexistence rules](../EPIC.md#coexistence-until-spr-05) list. A duplicate runtime export name stops the subtask.
Disappears: nothing yet.
Tests: the stored-data cases of `owned-data.integration.ts` that need only tables and content; the legacy suites (`pnpm --filter @offscreen/story-play test`, and `test:integration` where a database is available); the registry identity test.
Gate: pnpm check:structure
Stop: a table name collision; a migration that cannot apply on a database holding the old tables; a registry test that cannot hold two table sets.

**T01 record:** `c435d3401` + `ca3f01dcf` on `change/spr-03-story-play-core` (the earlier move commits `77b5e2b4a`, `815e8e9de`, `3f90545b5` are superseded in history). Old code unchanged apart from the `./db` re-exports and its export-list test. Tables in `src/renewal/db/tables/`, text storage in `src/renewal/content/` (legacy content: policy, errors and locks dropped; read and write rewritten keeping the chain read and the prepare-then-recheck write; erase rewritten for whole-story erasure), migration 0022 with a CHECK on SP-46's failure reasons, registry entries. Typecheck, legacy unit 437/437, `check:history`, `check:schema` and `pnpm check:structure` PASS; `content.integration.ts`, migration 0022 applied and all legacy integration suites NOT RUN (no database). For SPR-05: the new tables import the shared column helpers from the old `src/db/tables/columns.ts`; `story_model_call.state` has no stated vocabulary.

### T02 | harness bodies | Ready after T01

Mechanism: `test/spec/harness.ts` and `test/spec/integration/stored-data.ts`.
Outcome: bodies for `provision` and these members: `play`, `db`, `started`, `notices`, `logs`, `clock`, `policy`, `participant`, `addMember`, `removeMember`, `rows`, `maximumFor`, `preparedPin`, `reviseExperience`, `reviseProfile`, `novelist`, `profile`, `referenceLibrary`, `setCap`, `setPlatformLimit`, `holdLiveWriter`, `operationOf`, `documentId`, `corrupt`, `cleanup`; and these `ProvisionOptions`: `modes`, `deployment`, `policy`, `startFails`, `notifyFails`, `withoutNovelist`, `entitlementsFail`, `failAt`. Every other member keeps throwing "not built" and is SPR-04's.
Start from: `test/spec/harness.ts`, `test/fixtures/postgres.ts`, Usage and Entitlements test fixtures in their packages.
Boundaries: no production code. A signature changes only by addition; a change is reported to the coordinator, who updates the tests in the same change. `failAt` is injected through the database (a trigger in the disposable database) or a wrapped `Db`, never through a production hook.
Tests: none of its own (no tests for test tooling); the integration suites exercise it.
Gate: pnpm check:structure
Stop: a fault that cannot be injected without a production hook.

### T03 | commands, admission and shapes | Ready after T02

Mechanism: `start`, `readStart`, `choose`, `retry`, `src/schemas`, `createStoryPlay`, the root entry, and Stories' `readCreation` and `not-available` subject.
Outcome: the starting, continuing, admitting and unit tests pass within the SPR-03 acceptance above.
Start from: `@offscreen/stories` (`createStoryInTransaction`, `lockStoryRoot`, `readCurrentParticipant`, `readCaptureForAdmission`), Content Packages' release reads, Entitlements `checkFeature` and `checkQuota`, Usage `financeTransaction`, `openOperation` and the account lookup for a user.
Requirements: SP-11 to SP-24, SP-30 to SP-42, SP-44, SP-176, SP-191; STY-4, STY-5.
Boundaries: publication is T04's `publishPrepared`, called inside the prepared start's transaction.
Algorithm. Each command parses its input (failure: `invalid_input`) and then runs one `financeTransaction`. Inside it, in this order:

1. **Start.** `createStoryInTransaction(tx, actor, {operationId: clientKey, …}, origin?)`. A replay returns the story: load its opening step; a different mode or inspection opt-in is `start_conflict`; otherwise the stored result with `replayed: true`. `operation-conflict` is `start_conflict`. Its returned values: `invalid-input` and `invalid-settings` are `invalid_input`, and a removed member's replay is `not_found`. Its thrown `StoryCreationRefused`: `copy-first`, and `not-available` naming the `profile`, are `profile_unavailable`; `not-available` naming a `reference` is `not_found` (STY-5). A new creation continues at 3. Any refusal from here on is thrown out of the body, so Stories' creation rolls back with it (SP-19). Story Play's refusal and `NotYetClear` exceptions carry no `code` property, so `financeTransaction` never reads them as database errors.
2. **Choose, retry.** Lock the story root. Read authorization (SP-99) and play capability (SP-33): either missing is `not_found`. Then the identity: choose finds `story_choice (story, passage)`. The same option is a replay; a different passage from the current one is `out_of_date`; an option outside the passage's options is `not_offered`; a different offered option is `already_chosen`. Retry finds the attempt numbered one after the named one: if it exists, replay. Otherwise the named attempt `held` is `outcome_uncertain`, and one that is not the step's latest `failed` attempt is `not_retryable`.
3. **Pure checks.** The mode is offered and scripted only in development, else `mode_unavailable` (SP-122). `inspect` outside development is `inspection_unavailable`. The prepared start's pin and customization are `experience_unavailable` and `customization_not_offered`.
4. **Cap.** `c = policy[kind][mode].cap`. An echoed maximum below `c` is `maximum_changed` with `c`; otherwise admit at `c`.
5. **Live checks.** In live mode only: `checkFeature(live_writing)` not `held` is `live_writing_unavailable`; then `checkQuota(daily_steps)`: `quota_exhausted` is `daily_steps_used_up` with `until` = its day end, and `feature_not_held` is `live_writing_unavailable`.
6. **Writes.** `story_choice` for a choice, then the step (for a start or choice), then the attempt (`admitted`, cap `c`, start deadline from the policy), then `openOperation({ taskKey: 'story-play:attempt:<attemptId>', mode, accountId: the actor's account, capMicrousd: c, maxAttempts: the policy's model-call limit, deadline: the attempt's, actorId, purpose: 'story-step', storyId })`. Its results: `opened` continues. `account_limit_exceeded` is `allowance_used_up`. `platform_limit_exceeded`, `payer_missing` and `payer_disabled` are `writing_unavailable`. `live_busy` is `writer_busy`. `existing`, `conflict` and `invalid_input` are defects and throw.
7. **Prepared start.** It opens no Usage operation, so it runs in a plain `db.transaction`, not `financeTransaction`: steps 1 and 3, then `publishPrepared` (SP-13, SP-14). Stories' unique creation key converges concurrent identical starts.
8. **The transaction's result.** `busy` and `transaction_failed` throw `StoryPlayUnavailable`. `commitUnknown` throws `StoryPlayOutcomeUnknown`; the client repeats the command and the natural identity answers it (SP-22). A thrown refusal returns as the refusal value. A check that cannot answer throws, and nothing commits (SP-38).
9. **After commit.** `startAttempt(attemptId)`; its failure is logged and left to recovery (SP-50). Then `notify(storyId)`, best effort.

`readStart(actor, clientKey)`: `readCreation` (STY-4), then the opening step's state; no creation is `not_found` state.
Disappears: none outside the legacy folder.
Tests: the files above with `DB_TEST_ADMIN_URL`: `pnpm --filter @offscreen/story-play test:spec:integration`, and `test:spec`. Negative: a replay after `live_writing` is revoked returns the step, and a fresh choice by the same participant is refused.
Gate: pnpm check:structure
Stop: a Stories, Entitlements or Usage call that cannot run with `financeTransaction`'s `tx`.

**T02 record:** `23e0c6475`, harness bodies; first database run under T03 found and fixed its defects. **T03 record:** `9405f4675` (Stories STY-4, STY-5: `invalid-input` for malformed settings, `invalid-settings` for a prepared origin's ceiling, locks or preset), `c23ffb654`, `4d5aa90f7`, `967023b8a`, `ae0df4976`, `9473a43e2`, `105fe8fd6`. Stories unit 51 and PostgreSQL 34 PASS; legacy Story Play unit 437/437; typecheck, eslint and `pnpm check:structure` PASS. Story Play integration on a throwaway PostgreSQL 18.7: `starting` 4/25, `admitting` 5/18, `continuing` 0/14, `retrying` 0/18; every failure waits on T04 (reads, `publishPrepared`) or SPR-04 harness members, and open live operations left by earlier cases (`writer_busy`, `live_busy`) wait on SPR-04's `runAttempt`. SP-13's test was corrected to the real customization model (Stories' creative settings under the experience's ceiling and locks), not a requirement change. Every legacy command file was rewritten, not reused: it depends on quotes, receipts and the command table the target removes. Found on main: the checked-in novelist `profile.json` skill digests no longer match the skill files, so `publishBuiltinProfile` refuses it (`skill-mismatch`); the harness patches the digests; a separate fix is owed.

### T04 | publication and reads | Ready after T02

Mechanism: `publishStep`, `publishPrepared`, the story view, lists, passages, the Library as of a passage, and spoiler classes.
Outcome: the reading and owned-data tests pass within the SPR-03 acceptance; `publishStep` is ready for SPR-04.
Requirements: SP-63, SP-80 to SP-85, SP-89 to SP-99, SP-160 to SP-165, SP-171.
Boundaries: no attempt execution. The attempt's activity (SP-92) comes from records SPR-04 writes, through `activityOf`, and reads `orienting` until they exist.
Algorithm. `publishStep(attemptId, execution)` runs one `financeTransaction`, in the epic's lock order:

1. If the step already has a published passage, return it (SP-82).
2. Refuse unless the attempt is `sealed` and `execution` is its execution reference.
3. If the admitting actor lost play capability (SP-85), mark the attempt `fenced`, `closeOperation(failed)` with its execution, and return `fenced`.
4. Apply the proposal's Library changes with `commitManagedEdition` as one edition. Write `story_document_class` for new documents (spoiler-sensitive unless ordinary; a revision keeps its class). Insert `story_passage` numbered base + 1 with its options, provenance, profile revision, settings, edition and documents at hand. Set the step's `published_passage` and the attempt `published`.
5. `closeOperation(delivered)` with the attempt's execution. `closed` continues. `conflict` (the operation was already closed as failed, for example by a cancellation) throws, so nothing publishes, and returns `cancelled`. `execution_mismatch`, `operation_missing` and `invalid_input` are defects and throw. Then `clearance(tx, operationId)`. If it is `blocked`, throw `NotYetClear`, so the whole transaction rolls back, and return `pending`: the caller (SPR-04) publishes again later, and nothing is regenerated (SP-80, SP-82).
6. After commit: `notify`.

`publishPrepared` runs inside the start's body: `commitManagedEdition` with the experience's documents, then `story_passage` 1 with `authored` provenance and no step. Also yours: the `story_setting` table in migration 0022 (unapplied, so edited in place) with the mode and opt-in columns removed from `story_step`; both starts write it, and `storyMode` reads it (no deployment-default fallback). `publishPrepared` keeps the signature T03's stub declares.
Tests: reading, owned-data and the publication cases a prepared story drives. The rest are accepted at SPR-04.
Gate: pnpm check:structure
Stop: a Document Collections publication that cannot join the transaction (DC-34 says it can).

### T05 | progress and erasure | Ready after T03, T04

Mechanism: `subscribe`, change notices, `eraseStory`.
Outcome: the progress and erasure tests pass within the SPR-03 acceptance.
Requirements: SP-100, SP-101, SP-130, SP-180, SP-198.
Algorithm: `eraseStory` runs one transaction under the story lock. It erases every passage, workspace revision, model input and output, and tool result of the story through `src/content`, keeps the Usage records, and marks any non-final attempt for cancellation (SPR-04 honors it, SP-131).
Tests: `progress.integration.ts`, `erasure.integration.ts`.
Gate: pnpm check:structure
Stop: none beyond the epic's.

**T04 record:** `81db6a837` (`story_setting`), `741a915a4`, `ff09b46f6`, `0bfadf27b`, `161b40cea`, `1eaf97100` (structure split, one-locator Library reads), `84512849c` (SP-84: an authored opening has no profile). **T05 record:** `dbbb825b3` (subscriptions, erasure). Acceptance run at `84512849c` on a throwaway PostgreSQL 18.7: 38 of 204 spec integration cases pass; 160 fail only on SPR-04 harness members; 3 fail on open live operations left by earlier cases (B1, SPR-06 T08).

### T06 | built-result review corrections | Ready

From [the SPR-03 built-result review](../../reviews/spr-03-result-review-01.md): M1 a fenced attempt reads and retries as a failure with reason `cancelled` (fencing is a cancellation; SP-85 forbids reviving the attempt, not a new one), so `read-start` and `retry` agree and SP-85 says so; M2 a notice arriving during a recheck is delivered after it; M3 `publishStep` notifies on `fenced` too; M4 the story list's `opening_failed` carries its retry, the mode comes from `story_setting`, and a prepared story is recognised explicitly; M5 a passage given as a workspace file is checked against SP-194's length at publication; L1 delete the dead authored-profile lookup and treat an unparsable capture as an integrity failure; L2 the prepared start's database failures become `StoryPlayUnavailable`; L4 migration 0022 grants `game_runtime` UPDATE only on the columns that change (`story_step.published_passage`, the attempt's state columns) and adds the `story_step` to `story_passage` foreign key; L6 the EPIC lock order says what the code does. Then the README source map for `src/renewal/`, and the list of spec cases accepted at SPR-04 by title. Moved: H2 (the Library cursor exposes a withheld path) to SPR-06 T04 and T08 with A7; L3 and L5 to SPR-05 and SPR-04.

**T06 record:** M1 to M5, L1, L2, L4 and L6 built in `56ffb9bba`; README source map added. Not yet done: the database acceptance run after the fixes (another session held `game_migrate`/`game_runtime` on the shared cluster, so the spec harness refused to provision) and the by-title list of cases accepted at SPR-04.

**Acceptance:** at `2f8b5897a` (with SPR-06's Usage, Storyteller, Agents and Collections changes): legacy unit 437/437; spec integration 39 pass, 160 wait on SPR-04 ([listed by title](ACCEPTED-AT-SPR-04.md)), 3 wait on SPR-06 T08's harness isolation; typecheck and `pnpm check:structure` PASS. Review fixes after T06: `publishStep`'s notice split (complexity), and the old `publishAttempt` follows USG-44 (`9142d5295`).

**Closure:** joins the integration branch with the SPR-03 acceptance passing; the handoff lists the cases accepted at SPR-04 by title; the README source map describes the old modules and `src/renewal/`.
