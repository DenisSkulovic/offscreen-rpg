# 0006 | Build the HTTP API with NestJS on Express

- **Status:** Accepted
- **Date:** 2026-12-10
- **Scope:** Architecture
- **Decided by:** Owner

## Context

The API is Storyhand's one HTTP boundary. It authenticates each request, validates it, calls the owning package and maps the result to a response. It also composes the story packages at run time and serves long-lived update streams. The business rules live in packages.

The [first technical architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/architecture.md#recommendation) (September 2026) chose NestJS, initially on its Express adapter, for clear application modules, dependency injection and HTTP integration, without Nest's microservice transports. The [client and identity design](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/client-and-identity.md#authentication-and-sessions) of the same day started on Express because the Better Auth integration for NestJS then described its Fastify support as beta, and it kept domain commands out of Next.js server code. Better Auth's handler was later mounted directly on Nest's Express server, without a community wrapper. A comparison with frameworks other than NestJS was not recorded; the options below add the mainstream alternatives a reasonable engineer would weigh.

## Decision drivers

- **Authentication before every operation.** Only the verified session user reaches an operation, and a missing session stops the request first ([authenticated actor scope](../system/platform/http-api-and-client-contracts.md#authenticated-actor-scope), [authentication and sessions](../system/platform/identities-and-access.md#authentication-and-sessions)).
- **A thin composition root.** Controllers authenticate, parse, delegate and map, and domain packages stay free of the framework ([P1](../architecture/solution-strategy.md#p1-applications-are-composition-roots), [P6](../architecture/solution-strategy.md#p6-guarantees-live-with-their-owner)).
- **Private projection at the boundary.** Responses carry only what the caller may see, validated against the package's schemas ([private DTO projection](../system/platform/http-api-and-client-contracts.md#private-dto-projection)).
- **Long-lived update streams** next to ordinary requests ([GET truth and SSE hints](../system/platform/http-api-and-client-contracts.md#get-truth-and-sse-hints)).
- **Maintainability.** A conventional structure an engineer or coding agent new to the code can follow.

## Considered options

1. **NestJS on its Express adapter.** Guards, modules, request lifecycle and ordered shutdown are built in, so authentication and composition use framework features rather than project code. Express is the adapter Better Auth's Node handler mounts on directly. Costs: decorators and dependency injection add concepts, and the API compiles with decorator support that no other workspace uses.
2. **NestJS on its Fastify adapter.** The same structure with a faster HTTP layer. At the time Better Auth's NestJS integration marked Fastify support as beta, and no measured throughput need called for the faster layer, so it did worse on the authentication driver for no gain.
3. **A minimal HTTP framework without dependency injection, such as Express, Fastify or Hono used directly.** Fewer concepts and a smaller dependency tree. Guards, module composition and shutdown ordering would be written and maintained in the project instead, which is the kind of custom machinery the maintainability driver avoids.
4. **Next.js route handlers as the API.** One fewer process. But the web application would import server packages and hold domain composition, which breaks the separation of the browser side and makes the web server a second backend ([P3](../architecture/solution-strategy.md#p3-the-browser-side-is-separate)).

## Decision

We will build the HTTP API as a NestJS application on its Express adapter, without Nest's microservice transports.

The NestJS dependency stays in `apps/api`; domain packages do not import it.

## Consequences

- Authentication guards, request validation and shutdown order use framework features, and Better Auth mounts on the same Express server.
- Because packages stay free of NestJS, replacing the framework is confined to the API application.
- Engineers and agents working on the API need to know Nest's modules, decorators and dependency injection.
- The Express adapter and its transitive dependencies are part of the API's security surface and need tracking for advisories.
- Express is not the fastest Node HTTP layer. A throughput need would first be met by switching Nest's adapter, which depends on Better Auth's support for it.

## Revisit when

- A measured API latency or throughput bound is not met and the HTTP framework is the cause.
- Better Auth, or another library the API depends on, drops support for Express or for NestJS.
- NestJS stops releasing versions that support the Node release line the repository uses.
- The API's composition shrinks so far that dependency injection no longer hides any wiring from the controllers.

## Realized in

- [Building blocks: applications and services](../architecture/building-blocks.md#applications-and-services)
- [Solution strategy: P1](../architecture/solution-strategy.md#p1-applications-are-composition-roots)
- [HTTP contract: authenticated actor scope](../system/platform/http-api-and-client-contracts.md#authenticated-actor-scope)
- [Identities and access: authentication and sessions](../system/platform/identities-and-access.md#authentication-and-sessions)
