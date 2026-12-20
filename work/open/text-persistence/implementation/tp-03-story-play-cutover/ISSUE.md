# TP-03 | Story Play uses the store, its records carry their story, and late work after erasure leaves no readable text

**Type:** Feature
**State:** Done
**Blocked:** no (after TP-02)
**Parent:** [TP-E1](../EPIC.md)
**Target branch:** `implementation/text-persistence`, in one merge with TP-04 and TP-05
**Selected by:** owner, 2026-12-20 (TP-E1 selected whole, TP-01 through TP-06)

## Outcome

Story Play writes, reads and erases text only through the store. Every record that names a text, step or attempt names one of its own story, and PostgreSQL enforces it (SP-205). Work that finishes after erasure stores and returns no readable text (SP-204). `src/content/` and `story_text` are gone from the source.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:**
  - SP-130, SP-131, SP-164, SP-204, SP-205;
  - the unchanged SP-64, SP-69, SP-160–163 and the publication statements;
  - TV-27, the caller contract.

## Scope

- **In scope:**
  - SP schema: the story key on `story_attempt`, `story_model_call`, `story_tool_call` and `story_workspace_revision`;
  - composite text, step and attempt references;
  - the write, read and erase callers;
  - the late-work outcome.
- **Out of scope:**
  - the committed migration (TP-05). Developers generate one locally to run database suites and never commit it.
  - Document Collections.
- **Investigated source:** `a8bd45047` and the [lock map](../../PROPOSAL.md#concurrency-and-lock-order).
- **Removed or replaced:** `src/content/{write,read,erase}.ts`, `src/db/tables/text.ts`, `storyText` from `./db` and the registry, and their content tests, which move to the store (TP-02).

**Every text write and erasure, and the lock it runs under (review 02 M1).** Each must still hold after this issue. The review checklist of every later Story Play change that writes text adds the row here.

| Site                                                 | Writes                   | Lock                                |
| ---------------------------------------------------- | ------------------------ | ----------------------------------- |
| `model-call/store.ts`                                | model input              | `lockStoryRoot`                     |
| `model-call/settle.ts`                               | model result             | `lockStoryRoot`, after Usage's rows |
| `workspace/tool-results.ts`                          | tool result              | `lockStoryRoot`                     |
| `workspace/file-commit.ts`                           | workspace revision       | `lockStoryRoot`                     |
| `publication/publish-step.ts`, `publish-proposal.ts` | passage                  | `lockStoryRoot`                     |
| `commands/start-prepared.ts` → `publish-prepared.ts` | prepared passage         | `lockStoryRoot` after create        |
| `progress/erase-story.ts`                            | erasure (`eraseScope`)   | `lockStoryRoot`                     |
| `workspace/tool-calls.ts` `recordNotInvoked`         | no text; gains `storyId` | none, as today                      |

## Subtasks

Order: T01 → T02 → T03. They are serial because they share the write sites. Shared: `test/spec/harness.ts` and `commands/admit.ts` (Entitlements edits both) → T01, by textual merge after Entitlements.

### T01 | Story keys on steps, attempts and their records | Ready

- **Mechanism:** SP Drizzle tables and every insert site of the four tables. Each table gains `story_id NOT NULL`.
- **Keys:**
  - `story_step` unique `(story_id, id)`;
  - `story_attempt (story_id, step_id) → story_step (story_id, id)`, and unique `(story_id, id)`;
  - calls and revisions `(story_id, attempt_id) → story_attempt`;
  - revision `(story_id, step_id) → story_step`.
- **Not here:** the text columns keep their current references to `story_text` until T02.
- **Inserts:**
  - `admit.ts` writes `input.storyId`;
  - `recordNotInvoked` gains `storyId` from `settle`'s `input.storyId`.
- **Tests first:** SP-205's attempt and step cases: the catalogue key, a model call, tool call or revision naming another story's attempt, and a revision naming another story's step.
- **Leaves runnable:** every SP suite, on a locally generated migration.
- **Stop:** an insert site without its story id in scope.

### T02 | Content through the store, with scope-keyed text references | Ready after T01

- **Mechanism:**
  - Every text column changes to `(story_id, …_text_id) → stored_text (scope_id, id)`, `MATCH SIMPLE`.
  - In the same change, every row of the table above calls `putTexts` or `readTexts` with the story as scope.
  - Erasure calls `eraseScope`.
  - Reads map `present`, `erased`, `missing` and `corrupt` onto SP-164.
- **Disappears:** `src/content/`, `db/tables/text.ts`, `storyText`.
- **Tests:**
  - SP-205's text cases, and the null-reference case;
  - the retained `content`, `erasure`, `owned-data`, `reading` and `inspection` suites;
  - `stored-data.ts` `tablesContaining` searches decoded store texts.
- **Leaves runnable:** every SP suite, on a locally generated migration.

### T03 | Late work after erasure | Ready after T02

- **Algorithm:** the design's [late work](../../PROPOSAL.md#late-work-after-a-story-is-erased).
  - Each writer calls `scopeErased` after `lockStoryRoot`.
  - `settle` re-reads the attempt's cancellation after the lock and never uses the flag read before its transaction.
  - On erased or cancelled, settlement records the call `settled` with no result text, writes no text and returns `failed / cancelled`. `model-step` then emits no preview and no observation.
  - A model input that cannot be stored is never sent.
  - A tool result is recorded without text, and the agent receives `cancelled`.
  - A workspace revision is not committed.
  - Publication refuses as it refuses `Cancelled`; confirm its check runs under the lock.
  - Any `putTexts` result `{ erased: true }` is the cancelled outcome.
- **Tests first:**
  - SP-204, both cases. T03 first writes the harness hook that settles an attempt which erasure failed directly, then writes the second case's body (TP-01 left it bodiless). That case must fail before T03's change.
  - Race tests R1–R5, R1b, R1c, R1d, R3b, with two connections and controlled interleaving.
- **Stop:** a path that cannot learn erasure under its lock.

Every subtask's gate is `pnpm check:structure`.

## Verification plan

- **Acceptance:** SP unit, integration and durable suites pass on the joint branch with no todo mark for SP-204 or SP-205. The negative case is R1, which fails before T03.
- **Not assigned here:** the migration of existing rows (TP-05).

## Footprint

| Lines        | Expected added  | Expected removed    |
| ------------ | --------------- | ------------------- |
| Product code | ~120            | ~333                |
| Tests        | race tests ~300 | content tests moved |

## Progress

Built on `change/tp-03-story-play-cutover`, which carries `change/tp-02-store`:

- T01 at `82a389629`;
- T02 at `6aed831e7`, `d776392b4` and `99b93e374`;
- T03 at `590d9f0c1`;
- review fixes at `c5dcb4a1f`.

It joins with TP-02, TP-04 and TP-05 after the joint gate.

## Verification record

Suites ran one at a time on a disposable PostgreSQL 18.7 (`tp-sp-pg`), against a locally generated migration that was never committed:

| Suite                        | Result                                                                                        |
| ---------------------------- | --------------------------------------------------------------------------------------------- |
| SP unit                      | 41 pass, 0 fail                                                                               |
| SP integration               | 218 pass, 0 fail, 4 todo (route allocation, owned data, inspection; these predate this issue) |
| SP durable                   | 5 pass                                                                                        |
| Red runs before T03's change | R1, R1b, R1c, R1d, R2, R3, R3b, R4 and SP-204 case 2 failed; R2b failed before the review fix |
| SP-204 and SP-205            | no todo mark left                                                                             |

**Accepted coverage choices:**

- R5 is the store's TV-30 test.
- R2 and R2b erase the scope while the attempt is still sealed. The real erasure also fails that attempt, so the under-lock check is defence in depth.
- The 5-level delta-chain erasure test passed before T03's change as well; erasure across chains already worked.

## Review

Built-result review 01 (independent, read-only, 2026-12-20): **REVISE**. Its conditions are closed at `c5dcb4a1f`, verified by the coordinator from the diff.

- **High-1:** the registry identity test still listed `storyText`.
- **Medium-1 (SP-204):** an erased sealed text escaped publication as a plain error. It now throws `StoryErased`, and the read runs inside the try that maps it to `cancelled`. The new test R2b covers it.
- **Medium-2:** R2 now asserts its exact outcome.
- **Low:**
  - `write_file` into an erased story is tested through the tool runtime (R3c);
  - the `storyErased` alias is removed;
  - `cancelRequestedUnderLock` is kept, as the design prescribes.

## Closure

- **Joint gate:** PASS on 2026-12-20 at `210abb07a`, with no source change since then. The only later commit un-marks the migration-0005 test, which passes 11 of 11 at `ae23810cb`. All suites ran on one disposable PostgreSQL 18.7, one at a time, with 0 failures:
  - TV: unit 24, integration 22;
  - DC: unit 186 (1 todo, DC-49), integration 140 (13 todo in `spec-unbuilt` that predate this epic, plus the migration-0005 test, since built);
  - SP: unit 41 (3 todo), integration 218 (4 todo), durable 5;
  - `tools/db-migrations`: 15 and 27, integration 46.
- **Pre-push:** PASS on `change/tp-05-cutover-migration` at `ae23810cb`.
- **Join:** joins `implementation/text-persistence` with TP-02, TP-03, TP-04 and TP-05 in one `--no-ff` merge.
- **Open epic obligations:** TP-06 reconciliation; owner authorization before any existing database is migrated; DC-66; erasure authority.
