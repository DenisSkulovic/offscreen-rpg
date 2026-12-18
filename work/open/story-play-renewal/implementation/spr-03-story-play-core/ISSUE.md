# SPR-03 | Story Play core: admission, publication and reads on the new tables

Part of [SPR-E1](../EPIC.md). **Kind:** requirements change, baselined. **State:** planned.

**Outcome:** a participant can start a story (prompt or prepared), read its start by client key, choose, retry a failed attempt and read everything they may read, through `createStoryPlay`, on the new tables. Attempts are admitted and their Usage operations opened, but nothing runs them yet (SPR-04). A prepared start publishes passage 1 at once.

**Requirements:** [Story Play](../../../../../packages/domain/story-play/REQUIREMENTS.md): Starting (SP-11 to SP-19), Continuing (SP-20 to SP-24), Admitting (SP-30 to SP-39), Retrying (SP-40 to SP-45, admission and closure), Publication (SP-80 to SP-85, the publication function), Reading (SP-89 to SP-99), Progress (SP-100, SP-101, SP-180), Erasure (SP-130 for stories with no running attempt), Owned data (SP-160 to SP-165), Invariants (SP-170, SP-171, SP-174 to SP-176), Bounds (SP-191 to SP-195, SP-198). Specification tests: `test/spec/unit/*`, `test/spec/integration/{starting,continuing,admitting,retrying,reading,progress,erasure,owned-data}.integration.ts`. Retrying and reading cases that need a running attempt pass at SPR-04.

**Mechanism map:**

| Mechanism                                                         | Disposition                                                                                                                                                         |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Old source and tests                                              | moved to `src/legacy/`, `test/legacy/` (T01); deleted in SPR-05                                                                                                     |
| Text storage (`legacy/content/`: Text Versioning chains, erasure) | **Modify into `src/content/`:** judged against SP-130, SP-164 and the tests; the new module keeps what they need. A source review records keep or rewrite per file. |
| Tables                                                            | **Add** the [data model](../EPIC.md#data-model) (T01)                                                                                                               |
| Commands (quotes, receipts, launches, opening start)              | **Remove** with the legacy folder; **Add** `src/commands/` (T03)                                                                                                    |
| Publication (foundation, passage, prepared)                       | **Add** `src/publication/` (T04): one `publishStep` and one `publishPrepared`                                                                                       |
| Reads, progress                                                   | **Add** `src/reads/`, `src/progress/` (T04, T05); the legacy SSE stream is judged and reused if it meets SP-100, SP-101, SP-198                                     |
| The spec harness                                                  | **Add** bodies for everything except `storyteller`, `runAttempt`, `recover`, `inspection` and the durable harness (T02); SPR-04 adds those                          |

## Subtasks

Base: the integration branch at its cut; recheck before dispatch.
Shared resources: the migration and `src/db` → T01; `test/spec/harness.ts` → T02 (then SPR-04); the root entry and `createStoryPlay` → T03; `src/content/` → T01; package `exports` → T01.
Order: T01 → T02 → T03 and T04 in parallel → T05.

### T01 | legacy move, data model and text storage | Ready

Mechanism: the source layout, the new tables and their migration, text storage.
Outcome: the old code builds and passes its own suites from `src/legacy/` and `test/legacy/`; the new tables exist through migration `0022_story_play_renewal.sql`; `src/content/` stores and reads text by content id with the four distinct states of SP-164; the migration registry (`tools/db-migrations/src/registry/story-play.ts`) registers both table sets.
Start from: `src/db/tables/*`, `legacy` content (`content/*.ts`), `packages/foundation/db/migrations`, `tools/db-migrations`.
Requirements: SP-160 to SP-165, SP-130 (content erasure), the EPIC data model and lock order.
Boundaries: no command, read or publication logic. Owns the migration, `src/db`, `src/content`, package `exports`.
Algorithm: the move is `git mv` plus import-path rewrites, nothing else; the export map points the legacy entries at `src/legacy/…`.
Disappears: nothing yet (the legacy content module stays for legacy code).
Tests: SP-160 to SP-165 stored-data cases (`owned-data.integration.ts`) that need only tables and content; the legacy suites still pass (`pnpm --filter @offscreen/story-play test`).
Gate: pnpm check:structure
Stop: a table name collision with Stories, Collections or Usage; a migration that cannot be applied on a database holding the old tables.

### T02 | harness bodies | Ready after T01

Mechanism: `test/spec/harness.ts` and `test/spec/integration/stored-data.ts`.
Outcome: `provision()` creates a disposable database (existing `test/fixtures/postgres.ts`), real Stories, Collections, Storyteller (with the `novelist` revision), Content Packages release, Usage and Entitlements, a controllable clock, recording `startAttempt` and `notify`, and a `StoryPlay` from `createStoryPlay`; `participant`, `addMember`, `removeMember`, `rows`, `operationOf`, `maximumFor`, `preparedPin`, `reviseExperience`, `novelist`, `profile`, `referenceLibrary`, `setCap`, `setPlatformLimit`, `holdLiveWriter`, `documentId`, `corrupt` and every `ProvisionOptions` entry except those of SPR-04 have bodies. The SPR-04 members still throw "not built".
Start from: `test/spec/harness.ts`, `test/fixtures/postgres.ts`, Usage and Entitlements test fixtures in their packages.
Boundaries: no production code. Signatures change only by adding; a changed signature is reported to the coordinator, who updates the tests in the same change.
Tests: harness self-checks are not written (no tests for test tooling); the integration suites exercise it.
Gate: pnpm check:structure
Stop: a fault (`failAt`) that cannot be injected without a production test hook; report it instead of adding one.

### T03 | commands and admission | Ready after T02

Mechanism: `start`, `readStart`, `choose`, `retry`, the refusal set, `createStoryPlay` and the root entry.
Outcome: the starting, continuing, admitting and retrying specification tests pass, except those that run an attempt.
Start from: Stories' creation (`@offscreen/stories`), Content Packages' release reads, Storyteller profile reads, Entitlements `checkFeature` and `checkQuota`, Usage `financeTransaction`, `openOperation`, `liveBusy`.
Requirements: SP-11 to SP-24, SP-30 to SP-45, SP-176, SP-191.
Boundaries: publication is T04's `publishPrepared`, called inside the prepared start's transaction.
Algorithm:

1. Parse the input; failure → `invalid_input`.
2. **Start:** look up `story_start (user_id, client_key)`. Found: equal request digest → the stored result with `replayed: true`; otherwise `start_conflict`. This runs before every check below (SP-22).
3. **Choose, retry:** authorize read on the story (SP-99, else `not_found`); lock the story row (Stories' order), then `story_choice (story_id, passage)` or the step. Choose: an existing choice with the same option → replay; a passage other than the current one → `out_of_date`; an option index outside the passage's options → `not_offered`; an existing choice with a different option → `already_chosen`. Retry: an attempt numbered one after the named failed attempt exists → replay; the named attempt `held` → `outcome_uncertain`; not the step's latest, or not `failed` → `not_retryable`.
4. Play capability (SP-33, else `not_found`); mode offered and scripted only in development (SP-122, `mode_unavailable`); `inspect` outside development → `inspection_unavailable`; profile, experience and customization checks for a start.
5. Cap `c` from `policy[kind][mode].cap`. An echoed maximum below `c` → `maximum_changed` with `c`; at or above, admit at `c` (SP-32).
6. Live mode only: `checkFeature(live_writing)` not held → `live_writing_unavailable`. Then, inside `financeTransaction`: `checkQuota(daily_steps)` not within → `daily_steps_used_up` with its end (ENT-5). A check that cannot answer throws, and nothing commits (SP-38).
7. In the same transaction: create the story through Stories (start only), insert `story_start` or `story_choice`, the step (start or choose), the attempt (`admitted`, cap `c`, start deadline from the policy), and `openOperation`. Usage's account-limit refusal → `allowance_used_up`, platform → `writing_unavailable`, `liveBusy` → `writer_busy`. A unique violation on `story_start` or `story_choice` aborts the transaction and restarts at step 2 or 3 once.
8. After commit: `startAttempt(attemptId)`, whose failure is logged and left to recovery (SP-50); then `notify(storyId)`, best effort.
9. A prepared start skips 5 to 7's step and operation: it creates the story, inserts `story_start` and calls `publishPrepared` in one transaction (SP-13, SP-14).

Disappears: none outside the legacy folder.
Tests: the files above; command `pnpm --filter @offscreen/story-play test:spec:integration` with `DB_TEST_ADMIN_URL`; negative: a replay after `live_writing` is revoked returns the step, and a fresh choice by the same participant is refused.
Gate: pnpm check:structure
Stop: a Stories or Usage call that cannot run inside one transaction with the inserts (report; never split the transaction).

### T04 | publication and reads | Ready after T02

Mechanism: `publishStep`, `publishPrepared`, the story view, lists, passages, the Library as of a passage, and spoiler classes.
Outcome: the reading and owned-data tests pass for published stories; `publishStep` is ready for SPR-04.
Requirements: SP-63, SP-80 to SP-85, SP-89 to SP-99, SP-160 to SP-165, SP-171.
Boundaries: no attempt execution; the attempt's activity (SP-92) is read from records SPR-04 writes, through `activityOf` (unit-specified), and reads as `orienting` until they exist.
Algorithm: `publishStep(attemptId, execution)`: one transaction in the lock order. If the step has a published passage → return it (SP-82). Refuse unless the execution is the attempt's, the attempt is `sealed`, and Usage `clearance` reports the operation clear (SP-80); if the admitting actor lost play capability, mark the attempt `fenced` and return (SP-85). Apply the proposal's Library changes through Document Collections' managed publication as one edition; write `story_document_class` for new documents (spoiler-sensitive unless ordinary; a revision keeps its class); insert `story_passage` numbered base + 1 with its options, provenance, profile revision, settings and edition; set the step's `published_passage` and the attempt `published`; `closeOperation(delivered)`; commit; then `notify`.
Tests: reading, owned-data and the publication-side cases of `publication.integration.ts` that a sealed attempt fixture can drive; the rest at SPR-04.
Gate: pnpm check:structure
Stop: a Document Collections publication that cannot join Story Play's transaction.

### T05 | progress and erasure | Ready after T03, T04

Mechanism: `subscribe`, change notices, `eraseStory`.
Outcome: progress and erasure tests pass for stories without a running attempt.
Requirements: SP-100, SP-101, SP-130, SP-180, SP-198.
Algorithm: `eraseStory` erases, in one transaction under the story lock, every passage, workspace revision, model input and output and tool result content of the story through `src/content`, keeps Usage records, and marks any non-final attempt for cancellation (SPR-04 honors it, SP-131).
Tests: `progress.integration.ts`, `erasure.integration.ts`.
Gate: pnpm check:structure
Stop: none beyond the epic's.

**Closure:** joins the integration branch with the suites named above passing at their stated scope; the README source map describes `src/` and `src/legacy/`.
