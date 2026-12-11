# 0002 | React, Next.js and TanStack Query for the client

- **Status:** Superseded by [0005](0005-next-react-web.md)
- **Date:** 2026-11-16
- **Scope:** Architecture
- **Decided by:** Owner

## Context

The first campaign client needed a web stack that reads private story state on the server, keeps one remote-data cache, edits forms safely and learns about committed changes without trusting the browser. The choice was made on 2026-11-12 and recorded on 2026-11-16 ([original record](https://github.com/DenisSkulovic/offscreen-rpg/blob/43cc44b0643e629ea0c7960208b66249b8ea428d/docs/decisions/D-0002--react-next-client.md)). The detailed client architecture was later retired.

## Decision drivers

- **Privacy.** Private data is scoped to its reader and never persisted in a shared client cache.
- **One source of truth.** Browser state never confers permissions or turns a speculative outcome into committed truth.
- **Industry convention.** Mainstream, well-documented libraries.

## Considered options

**Next.js App Router with server-rendered private reads, TanStack Query as the only remote-data cache, React Hook Form and Zod for edits, and authenticated server-sent events as an invalidation hint with HTTP GET as committed truth.** Meets every driver.

**Duplicate client stores for the same story, or persisted private query caches.** Two sources of truth, and private data left in the browser.

**WebSockets or Redis publish and subscribe as the player update bus.** A push channel that becomes a second source of truth.

**Optimistic committed game outcomes.** Shows outcomes the server has not committed.

## Decision

We will build the client on Next.js App Router and React, with TanStack Query as the only remote-data cache, React Hook Form and Zod for edits, and server-sent events only as a hint to read again.

## Consequences

- Committed truth always comes from an HTTP read.
- The libraries beyond React and Next.js need a fresh decision when the client grows again.

## Revisit when

- The client grows beyond the first campaign screens and needs a different data or transport model.

## Realized in

- [Building blocks](../architecture/building-blocks.md)
