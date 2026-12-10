# 0009 | Redis publish and subscribe carries progress hints and development previews from the Worker to the API

- **Status:** Accepted
- **Date:** 2026-12-10
- **Scope:** Architecture
- **Decided by:** Owner

## Context

While the Storyteller writes, an open browser should learn that a passage was published or that a status changed, so it can read the new state. In the development deployment, a developer who opted a story into inspection also sees the in-progress text. The Worker does the writing, but the browser's event stream is held by the API, which may run as several processes. Something has to carry a signal from the Worker to every API process.

The [first live writer progress design](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/agent-streaming/E1-DRAFT.md) compared Redis publish and subscribe, PostgreSQL LISTEN/NOTIFY, plain polling, Redis Streams and Temporal queries. The [current candidate (LWP-D01)](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-10--first-playable/live-writer-progress/E2-CANDIDATE.md), ratified by the owner on 2026-12-06, selected Redis publish and subscribe, with server-sent events to the browser and polling as the fallback. Redis was already a selected optional foundation ([Redis boundary](../system/platform/persistence-and-caching.md#redis-boundary)), and the 2026-09-17 architecture had named live fan-out as one of its possible uses.

## Decision drivers

- **Hints are best effort.** Progress hints and live previews are attempted; a missed hint is recovered by the next read, and losing a preview does not block, retry, settle or cancel paid work ([best effort](../../packages/domain/story-play/REQUIREMENTS.md#best-effort)).
- **Reads are the truth.** A hint carries no content, and the stream re-checks authority before each read it triggers ([reading and history](../../packages/domain/story-play/REQUIREMENTS.md#reading-and-history)).
- **Previews exist only in development and are audited.** Preview disclosure is limited to designated stories and revoked readers lose it ([development inspection](../../packages/domain/story-play/REQUIREMENTS.md#development-inspection)).
- **Redis is not authority.** Loss, eviction or restart of Redis changes no committed state ([Redis boundary](../system/platform/persistence-and-caching.md#redis-boundary)).
- **Simplicity.** One delivery mechanism, and no new infrastructure.
- **Confidentiality.** In-progress text is visible only to the intended consumer.

## Considered options

1. **Redis publish and subscribe.**
   - Best effort: at-most-once delivery with no replay, which the requirement accepts; streams reconcile from PostgreSQL on connect and reconnect.
   - Reads are the truth: hint channels carry only an opaque "changed" signal.
   - Previews: preview batches travel on a separate Redis user.
   - Redis not authority: nothing is stored.
   - Simplicity: Redis was already selected; one mechanism serves both hints and previews.
   - Confidentiality: depends on Redis access control isolating the preview user.
2. **PostgreSQL LISTEN/NOTIFY.**
   - Best effort and reads are the truth: fits well; a notification is sent only when the transaction commits, and nothing extra runs.
   - Previews: poor fit. Payloads are small and visible to every listener on the database, so preview text would still need another channel.
   - Simplicity: with previews on Redis anyway, it adds a second delivery mechanism for little benefit. The candidate preferred it only if the live preview requirement were narrowed.
   - Also needs a dedicated listening connection and a fresh read after each reconnect.
3. **Polling the authoritative read, with no push channel.**
   - Best effort and reads are the truth: the most reliable, and no extra service.
   - Previews: fails; no smooth in-step preview.
   - Simplicity: the simplest; load grows with the number of open viewers. Kept as the fallback when streaming is unavailable.
4. **Redis Streams.**
   - Replay is not needed, because PostgreSQL already holds every durable fact; Streams would add a second retention and cursor system that duplicates them.

## Decision

We will carry content-free progress hints, and development-only writing previews, from the Worker and the API to the API's browser streams over Redis publish and subscribe.

Previews use a separate Redis user from hints and caching. PostgreSQL reads stay the only source of what the browser shows, and a browser without a working stream polls that read.

## Consequences

- One mechanism serves both player hints and developer previews, on infrastructure the system already uses.
- A lost hint, a Redis restart or a dropped subscription loses nothing; the stream reconciles from PostgreSQL on connect, on reconnect and with its heartbeat.
- Each API process holds a dedicated long-lived subscriber connection, separate from the command client and its short timeouts.
- The story routes in development need a running Redis.
- In-progress story text passes through Redis in development. Until access isolation of the preview user is proven, the preview stays held ([risks and debt](../architecture/risks-and-debt.md)).
- There is no ordering or delivery guarantee for hints, so a hint is only ever a prompt to re-read.

## Revisit when

- The live preview requirement is removed or narrowed to content-free metadata, so that LISTEN/NOTIFY or polling alone would serve.
- A requirement appears for replayable progress events that PostgreSQL reads cannot serve.
- A release environment is chosen in which Redis is not available.

## Realized in

- [Building blocks](../architecture/building-blocks.md)
- [Information view](../architecture/information.md)
- [Continuing a story](../architecture/runtime/continuing-a-story.md)
- [Best effort](../../packages/domain/story-play/REQUIREMENTS.md#best-effort)
- [Redis boundary](../system/platform/persistence-and-caching.md#redis-boundary)
