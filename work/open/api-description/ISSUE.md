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
- **Unchanged and judging:** API-2, API-14, API-23, API-32, API-34, API-41, API-79. No route changes what it takes, answers or refuses.

## Scope

The description, its kept copy and the page of the Nest API. Not Web's server, not a generated client, and no change to any route: what looked odd is listed below.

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

| What                                           | How                                       | Result                        |
| ---------------------------------------------- | ----------------------------------------- | ----------------------------- |
| Each route is described completely             | API unit tests, 305                       | PASS                          |
| The page loads locally and nowhere else        | API integration tests, 103 and 1 todo     | PASS, before the review fixes |
| The page works under the real security headers | Chromium, one route tried without session | PASS                          |
| A signed-in developer tries a route            | The local applications                    | NOT RUN                       |

## Footprint

`apps/api`, the two schema files of Story Play, and the Zod version of nine units.

## Progress

Built and reviewed. Open: the signed-in journey, and the points below.

## Review

An independent review of the built result found no changed behavior and two High findings: the paid commands did not state `outcome_unknown`, and three staff routes did not state `not_available`. Both are fixed, with `content_busy` on text reads, the webhook's body and header, and API-17, which left out the webhook. `refuses` is now required, so a route that says nothing does not compile. What stays loose: the document adds `invalid_request` to every route with an input, also to the two of point 3, and does not say that a body sent to a route that takes none can be refused.

## Found while describing the routes

Fixed here, because a true description needed it:

- Two versions of Zod ran side by side (4.6.5 in nine units, 4.6.7 in thirteen). All use 4.6.7 now; the release acceptance fixture under `infra/verification` keeps its own.
- Choice, retry and illustration request had no schema for their answer. Story Play now exports them.
- One controller held the commands and the reads of a story. The reads are in `story-reading.controller.ts`.
- The README's route table named routes that no longer exist. `openapi.json` replaces it.

Open, none of it changed here:

1. **Two codes for the same mistake.** A malformed body answers `invalid_input` on the story commands, which Story Play validates, and `invalid_request` everywhere else.
2. **Lists accept a cursor they ignore.** Every story list accepts both `cursor` and `before` and reads only one, so the wrong name returns the first page instead of `400`.
3. **Two inputs without an API schema** (API-14): the client key of `GET /api/stories/starts/{clientKey}` and `mode` of `GET /api/stories/start-offer`.
4. **Three routes without a name in telemetry:** both illustration routes and the operator's spending page are missing in `observation/request-outcome.rules.ts`. The illustration request, which spends allowance, also has no operation span, unlike the other three commands.
5. **Two routes nobody calls:** Web never reads the documents of a collection or one of them; it only lists collections. No capability is proposed for removal: the reading screen is not built.
6. **The probes are rate limited** with every other route, 300 a minute for each address, so a busy prober behind one address could be told `429`.
7. **The refusal codes have no list in the requirements.** API-41 calls the table closed; only the code holds it.
8. **The release image carries the page's assets,** about 13 MB, without serving them: the package that describes routes depends on them.
