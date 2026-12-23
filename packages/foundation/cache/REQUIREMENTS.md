# Cache package requirements

Component requirements of `@offscreen/cache`, ID prefix `CA`. **Owns:** the Redis connection setting, a fail-fast command client and a dedicated publish-and-subscribe connection for each process that uses Redis. **Does not own:** what is cached, under which key, for how long, or how a miss falls back to the origin (the consuming capability, under the [Redis and caching conventions](../../../.agents/rules/stack-data.md#redis-and-caching)); the channels and messages carried over Redis ([Story Play progress hints](../../domain/story-play/REQUIREMENTS.md#best-effort)); the Redis server and its users ([development Redis](../../../infra/development/README.md#optional-redis-service), [Redis platform](../../../infra/kubernetes/platform/redis/REQUIREMENTS.md)). The source map, development notes and known gaps are in the [README](README.md).

## Purpose

Give each process that uses Redis, for optional cache-aside reads, shared counters such as the API's rate limits and publish and subscribe, a validated connection setting, a command client that fails fast instead of waiting on Redis, and one long-lived subscriber connection. Redis is never authority: losing it loses no truth ([data integrity](../../../docs/system/data-integrity.md#invariants)). Consumers: the API and Worker composition roots (setting, client and subscriber), Story Play's progress hints (it publishes on the client and subscribes through the subscriber, [0009](../../../docs/decisions/0009-redis-progress-hints.md)) and the API's story integration fixture.

## Required behavior

**Connection setting.** Constrained by the separate Redis users of [0009](../../../docs/decisions/0009-redis-progress-hints.md#decision) and by [no credentials in telemetry or errors](../../../docs/system/privacy-and-data-lifecycle.md#invariants).

- **CA-1** `readRedisConfig(env)` returns `undefined` when `REDIS_URL` is unset; the host then runs without Redis.
- **CA-2** When `REDIS_URL` is a `redis:` or `rediss:` URL that names a host, a user other than `default` with a password, and no database or database 0, the call returns it unchanged as `url`.
- **CA-3** A URL that names no port is accepted; the client then connects to port 6379, the Redis default. (not built)
- **CA-4** If `REDIS_URL` is set to anything else, including a URL with a query, a fragment, whitespace or a control character, the call throws an error with a fixed message that carries neither the value nor a cause.

**Command client.** Constrained by the [client conventions](../../../.agents/rules/stack-data.md#redis-and-caching), [bounded work](../../../docs/system/performance-and-capacity.md#required-behavior) and [optional dependencies never fail readiness](../../../docs/system/observability-and-operability.md#health). The interface specification is the SDK's client type, exported as `RedisClient` from [`src/command.client.ts`](src/command.client.ts).

- **CA-5** `createRedisClient(url, report)` returns a client of the official `redis` SDK that is not connected; creating it opens no connection. The host calls `connect()` and `destroy()`.
- **CA-6** While the client is not connected (before `connect()`, while reconnecting and after `destroy()`), a command is rejected at once and is never sent later.
- **CA-7** A command without a reply within the command deadline rejects, whether or not it was already sent; a sent command may still have run on the server. A reply that arrives later is discarded, and later commands receive their own replies. (not built)
- **CA-8** When the connection drops, the commands waiting on it reject, none is sent again, and the client reconnects by itself until it is destroyed.
- **CA-9** Every error event of a client or subscriber connection calls `report`, a synchronous function, with no arguments, so no message, URL or credential reaches it. An exception thrown by `report` is discarded, and the connection keeps running.

**Subscriber.** Constrained by [0009](../../../docs/decisions/0009-redis-progress-hints.md#consequences) and [progress hints are advisory](../../../docs/system/data-integrity.md#required-behavior). The interface specification is `RedisSubscriber` in [`src/subscriber.types.ts`](src/subscriber.types.ts).

- **CA-10** `createSubscriber(client, report)` returns a subscriber with its own connection to the client's server, under the client's user. Creating it opens no connection, `connect()` opens it, and neither uses a connection of `client`.
- **CA-11** `subscribe(channel, listener)` resolves once the server has confirmed the subscription. From then on, the listener receives each message published on the channel, as published.
- **CA-12** If the subscriber is not connected, `subscribe` rejects at once; if the server refuses the subscription, it rejects with the server's error. Either way the listener is not registered. (not built)
- **CA-13** When a lost subscriber connection is restored, its subscriptions are restored first, and then every listener is called once with `null`: messages may have been missed, so the listener re-reads its truth. The first connection calls no listener.
- **CA-14** After the release that `subscribe` returned resolves, that listener receives no further message or `null`; every other listener, including those on the same channel, keeps receiving.
- **CA-15** If a listener throws, the exception is discarded; the other listeners still receive the same message or `null`, and the connection keeps running. (not built)
- **CA-16** The command deadline does not apply to the subscriber connection.
- **CA-17** The subscriber connection is not closed for being idle: a quiet channel is healthy. (inspection)
- **CA-18** After `close()`, no listener is called and the connection is closed.

**Public surface.** The package's one entry is the contract consumers import.

- **CA-24** `subscribePattern(pattern, listener)` behaves as `subscribe` for every channel matching the glob `pattern`: it resolves once the server has confirmed, the listener receives each message with the channel it was published on, it follows CA-12 to CA-15 and CA-18 (restoring calls the listener once with `null` and `null`), and its release removes only that listener. For SP-180: one pattern subscription covers every story's notices. (for SP-180)
- **CA-23** `@offscreen/cache` exports at runtime exactly `createRedisClient`, `createSubscriber` and `readRedisConfig`, and the types `RedisClient`, `RedisSubscriber` and `PatternListener`; nothing else is exported.

## Services

This package has no service, because it only connects a process to Redis: two clients and the rules of the connection setting, with no operation of its own to orchestrate.

## Files

Paths are relative to `src/`.

| Folder | Holds                               | May import from |
| ------ | ----------------------------------- | --------------- |
| `./`   | The Redis connection of one process | none            |

| File                    | Its job                                                                                                                                      | Must not hold                                                 |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `index.ts`              | The package's public names (CA-23)                                                                                                           | Behavior: the files beside it                                 |
| `redis-config.rules.ts` | `readRedisConfig`: whether the setting names an acceptable Redis (CA-1 to CA-4)                                                              | Connecting: `command.client.ts`                               |
| `command.client.ts`     | `CommandClient`: the SDK client with the fail-fast policy values, its error report and the `RedisClient` type (CA-5 to CA-9, CA-20 to CA-22) | Anything of the subscriber connection: `subscriber.client.ts` |
| `command.module.ts`     | `createRedisClient` (CA-5)                                                                                                                   | Client behavior: `command.client.ts`                          |
| `subscriber.client.ts`  | `SubscriberClient`: the one Pub/Sub connection, its listeners, restoring and release (CA-10 to CA-18, CA-24)                                 | The command policy: `command.client.ts`                       |
| `subscriber.module.ts`  | `createSubscriber`                                                                                                                           | Listener behavior: `subscriber.client.ts`                     |
| `subscriber.types.ts`   | `RedisSubscriber`, `SubscriberListener`, `PatternListener`                                                                                   | Behavior: `subscriber.client.ts`                              |

## Invariants

- **CA-19** The package holds no module-level client or connection: each belongs to the call that created it, and its caller owns its lifetime. (inspection)

## Bounds

- **CA-20** **Limit:** the client holds at most the queue limit of commands waiting to be sent or answered; a further command is rejected at once.
- **CA-21** **Limit:** a connection attempt that is not established within the connect timeout fails, and the next attempt waits for the reconnect delay. (inspection)
- **CA-22** **Limit:** the delay before a reconnection attempt grows with each consecutive failure, carries random jitter and never exceeds its cap plus the jitter. (inspection)
- **Policy:** the command deadline, queue limit, connect timeout, reconnect delay and its cap and jitter, heartbeat interval and idle socket timeout: the constants in [`src/command.client.ts`](src/command.client.ts).

> **Needs clarification:** the command deadline and queue limit are initial values, not measured capacity. The owner sets them when the first cache-aside consumer measures its workload under [capacity admission](../../../docs/system/performance-and-capacity.md#required-behavior).

## Not required

- What to cache, key identity, expiry, value validation and size, and falling back to the origin on a miss or failure: the consuming capability, under the [Redis and caching conventions](../../../.agents/rules/stack-data.md#redis-and-caching), which also rule out a generic cache-aside helper or strategy layer.
- In-process caches: a bounded `lru-cache` or `Map` in the consuming package, with no Redis ([Redis and caching conventions](../../../.agents/rules/stack-data.md#redis-and-caching)).
- Channel names, message content and when to publish: [Story Play](../../domain/story-play/REQUIREMENTS.md#best-effort).
- Connecting at startup, readiness, admission control and draining before `destroy()`: the host composition roots ([API process lifecycle](../../../apps/api/REQUIREMENTS.md#required-behavior)).
- Retrying a failed command: the caller, which knows whether the command is idempotent ([retries](../../../docs/system/durability-and-recovery.md#required-behavior)).
- Connection pools for blocking commands or `WATCH` transactions: the SDK's `createClientPool`, created by the consumer that needs one ([client conventions](../../../.agents/rules/stack-data.md#redis-and-caching)).
- Installing and operating Redis, its users and their permissions: [development Redis](../../../infra/development/README.md#optional-redis-service) and the [Redis platform](../../../infra/kubernetes/platform/redis/REQUIREMENTS.md).
