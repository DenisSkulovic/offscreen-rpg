# ILL-03 | The API serves illustration requests and images, and the Worker runs the illustration Workflow

**Type:** Feature
**State:** In verification
**Parent:** [ILL-E1](../EPIC.md)
**Target branch:** `implementation/image-generation`
**Branch:** `change/ill-03-api-worker-illustrations` (from `change/ill-02-story-play-illustrations`, which it consumes)
**Selected by:** owner, 2026-12-20 ("continue toward the working vertical slice")

## Outcome

In development, a signed-in participant can ask for an illustration of a published passage over HTTP and read the stored image back; the Worker runs the illustration Workflow with the scripted generator. Live generation stays disabled.

## Requirements

- **Kind of change:** requirements change (the API and Worker composition statements), built to the baselined [ILL-D01](../../PROPOSAL.md) design and the Story Play statements SP-206 to SP-219.
- **Requirements built to:** [API-75, API-76](../../../../../apps/api/REQUIREMENTS.md), [WRK-62](../../../../../apps/worker/REQUIREMENTS.md), [SP-209](../../../../../packages/domain/story-play/REQUIREMENTS.md) (the composer offers the scripted generator in development only).
- **Open questions:** none.

## Scope

- **In scope:** the two routes; composing `illustrations` in the API and the Worker; registering the illustration Activities with the attempt path's change notice; the composer owning the development generator so both apps agree on the quote; the exports the API needs.
- **Out of scope:** the browser (ILL-04); live generation, provider configuration and spend; an operation span name for the request (the Collector keeps a second copy of that list).
- **Removed or replaced:** the Worker role's Redis client setup is extracted into one function (plain extraction, structure gate).

## Specification impact

| Specification | Disposition | Evidence or decision                                                    |
| ------------- | ----------- | ----------------------------------------------------------------------- |
| Product       | unchanged   | illustrations were baselined with ILL-02                                |
| System        | unchanged   |                                                                         |
| Component     | changed     | API-75, API-76 (API-35 allows `private`), WRK-62, SP-209 (one sentence) |

## Plan

The API controller calls `requestIllustration` and `readIllustration`; the image is streamed with its content type, `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`. `composeStoryPlayConfig` takes `illustrations: {storage, startIllustration}` and supplies the generators itself: scripted in development, none otherwise. The Worker passes the same, and its workload registers `createIllustrationActivities` when the configuration offers illustrations.

## Verification plan

- **Acceptance criteria:** request answers `202` with the maximum passed through; the image answers with the required headers; every `not_found` is a `404` problem; the Worker registers the Activities only where illustrations are offered.
- **Checks:** `apps/api/test/story-start-http.test.mjs`, `apps/worker/test/story-play-workload.test.mjs`, eslint of both apps and the package, `pnpm check:structure`.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 120            | 30               | 130          | 30             |
| Tests         | 70             | 0                | 69           | 0              |
| Documentation | 10             | 2                | 5            | 2              |

## Progress

Built. A running stack, the Temporal workflow and the browser journey were not run.

## Verification record

PASS: API test file (3 tests), Worker workload test file (4 tests), eslint of both apps and Story Play, builds of Story Play, API and Worker. `pnpm check:structure` shows only findings outside this change (unused exported types in `packages/ai/images`, from ILL-01). NOT RUN: durable or integration tests, a live stack, the participant journey.
