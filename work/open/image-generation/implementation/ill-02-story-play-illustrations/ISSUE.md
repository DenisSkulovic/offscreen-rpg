# ILL-02 | A participant's illustration request becomes a stored image on its passage, funded through Usage

**Type:** Feature
**State:** In progress
**Blocked:** construction waits for USG-D02-02 (allocations) and TP-03 (text store cutover) on the branches it builds on, and for the next free migration number; requirements are written now
**Parent:** [ILL-E1](../EPIC.md)
**Target branch:** `implementation/image-generation`
**Branch:** `change/ill-02-story-play-illustrations` (from `change/ill-01-image-provider`, which it consumes)
**Selected by:** owner, 2026-12-20 (baseline OD-1 to OD-4; "continue toward the working vertical slice wherever dependencies permit")

## Outcome

In scripted mode, a participant requests an illustration of a published passage; one funded operation is admitted; a durable Workflow submits one job, polls it on timers, settles it, acquires and stores the image privately, and attaches it to that passage; the story view reports pending, shown or unavailable; the image is served only to current participants.

## Requirements

- **Kind of change:** requirements change, baselined 2026-12-20 ([ILL-D01](../../PROPOSAL.md)).
- **Requirements built to:** [reading and choosing: illustrations](../../../../../docs/product/experience/reading-and-choosing.md#illustrations); [privacy and data lifecycle: erasure](../../../../../docs/system/privacy-and-data-lifecycle.md#erasure); Story Play illustration statements (written with the construction, against the post-TP-03 and post-USG-D02 Story Play); [Images](../../../../../packages/ai/images/REQUIREMENTS.md).
- **Binding from TP-E1 (2026-12-20):** before storing anything derived from story text, check `scopeErased` under `lockStoryRoot` (SP-204), so a job finishing after erasure stores and returns nothing; `eraseStory` disposes of illustrations and their prompts as derived copies (SP-130); `story_illustration` keys to the story's own rows with a composite story key (SP-205); the prompt is read with Story Play's internal `readTexts` and no prompt is derived from an erased, missing or corrupt passage.
- **Funded path (resolved 2026-12-20 with MEX-D01):** illustrations call `@offscreen/usage/composition` directly. MEX's `runModelCall` is shaped around one synchronous LLM step and exposes no standalone reserve, authorize and settle; a shared funded-job unit is designed only when a second asynchronous consumer exists. Safety points carried over: membership and cancellation are re-checked inside the same finance transaction as `authorizeAttempt`, after the story lock (SP-176 lock order: finance, then story); reserve and authorize are separate commits and the job is submitted only after the authorizing commit; only a proven-unsent release allows a resend; the request id is reported as the effect id as early as it is known (`unknown` with `effectId`, USG-24); unknown is never zero.
- **Open questions:** none.

## Scope

- **In scope:** Story Play illustration record, migration, command, Workflow and Activities, publication, asset read, story view field, erasure of references.
- **Out of scope:** API routes and Worker composition (ILL-03); browser (ILL-04); stored-byte deletion and provider privacy qualification (live-activation blockers, OD-4).
- **Investigated source:** Story Play tables, reads, commands, Usage composition, Worker and API composition, browser story view, and the overlapping branches `change/tp-03-story-play-cutover`, `change/usg-d02-02-usage-metering-core`, `change/usg-d02-03-route-and-supplier`, at 95c26786b.
- **Removed or replaced:** nothing yet.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                                    |
| ------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Product       | changed     | [reading and choosing: illustrations](../../../../../docs/product/experience/reading-and-choosing.md#illustrations)                     |
| System        | changed     | [privacy: erasure](../../../../../docs/system/privacy-and-data-lifecycle.md#erasure) reaches illustrations; byte deletion `(not built)` |
| Component     | to change   | Story Play illustration statements, with construction                                                                                   |
| Related pages | unchanged   | Usage is source-agnostic (USG-45); object storage needs no change                                                                       |

## Plan

### Design

- **Record.** `story_illustration` (Story Play): `id` uuid key; `story_id`, `passage_number` with a composite foreign key to `story_passage (story_id, number)` (SP-205); `actor_id`; `operation_id` unique, to `usage_operation`; `state` `pending | shown | failed`, `failure` text; `submission` `unsent | sending | accepted | not_sent | unknown`; `request_id` (provider job id, the Usage effect id); `prompt_sha256`; `object_key`, `content_type`, `width`, `height`, `byte_size`, `image_sha256`; timestamps. A partial unique index on `(story_id, passage_number)` where `state <> 'failed'` keeps at most one live illustration per passage. The prompt is not stored: it is derived from the passage text when the job is prepared, so the record holds no copy of story text.
- **Admission** `requestIllustration(actor, {storyId, passage, maximum})`, a funded command: `lockPayer`, `lockAndAuthorize`, `assertStoryLive`; the passage is published; an existing pending or shown illustration is returned as is; the story's mode gives the generator (live has none while live illustrations are disabled: refused `writing_unavailable`); `maximum` must equal the quote (`maximum_changed` otherwise); `openOperation` with one allocation `{source: 'image', provider, item: model, maxMicrousd: quote}`, one attempt, a deadline; insert the row; after commit start `storyIllustrationWorkflow` with id `illustration/<id>`.
- **Workflow** `storyIllustrationWorkflow({illustrationId})` with Activities, each one transaction or one provider call:
  1. `authorize`: finance transaction, `reserveAttempt` (commit) then a second finance transaction that locks the story, re-checks the actor's play authority, the story is live and the passage exists, then `authorizeAttempt`. Refused → release, close failed, illustration failed.
  2. `submit` (one Activity attempt, no retry): a committed `unsent → sending` transition first; if the row is not `unsent`, nothing is sent and the outcome is `unknown`. Then prepare the job from the passage text (no prompt from erased, missing or corrupt text: release not-sent, fail) and `submit` once. `accepted` records `request_id`; `not_sent` releases with `notSent`; `unknown` records `unknown` and settles `unknown` with the request id if any: the hold stays, the illustration fails.
  3. Poll `status` on a durable timer (2 s scripted, 5 s live) until completed or failed, within a deadline (10 minutes); a deadline or `not_found` settles `unknown` and fails.
  4. `finish`: `result`, settle with its charge evidence (`exact` → `charged`; `unresolved` → `unknown` with the request id; a failure with exact zero → `not_charged`). Only a `settled` attempt with a succeeded image goes on: a transaction under the story lock checks the story is live, then `acquire`, validate, `putIfAbsent('illustrations/<id>')` (`already-exists` is read back and compared by sha256), then publication under the story lock: story live, `deliverability` clear, row to `shown` with the asset facts, `closeOperation delivered`. Anything else: `closeOperation failed`, row `failed`.
- **Reads.** The passage view gains `illustration`: `{state: 'none' | 'failed', maximum}` (offered), `{state: 'pending'}`, `{state: 'shown', width, height}`. `readIllustration(actor, storyId, passage)` checks read authority afresh and the story is live, then returns the stored bytes and content type of the shown illustration; anything else is `not_found`.
- **Erasure.** `eraseStory` deletes the story's illustration rows (references only; stored bytes stay, OD-4). A Workflow meeting an erased story stores and publishes nothing (`StoryErased`).
- **Composition.** `StoryPlayConfig.illustrations` (optional): `generators` by mode, `storage`, `startIllustration`. Worker and API wiring is ILL-03.

### Subtasks

| Id  | Outcome                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- |
| T01 | Story Play illustration statements; table, registry and migration; `requestIllustration`; view field; integration tests for admission |
| T02 | Workflow and Activities through acquisition, storage, settlement and publication; durable tests for the verification scenarios        |
| T03 | `readIllustration`, erasure; integration tests                                                                                        |

## Verification plan

- **Acceptance criteria:** the scripted journey stores and attaches the image; a duplicate request and a restarted Workflow submit no second job; a lost submit response stays unknown and held; an expired result fails safely; an unauthorized read is refused; reading and choosing work with an illustration pending or failed.
- **Checks:** Story Play unit, integration and durable tests for the illustration files only; `pnpm check:structure`.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 700            | 0                |              |                |
| Tests         | 500            | 0                |              |                |
| Documentation | 150            | 0                |              |                |

## Progress

Product and system requirements written. Construction starts from a merge of `implementation/text-persistence` and `implementation/usage-metering` once TP-02 to TP-05 and USG-D02-02 to 05 are joined there (both teams expect today, 2026-12-20); building on their unjoined local branches would mean re-merging moving work. Migration: the next free number on `main` when generated, regenerated (never hand-merged) if TP-E1 or USG-D02-E1 lands first. Usage route: provider is the billing supplier (`fal` or `scripted`), source `image`, item the model.

## Verification record

Nothing run yet.
