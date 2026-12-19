# TP-03 | Story Play uses the store, its records carry their story, and late work after erasure leaves no readable text

**Type:** Feature
**State:** Proposed
**Blocked:** no (after TP-02)
**Parent:** [TP-E1](../EPIC.md)
**Target branch:** `implementation/text-persistence`, in one merge with TP-04 and TP-05
**Selected by:** not selected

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

### T01 | Story keys and composite references | Ready

- **Mechanism:** SP Drizzle tables and every insert site of the four tables. Each gains `story_id NOT NULL`. The keys are:
  - `story_step` unique `(story_id, id)`;
  - `story_attempt (story_id, step_id) → story_step (story_id, id)`, and unique `(story_id, id)`;
  - calls and revisions `(story_id, attempt_id) → story_attempt`;
  - revision `(story_id, step_id) → story_step`;
  - each text column `(story_id, …_text_id) → stored_text (scope_id, id)`, `MATCH SIMPLE`.
- **Inserts:**
  - `admit.ts` writes `input.storyId`;
  - `recordNotInvoked` gains `storyId` from `settle`'s `input.storyId`.
- **Tests first:** SP-205, both cases.
- **Stop:** an insert site without its story id in scope.

### T02 | Content through the store | Ready after T01

- **Mechanism:** every row of the table above calls `putTexts` or `readTexts` with the story as scope. Erasure calls `eraseScope`. Reads map `present`, `erased`, `missing` and `corrupt` onto SP-164.
- **Disappears:** `src/content/`, `db/tables/text.ts`, `storyText`.
- **Tests:** the retained `content`, `erasure`, `owned-data`, `reading` and `inspection` suites; `stored-data.ts` `tablesContaining` searches decoded store texts.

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
  - SP-204, both cases. The second needs a harness hook that settles an attempt that erasure failed directly.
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
