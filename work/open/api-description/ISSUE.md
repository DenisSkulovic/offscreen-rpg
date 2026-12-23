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

## Allocation

| Responsibility                                          | Owner                                   |
| ------------------------------------------------------- | --------------------------------------- |
| The description of the HTTP routes and the page over it | `apps/api`: it owns the routes          |
| The shape of an answer                                  | The package whose operation answers     |
| The endpoints of Web's own server                       | Out of scope: two probes and one beacon |

## Choices

- **`@nestjs/swagger`**, Nest's own package: it reads the Zod schemas already on the route parameters. It is a runtime dependency, because its decorators run where the controllers load; the release serves no page.
- **`@scarf/scarf`**, a dependency of the page's assets that reports installs to a third party, is refused in `pnpm-workspace.yaml`.

## Found while describing the routes
