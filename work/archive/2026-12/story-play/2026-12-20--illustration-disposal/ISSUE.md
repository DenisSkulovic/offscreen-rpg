# ILL-H01 | Erased illustrations are disposed of, and jobs past their deadline are cancelled

**Type:** Feature
**State:** Done
**Branch:** `change/ill-h01-illustration-disposal` (from `main`)
**Selected by:** owner, 2026-12-20 ("You own this all from start to end"), from [live illustrations](../../../../backlog/live-illustrations/PROPOSAL.md)

## Outcome

Erasing a story removes its illustration images from object storage and asks the image provider to delete its copies, retrying until both are confirmed. A job still unfinished at its deadline is cancelled at the provider so a queued job is not run and billed. Live generation stays disabled.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [OBJ-27, OBJ-28, OBJ-34](../../../../../packages/foundation/object-storage/REQUIREMENTS.md), [PIX-12, PIX-15, PIX-25, PIX-26](../../../../../packages/ai/images/REQUIREMENTS.md), [SP-216, SP-218, SP-220, SP-222](../../../../../packages/domain/story-play/REQUIREMENTS.md), [erasure](../../../../../docs/system/privacy-and-data-lifecycle.md#erasure).
- **Provider facts (fal docs, read 2026-12-20):** `PUT https://queue.fal.run/{owner}/{app}/requests/{id}/cancel` answers 200 `OK` (removed from queue), 202 `CANCELLATION_REQUESTED`, 400 `ALREADY_COMPLETED`, 404 `NOT_FOUND`. `DELETE https://api.fal.ai/v1/models/requests/{id}/payloads` deletes request I/O and CDN output files, answers 200 with `cdn_delete_results[]` (each `exception` null on success), 400 while the request is in progress, 404 unknown; it needs a key with `models:requests:write` and `assets:write`. Whether a cancelled queued job is billed is not documented ("you pay only for successful outputs").
- **Open questions:** none.

## Scope

- **In scope:** `delete` on object storage; `cancel` and `dispose` on the image generator (fal and scripted); a disposal queue table and its migration; erasure and late-job paths queuing disposals; the recovery pass draining the queue; cancel at the deadline.
- **Out of scope:** live activation, settlement evidence (Usage), a live qualification run (paid).

## Specification impact

| Specification | Disposition | Evidence or decision                       |
| ------------- | ----------- | ------------------------------------------ |
| Product       | unchanged   |                                            |
| System        | changed     | privacy and data lifecycle, erasure        |
| Component     | changed     | object storage, Images, Story Play (above) |

## Plan

Object storage sends `DeleteObject` (S3 delete is idempotent). The generator's fal adapter calls the queue cancel URL and the Platform API payload deletion with the same key; the scripted adapter answers from its script. Story Play adds a `story_illustration_disposal` table (key, request id, generator mode); erasure and the late-job branch insert into it in their transactions; a recovery Activity takes the oldest rows within its limit, deletes the object and disposes of the provider job, and removes a row only when both are confirmed. The deadline branch of the illustration Workflow calls a cancel Activity before ending.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 350            | 20               | 402          | 22             |
| Tests         | 450            | 0                | 859          | 12             |
| Documentation | 40             | 10               | 83           | 17             |

## Progress

Done 2026-12-20. Object storage `delete` (OBJ-34), images `cancel` and `dispose` (PIX-25, PIX-26), the `story_illustration_disposal` queue (migration 0032), erasure and the late job queueing disposals in their transactions, the recovery pass draining the queue in the SP-116 order within a 30 s share of each pass (`DISPOSAL_BUDGET_MS`), and the deadline cancel gated with `patched('illustration-deadline-cancel')`.

## Verification plan

- Specification tests for each statement above, written first and seen failing.
- Story Play unit, integration (erasure, illustrations) and durable (illustrations, recovery) suites; db-migrations checks; structure gate; one independent built-result review.

Generated and not counted: the 0032 snapshot and the schema baseline fixture (about 110 lines).

## Verification record

- **Reviews:** independent built-result review REVISE (H01 queue starvation; M01–M07), corrected; focused confirmation APPROVE (N01 budget equal to the recovery interval, fixed: 30 s). Lows recorded: L01 a store landing after its disposal ran leaves an orphan (needs a PUT delayed past a recovery pass), L02 an empty deletion report counts as disposed (check on the paid qualification), L03 the S3 delete repeats the error wrapper, L08 the disposal id is the illustration id.
- **PASS:** Story Play unit 102 (lines 48.6, branches 85.8; main 48.12 / 85.07); Images unit 64; object storage unit 39 and S3 integration against SeaweedFS 6/6; Story Play integration (illustrations, erasure, late-work) 32 and durable (illustrations, recovery) 25; db-migrations check:history, check:schema, test:run; check:trace, check:structure.
- **NOT RUN:** the live fal cancel and payload deletion (paid); a durable replay test of the patch gate (the harness has none); the browser journey (unchanged paths).
