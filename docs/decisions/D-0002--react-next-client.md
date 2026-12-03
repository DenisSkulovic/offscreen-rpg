# D-0002 | React, Next.js, TanStack Query

**Original decision:** 2026-11-12, recorded 2026-11-16.
**Current standing (2026-12-03):** historical client stack selection. React and Next.js survive in [the web application](../../apps/web/README.md). The detailed campaign client architecture has been retired; this record does not establish current adoption or renewed selection of the other libraries and transports.

## Historical choice

Next.js App Router with server-rendered private reads, TanStack Query as the sole remote-data cache, React Hook Form and Zod for edits, and authenticated SSE as an invalidation hint with HTTP GET providing committed truth.

Rejected: duplicate client stores for the same story, persisted private query caches, WebSockets or Redis pub/sub as the player update bus, and optimistic committed game outcomes. Those technology choices require deliberate review when the client grows again. The underlying safety requirements remain: private data must be scoped and protected; browser state cannot confer permissions or turn a speculative outcome into committed truth.

The old stack selection is not a commission to reinstall its libraries or build its transport before the actual product need. A new client design must justify any changes and preserve authentication, privacy and authoritative-state boundaries. See [current web source](../../apps/web/README.md) and [open designs](../../work/designs/README.md).

[Original full ADR](https://github.com/DenisSkulovic/offscreen-rpg/blob/43cc44b0643e629ea0c7960208b66249b8ea428d/docs/decisions/D-0002--react-next-client.md).
