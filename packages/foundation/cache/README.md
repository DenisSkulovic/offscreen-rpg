# `@offscreen/cache` — native Redis integration

Optional read acceleration for deployable apps. The package is a small, conventional layer over the official `redis` SDK (6.4.0): validated configuration, a safely configured client and a per-command caller deadline. It owns no cache policy: the consuming capability writes its own cache-aside inline. [Data integrity](../../../docs/system/data-integrity.md#invariants) owns the product boundary and [stack data conventions](../../../.agents/rules/stack-data.md#redis-and-caching) own the rules. **No application consumes this package yet and nothing is activated.**

## Requirements

The requirement set of this package, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). That a cache is never authority is a system guarantee in [data integrity](../../../docs/system/data-integrity.md#invariants); that authorization precedes any cached lookup is in [identity and access](../../../docs/system/identity-and-access.md#authorization); what keys and telemetry may contain is in [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#invariants); that an optional cache never fails readiness is in [observability and operability](../../../docs/system/observability-and-operability.md#health).

### Purpose

Optional, disposable read acceleration for deployable applications: validated configuration, one safely configured client per consuming process and a caller deadline per command. The consuming capability writes its own cache-aside. No capability caches through it yet; today the API and Worker use its client for the publish-and-subscribe channel that carries progress hints and development previews ([0009](../../../work/open/architecture-decisions/drafts/0009-redis-progress-hints.md)).

### Required behavior

- Absent configuration disables the cache. Present but invalid configuration is refused without echoing its value.
- One client serves one consuming process. The host connects once, checks readiness dynamically, stops admission and drains before destroying the client.
- Every optional command has a caller deadline. There is no offline queue, the command queue is bounded, reconnection is capped and jittered, and there is no blind replay or retry.
- A caller timeout does not prove the command did not run: a sent write may still execute.

### Invariants

These bind every consumer's cache-aside:

- A miss, a bypass, an unavailable cache or an invalid value is not proof of absence at the origin; the read falls through to the origin. An origin failure stays an error, and a cache failure never discards a valid authoritative result.
- Every returned value is validated at the consuming boundary, and keys and values are size-checked before parsing or writing.
- A cached value is never used for post-write verification or a conditional-write decision.
- Keys carry the environment, namespace, schema version and the exact identity tuple, including the owning tenant and the resource. An incompatible schema gets a new version instead of a global flush.
- Freshness follows one strategy per use: **immutable** (an authorized exact identity always maps to the same verified bytes), **versioned** (resolve the authoritative revision first and populate under the identity actually observed) or **expiring** (freshness bounded from the source observation, with an absolute expiry and downward-only jitter). An exact read resolves the authoritative revision or bypasses the cache.
- Every write expires. There is no expiry renewal or upward jitter, no stale-on-error and no negative caching of transient, forbidden or corrupt results. Deleting a key reclaims space; it is not a consistency fence.
- Protecting the origin under sustained cache saturation is the consumer's responsibility.

### Bounds

- **Limit:** keys at most 256 bytes and values at most 64 KiB (**policy**), checked before parsing or writing.
- **Limit:** the per-command caller deadline and the command queue length. **Policy:** values in [`src/client.ts`](src/client.ts) and [`src/deadline.ts`](src/deadline.ts); the queue counts commands, not bytes.

### Not required

- Cache policy, eligibility, authorization, key identity, expiry choice and fallback: the consuming capability.
- A generic store, strategy layer, memory tier, bulkhead or circuit breaker; cache authority, write-behind or use as a wallet, business lock or authoritative absence.
- Shared or mutable cache policy without a concrete consumer's explicit design.
- Installing and operating Redis.

## Public surface

One root export, `@offscreen/cache`; there are no subpaths.

| Export | Role |
| --- | --- |
| `readRedisConfig(env)` | Parse `REDIS_URL` once in the host. `undefined` input disables the cache; any other value must be a valid `redis:` or `rediss:` URL with a named non-`default` user, a password, an explicit port and database 0 (no query or fragment). Invalid input throws `Invalid REDIS_URL configuration` with no cause and no value. |
| `createRedisClient(url, report)` | Disconnected SDK client with fixed settings: no offline queue, 256-command queue, RESP2, 100 ms command timeout, 10 s heartbeat, 500 ms connect timeout, 30 s socket timeout and capped, jittered reconnect backoff. `report` is a synchronous, argument-less callback run on SDK error events; it cannot receive a raw message, and anything it throws is swallowed. |
| `withRedisDeadline(client, command)` | Give one optional, nonblocking command a 100 ms caller deadline using an `AbortSignal`. Rejects with `RedisDeadlineError`; native errors and dispatch throws propagate. No retry. |
| `RedisDeadlineError`, `RedisClient` | Error class and the SDK client type. |

The host calls `connect()` once with a rejection handler, checks `isReady` dynamically, and calls `destroy()` after draining. There is no connection manager.

## Source layout

```
src/
  config.ts    readRedisConfig
  client.ts    createRedisClient, RedisClient
  deadline.ts  withRedisDeadline, RedisDeadlineError
  index.ts     root re-exports
test/
  unit/         config, client, deadline (source-relative imports)
  integration/  redis.test.ts against an owner-provided disposable loopback Redis
  public/       post-build export-map and declaration checks
```

## Using it: inline cache-aside

```ts
const key = `library:document:v1:${tenantId}:${documentId}:${revisionId}:${variant}`; // <= 256 bytes
await authorize(actor, documentId); // before any lookup
const hit = await withRedisDeadline(client, (r) => r.get(key)).catch(() => null);
const cached = hit === null ? undefined : schema.safeParse(JSON.parse(hit)); // 64 KiB bound before parse
if (cached?.success) return cached.data;
const fresh = await loadFromPostgres(documentId, revisionId); // origin failure propagates
await withRedisDeadline(client, (r) =>
  r.set(key, JSON.stringify(fresh), { expiration: { type: 'EX', value: 300 } }),
).catch(() => undefined); // a failed SET never masks a valid origin result
return fresh;
```

- Keys carry the complete tenant, document, revision and variant identity; values are bounded (256-byte keys, 64 KiB values) before they are parsed or written. Every `SET` expires. No negative caching and no stale-on-error. A miss, an unavailable Redis or an invalid value falls through to the origin.
- Mutable data commits to SQL first and then issues an advisory `DEL`. That does not fence a delayed old reader, so freshness comes from an observation-anchored absolute TTL with downward-only jitter. Exact reads resolve the authoritative revision or bypass the cache.
- Timeouts are per command: a miss followed by a `SET` can add about 200 ms, plus origin and serialization time. A command already sent may still run after its caller timed out, and the queue limit counts commands, not bytes. Prolonged saturation bypasses the cache. Diagnostics use static outcome names, never keys or values.

## Tests

```bash
pnpm --filter @offscreen/cache typecheck   # cold source typecheck; leaves no dist
pnpm exec turbo run test --filter=@offscreen/cache   # build, unit tests, real root export map, public declaration check
pnpm --filter @offscreen/cache test:integration   # explicit, owner-authorized disposable loopback Redis only
```

`test` runs no Redis server. `test:integration` needs `CACHE_TEST_REDIS_URL`, supplied privately for a freshly created loopback instance with generated ACL credentials; it refuses to run otherwise and never reads `REDIS_URL`. Real Redis, ACL/TLS, outage and drain behavior, infrastructure and consumer proof are **NOT RUN**. A future host owns admission control, connection startup and drain.

`createSubscriber` duplicates a client into one long-lived Pub/Sub connection without the command and socket timeouts. Build the base client from the subscriber ACL user URL. A listener receives `null` after a reconnect and re-reads its truth.
