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

Build on the merged Story Play of TP-03 and USG-D02-02/03 as soon as they join their epic branches: requirements and failing specification tests, then the table and migration, admission, Workflow, acquisition and storage, publication, the view field and the asset read.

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
