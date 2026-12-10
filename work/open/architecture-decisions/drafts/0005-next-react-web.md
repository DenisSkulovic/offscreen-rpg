# 0005 | Use Next.js App Router and React for the web application

- **Status:** Accepted
- **Date:** 2026-12-10
- **Scope:** Architecture
- **Decided by:** Owner

## Context

Participants and operators use Storyhand in a desktop browser. Visitors arrive without an account and need to see what Storyhand is quickly. Story screens are private, change with every passage and are interactive. The backend is a separate HTTP API.

The [first client design](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/client-and-identity.md#react-and-nextjs) (September 2026) chose Next.js App Router for the combined public site and private application. It noted that React with Vite and a router would be simpler if the whole product were a client application, accepted that caching and the server and client boundary then need explicit handling, and kept domain commands in the API rather than in Next server code. In November 2026 the original record [D-0002](https://github.com/DenisSkulovic/offscreen-rpg/blob/43cc44b0643e629ea0c7960208b66249b8ea428d/docs/decisions/D-0002--react-next-client.md) kept Next.js and React, and the [client architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/architecture.md#8-alternatives-rejected-no-open-architect-level-menu) of that time declined a client-only rewrite. D-0002 also chose data-fetching libraries and an update transport.

This record supersedes [0002](0002-react-next-client.md). It covers only the web framework. The library and transport choices of 0002 are not carried forward here; where they still apply, the web packages and the [HTTP contract](../system/platform/http-api-and-client-contracts.md#get-truth-and-sse-hints) own them. React Router's framework mode was not recorded as compared; it is included below as the mainstream alternative a reasonable engineer would weigh.

## Decision drivers

- **A fast first look for visitors**, who have no account and little time ([visitor](../product/foundations/stakeholders.md#visitor), [context of use](../product/foundations/stakeholders.md#context-of-use)).
- **Private data stays private.** An owner-scoped read is the only truth and private responses are not cached ([GET truth and SSE hints](../system/platform/http-api-and-client-contracts.md#get-truth-and-sse-hints), [selected resource authorization](../system/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1)).
- **The browser side is separate.** Browser code reaches the backend only over HTTP and holds no business rules ([P1](../architecture/solution-strategy.md#p1-applications-are-composition-roots), [P3](../architecture/solution-strategy.md#p3-the-browser-side-is-separate)).
- **Accessibility** of every story, scene and choice ([accessibility](../product/policies/accessibility.md#required-behavior)).
- **Maintainability.** A conventional, widely documented framework that engineers and coding agents already know.

## Considered options

1. **Next.js App Router with React.** Public pages can be prerendered. A private page reads the session on the server before rendering and redirects an unauthenticated visitor, so no private shell flashes. Interactive parts are client components. It is the most widely used React framework. Its costs: a second server process next to the API, a server and client boundary to keep straight, and framework caching that has to be switched off explicitly for private reads.
2. **A React single-page application built with Vite and a client router, served as static files.** Simpler: no UI server, no server components, nothing private cached on a server. But public pages render only after the script loads, and the session check happens in the browser after the page appears. It does worse for visitors and for keeping a private page from rendering before its session is known.
3. **React Router in framework mode (formerly Remix).** Comparable server rendering and data loading with a smaller surface. Less widely used, so it does worse on the conventional-framework driver, and it offers no capability this product needs that Next.js lacks.

## Decision

We will build the web application with Next.js App Router and React, as a thin application that mounts screens from the `web` package family and reaches the backend only through the HTTP API.

## Consequences

- Public pages can be served prerendered, and private pages know the session before they render.
- Web and API are two server processes to build, run and deploy.
- Each private read has to opt out of framework caching explicitly, and review checks it.
- Next.js server code is a rendering layer, not a second backend. Business rules and data access stay in packages behind the API.
- Screens live in `web` packages as plain React, which limits how far Next.js-specific code spreads, but a framework change would still touch every route and layout.
- Next.js major releases change rendering and caching defaults, so each upgrade is reviewed against the privacy drivers.

## Revisit when

- The product no longer needs public pages or a server-side session read before rendering.
- A Next.js release removes or changes a capability the web application relies on, such as server-side session reads or uncached private rendering, and the migration costs about as much as moving to another framework.
- Phones or tablets, a later context of use, become a main interface that a native client would serve better.

## Realized in

- [Building blocks: applications and services](../architecture/building-blocks.md#applications-and-services) and [web packages](../architecture/building-blocks.md#web-packages)
- [Solution strategy: P1](../architecture/solution-strategy.md#p1-applications-are-composition-roots) and [P3](../architecture/solution-strategy.md#p3-the-browser-side-is-separate)
- [HTTP contract: GET truth and SSE hints](../system/platform/http-api-and-client-contracts.md#get-truth-and-sse-hints)
