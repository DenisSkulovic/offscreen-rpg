# `@offscreen/cache` — Redis connection, client and subscriber

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

A thin layer over the official `redis` SDK (node-redis) for every process that uses Redis: the validated `REDIS_URL` setting, a command client that fails fast, and one dedicated publish-and-subscribe connection. Cache policy belongs to the consuming capability, which writes its cache-aside inline under the [Redis and caching conventions](../../../.agents/rules/stack-data.md#redis-and-caching). No capability caches through it yet; today the API and Worker use it to carry Story Play's progress hints and development previews ([0009](../../../docs/decisions/0009-redis-progress-hints.md)).

## Source map

| Path                             | Holds                                                                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `src/config.ts`                  | `readRedisConfig`                                                                                                       |
| `src/client.ts`                  | `createRedisClient`, `RedisClient` and the policy constants (deadline, queue limit, timeouts, reconnect, heartbeat)     |
| `src/subscriber.ts`              | `createSubscriber`, `RedisSubscriber`, `SubscriberListener`                                                             |
| `test/unit/` | Specification tests of this package's logic, with the SDK connection stubbed |
| `test/local/` | The client and subscriber statements with the real SDK over a loopback RESP stub, `test/fixtures/stub-redis.ts` |
| `test/integration/redis.integration.ts` | The client and subscriber statements against a real Redis                                                               |
| `test/integration/acl.integration.ts`   | ACL isolation of the hint, preview and cache users (see known gaps)                                                     |
| `test/public/`                   | Post-build checks of the export map and public declarations                                                             |

## Using it

The host parses the setting once, creates the client disconnected, calls `connect()` with a rejection handler, checks `isReady` when it needs to, and calls `destroy()` after it has stopped admitting work. A subscriber is created from a client built with the subscriber's own user URL; that client itself is never connected. A listener receives `null` after a reconnect, because messages may have been missed, and re-reads its truth.

Every command already has the deadline; a timed-out command may still have run on the server, so retry only an idempotent one. An inline cache-aside read looks like this:

```ts
const key = `library:document:v1:${tenantId}:${documentId}:${revisionId}`; // at most 256 bytes
await authorize(actor, documentId); // before any lookup
const hit = await redis.get(key).catch(() => null); // a failure is a miss
const parsed =
  hit === null || hit.length > 65_536
    ? undefined
    : schema.safeParse(JSON.parse(hit));
if (parsed?.success) return parsed.data;
const fresh = await loadFromPostgres(documentId, revisionId); // an origin failure propagates
await redis
  .set(key, JSON.stringify(fresh), { expiration: { type: 'EX', value: 300 } })
  .catch(() => undefined); // a failed SET never masks a valid origin result
return fresh;
```

Mutable data commits to PostgreSQL first and then deletes the key. That does not fence a delayed reader, so freshness comes from the expiry; an exact read resolves the authoritative revision or bypasses the cache. A miss followed by a `SET` can add two command deadlines to a request. An expiry is never extended on read. While Redis is slow or down, every read reaches PostgreSQL, so protecting PostgreSQL from that load is part of the consumer's design.

## Development

```bash
pnpm --filter @offscreen/cache typecheck
pnpm exec turbo run test --filter=@offscreen/cache          # unit and public checks; no Redis needed
pnpm --filter @offscreen/cache test:local                  # the real SDK over a loopback stub; no Redis needed
CACHE_TEST_ADMIN_URL=redis://127.0.0.1:<port> pnpm --filter @offscreen/cache test:integration
```

`test:integration` needs the administrator URL of a disposable loopback Redis (for example a throwaway `redis:8.2.11-bookworm` container published on `127.0.0.1` only). It creates its own ACL users with generated passwords, deletes them afterwards and refuses any host other than loopback.

## Known gaps

- The API validates its own `REDIS_URL` with a plain URL check ([`apps/api/src/config/env.schema.ts`](../../../apps/api/src/config/env.schema.ts)), not with `readRedisConfig`, so it accepts a URL without a user or password that the Worker refuses. Owner: the API.
- `test/integration/acl.integration.ts` proves an isolation between hint, preview and cache users that no deployed configuration has yet: the development Redis has one user and no preview user ([development Redis](../../../infra/development/README.md#optional-redis-service)). It verifies no statement of this package; it belongs with Story Play's held preview isolation ([risks and debt](../../../docs/architecture/risks-and-debt.md)).
- The [Redis platform](../../../infra/kubernetes/platform/redis/REQUIREMENTS.md) instance has no authentication, and this package refuses a URL without a user and password, so no application can use that instance until it gets authentication.
- [`infra/images/release/release-process-env-shim.mjs`](../../../infra/images/release/release-process-env-shim.mjs) describes this package as parsing `process.env` strictly and lists `REDIS_*` variables it no longer reads.
