# `@offscreen/cache` — server-side caching, the Redis connection and live listeners

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The home of caching on a server. Today it holds the cache in process memory, on [`lru-cache`](https://github.com/isaacs/node-lru-cache), and a thin layer over the official `redis` SDK (node-redis) for every process that uses Redis: the validated `REDIS_URL` setting, a command client that fails fast, and one dedicated publish-and-subscribe connection. What is cached, and under which key, belongs to the unit that owns the data, under the [caching rule](../../../.agents/stacks/redis/caching.md). It also holds the live listeners of a process (`LiveListeners`): a consumer opens one for a topic with its own permission function and reads a notice for each change, as Story Play does for its progress and inspection streams. The cache in Redis is not built yet. Today the API and Worker use Redis for the shared rate limits, Story Play's progress hints and development previews ([0009](../../../docs/decisions/0009-redis-progress-hints.md)).

## Source map

The folders under `src/`, and what each is for, are listed in [Folders](REQUIREMENTS.md#folders). Beside it:

| Path                                    | Holds                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `src/**/*.spec.ts`                      | Unit tests beside their files, with the SDK connection stubbed                                 |
| `test/integration/redis.integration.ts` | What the SDK and a real Redis do on a connection: refusals, late replies, drops, subscriptions |
| `test/public/`                          | Post-build checks of the export map and public declarations                                    |

## Using it

The host parses the setting once, creates the client disconnected, calls `connect()` with a rejection handler, checks `isReady` when it needs to, and calls `destroy()` after it has stopped admitting work. A subscriber is created from a client built with the subscriber's own user URL; that client itself is never connected. A listener receives `undefined` after a reconnect, because messages may have been missed, and re-reads its truth.

The durations of the commands that the SDK announces, with their names and how each ended, are recorded from the first client on ([CA-61](REQUIREMENTS.md#command-durations)), so a host starts its telemetry before it creates one.

Every command already has the deadline; a timed-out command may still have run on the server, so retry only an idempotent one.

A value that never changes and that many callers share is kept in process memory. Its owner creates the cache once per process, looks a value up by its version, and on a miss reads the source itself and keeps what it read:

```ts
const startedAt = performance.now();
const value = cache.find(key) ?? (await read());
// after a miss, when the value may be kept:
cache.keep(key, value, startedAt);
```

`find` returns the kept object itself, so its owner freezes a value before it keeps it. The first consumer is Storyteller ([STL-48](../../domain/storyteller/REQUIREMENTS.md#required-behavior)).

## Development

```bash
pnpm --filter @offscreen/cache typecheck
pnpm test:unit --filter=@offscreen/cache          # unit and public checks; no Redis needed
CACHE_TEST_ADMIN_URL=redis://127.0.0.1:<port> pnpm test:integration --filter=@offscreen/cache
```

`test:integration` needs the administrator URL of a disposable loopback Redis (for example a throwaway `redis:8.2.11-bookworm` container published on `127.0.0.1` only). It creates its own ACL user with a generated password, deletes it afterwards and refuses any host other than loopback.

## Known gaps

None is known.
