# API-DOC-01 | the API describes itself, and a developer can browse and try it

**Type:** Feature
**State:** In progress
**Blocked:** no
**Parent:** none
**Target branch:** `main`
**Branch:** `api-openapi`
**Selected by:** owner, 2026-12-23

## Outcome

A developer opens one page on the local API and studies every route: what it is for, what it takes, what it answers, every way it can refuse, and whether it needs a session. The page is generated from the routes, so it cannot say something else than the code.

## Requirements

- **Kind of change:** requirements change. "An OpenAPI document" was listed under Not required; the owner reversed it on 2026-12-23.
- **Requirements built to:** API-80 to API-82 of [`apps/api`](../../../apps/api/REQUIREMENTS.md); SP-150 of [Story Play](../../../packages/domain/story-play/REQUIREMENTS.md), whose command answers had no response schema.
- **Unchanged and judging:** API-2, API-14, API-23, API-32, API-34, API-41, API-79.

## Scope

The description, its kept copy and the page of the Nest API. Not Web's server and not a generated client. What looked odd on the way is fixed too, listed below.

## Specification impact

`apps/api`: API-17, API-80 to API-82, the list of what is not required, the file and folder tables. Story Play: the row of `responses.schema.ts`.

## Allocation

| Responsibility                                          | Owner                                   |
| ------------------------------------------------------- | --------------------------------------- |
| The description of the HTTP routes and the page over it | `apps/api`: it owns the routes          |
| The shape of an answer                                  | The package whose operation answers     |
| The endpoints of Web's own server                       | Out of scope: two probes and one beacon |

## Choices

- **`@nestjs/swagger`**, Nest's own package: it reads the Zod schemas already on the route parameters. It is a runtime dependency, because its decorators run where the controllers load; the release serves no page.
- **`@scarf/scarf`**, a dependency of the page's assets that reports installs to a third party, is refused in `pnpm-workspace.yaml`.

## Plan

Requirements, failing tests, code, independent review, then landing on `main`.

## Verification plan

| What                                           | How                                       | Result  |
| ---------------------------------------------- | ----------------------------------------- | ------- |
| Each route is described completely             | API unit tests, 305                       | PASS    |
| The page loads locally and nowhere else        | API integration tests, 103 and 1 todo     | PASS    |
| The page works under the real security headers | Chromium, one route tried without session | PASS    |
| A signed-in developer tries a route            | The local applications                    | NOT RUN |

## Footprint

`apps/api`, the two schema files of Story Play, and the Zod version of nine units.

## Progress

Built and reviewed. Open: the signed-in journey.

## Review

An independent review of the built result found no changed behavior and two High findings: the paid commands did not state `outcome_unknown`, and three staff routes did not state `not_available`. Both are fixed, with `content_busy` on text reads, the webhook's body and header, and API-17, which left out the webhook. `refuses` is now required, so a route that says nothing does not compile. What stays loose: the document does not say that a body sent to a route that takes none can be refused.

## Found while describing the routes

Fixed here, because a true description needed it:

- Two versions of Zod ran side by side (4.6.5 in nine units, 4.6.7 in thirteen). All use 4.6.7 now; the release acceptance fixture under `infra/verification` keeps its own.
- Choice, retry and illustration request had no schema for their answer. Story Play now exports them.
- One controller held the commands and the reads of a story. The reads are in `story-reading.controller.ts`.
- The README's route table named routes that no longer exist. `openapi.json` replaces it.

Then fixed on the owner's word of 2026-12-23, each requirement first:

- **Lists ignored a cursor** (API-14). Every story list accepted both `cursor` and `before` and read one. The archive sent `cursor` to the passage list, which read `before`, so its second page was the first again. The name is `cursor` on every list now, the two operator lists that said `after` included, and a route that takes a query refuses any other field. No Web version was released with the old names (API-61).
- **Two codes for malformed input** (API-41). It is `invalid_request` on every route. The bodies of the story commands, the start key and the mode of the start offer are validated before the handler (API-14).
- **Telemetry** (API-50, API-51). The three missing routes are listed, a test compares the list with `openapi.json`, and an illustration request has its span.
- **Probes** are not rate limited (API-28).
- **The refusal codes** are listed under API-41, and a test holds every one to a route. Three that nothing could answer are gone, and so is a validation pipe answering `422` that no route used.
- **The release image** holds none of the page's assets (IMG-4). It was built once, and the application loads in it.

Decided by the owner on 2026-12-23:

- **Two routes nobody calls**, the documents of a collection and one of them, stay. Their caller is required and not built yet: looking inside a collection before attaching it ([STW-50](../../../packages/web/stories/REQUIREMENTS.md#required-behavior)).
