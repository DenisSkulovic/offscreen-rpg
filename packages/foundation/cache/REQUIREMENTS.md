# packages/foundation/cache requirements

- **ID prefix:** `CA`
- **Kind:** server package
- **Owns:** the Redis connection setting, a command client that fails fast, and a publish-and-subscribe connection of its own, for each process that uses Redis; and the two caches of a server, one in process memory and one in Redis (the one in Redis is not built).
- **Does not own:** what is cached, under which key and for how long ([caching rule](../../../.agents/rules/caching.md)), the channels and messages ([Story Play](../../domain/story-play/REQUIREMENTS.md#best-effort)), the Redis server and its users ([development Redis](../../../infra/development/README.md#optional-redis-service), [Redis platform](../../../infra/kubernetes/platform/redis/REQUIREMENTS.md)).

## Purpose

Cache connects a process to Redis for optional cache reads, shared counters and publish and subscribe, so that a slow or lost Redis costs a caller at most one short, bounded wait.
It also keeps values that never change in the memory of a process, so that a value many callers share is not read from its source each time.
Redis is never authority: losing it loses no truth ([data integrity](../../../docs/system/data-integrity.md#invariants)).
Consumers: the API, the Worker, and Story Play, which receives both connections ([0009](../../../docs/decisions/0009-redis-progress-hints.md)); and Storyteller, which keeps the built-in storytellers in memory ([STL-48](../../domain/storyteller/REQUIREMENTS.md#required-behavior)).

## Interface

### Offers

| Name                 | Kind     | Statements                 |
| -------------------- | -------- | -------------------------- |
| `findRedisConfig`    | function | CA-1 to CA-4, CA-25        |
| `createRedisClient`  | function | CA-5 to CA-9, CA-26, CA-27 |
| `createSubscriber`   | function | CA-10, CA-29               |
| `createMemoryCache`  | function | CA-36 to CA-46             |
| `MemoryCache`        | type     | CA-36 to CA-46             |
| `RedisClient`        | type     | CA-5 to CA-8               |
| `RedisSubscriber`    | type     | CA-10 to CA-18, CA-24      |
| `SubscriberListener` | type     | CA-13, CA-30               |
| `PatternListener`    | type     | CA-24, CA-33, CA-34        |

### Errors

| Error                                       | Means                                                                       | What changed                              | Statements          |
| ------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------- | ------------------- |
| `Error` "Invalid REDIS_URL configuration"   | The setting is not an acceptable Redis URL                                  | Nothing                                   | CA-4                |
| `Error` "Redis subscriber is not connected" | The subscriber has no connection now                                        | Nothing                                   | CA-12               |
| An error of the `redis` SDK, from a command | Not connected, queue full, connection lost, or no reply within the deadline | Unknown when the command was already sent | CA-6 to CA-8, CA-20 |
| An error of the server, from a subscription | The server refused the subscription                                         | Nothing                                   | CA-31               |

### Configuration

| Setting     | Required | Checked by        | Statements          |
| ----------- | -------- | ----------------- | ------------------- |
| `REDIS_URL` | No       | `findRedisConfig` | CA-1 to CA-4, CA-25 |

## Required behavior

### Connection setting

Constrained by the separate Redis users of [0009](../../../docs/decisions/0009-redis-progress-hints.md#decision) and by [no credentials in telemetry or errors](../../../docs/system/privacy-and-data-lifecycle.md#invariants).

- **CA-1** When `REDIS_URL` is unset, `findRedisConfig(env)` returns `undefined`.
- **CA-2** When `REDIS_URL` is a `redis:` or `rediss:` URL with a host, a user other than `default`, a password and no database other than 0, the call returns it unchanged as `url`.
- **CA-3** A URL that names no port is accepted.
- **CA-25** Where the URL names no port, the client connects to port 6379. (analysis)
- **CA-4** If `REDIS_URL` is set to anything else, including a URL with a query, a fragment, whitespace or a control character, the call throws an error with a fixed message that carries neither the value nor a cause.

### Command client

Constrained by [bounded work](../../../docs/system/performance-and-capacity.md#required-behavior) and [optional dependencies never fail readiness](../../../docs/system/observability-and-operability.md#health).
The client's type is the official SDK's own, exported from [`src/command.client.ts`](src/command.client.ts).

- **CA-5** `createRedisClient(url, report)` returns a client of the official `redis` SDK and opens no connection: its caller calls `connect()` and `destroy()`.
- **CA-6** While the client is not connected (before `connect()`, while it reconnects and after `destroy()`), a command rejects at once and is never sent later.
- **CA-7** If a command has no reply within the command deadline, it rejects, whether or not it was already sent.
  A sent command may still have run on the server.
- **CA-26** When a reply arrives after its command's deadline, it is discarded, and later commands receive their own replies.
- **CA-8** If the connection drops, the commands waiting on it reject and none of them is sent again.
- **CA-27** When the connection drops, the client reconnects by itself until it is destroyed.

### Error report

- **CA-9** When a connection of a client or a subscriber raises an error event, `report` is called with no arguments, so no message, URL or credential reaches it.
- **CA-28** If `report` throws, the exception is discarded and the connection keeps running.

### Subscriber

Constrained by [0009](../../../docs/decisions/0009-redis-progress-hints.md#consequences) and [progress hints are advisory](../../../docs/system/data-integrity.md#required-behavior).
The interface is `RedisSubscriber` in [`src/subscriber.types.ts`](src/subscriber.types.ts).

- **CA-10** `createSubscriber(client, report)` returns a subscriber with a connection of its own to the client's server, under the client's user; it never uses a connection of `client`.
- **CA-29** Creating a subscriber opens no connection; `connect()` opens it.
- **CA-11** `subscribe(channel, listener)` resolves once the server has confirmed the subscription.
- **CA-30** While subscribed, a listener receives each message published on its channel, as published.
- **CA-12** If the subscriber is not connected, a subscription rejects at once and its listener is not registered.
- **CA-31** If the server refuses a subscription, it rejects with the server's error and its listener is not registered.
- **CA-13** When a lost subscriber connection is restored, its subscriptions are restored first, and then every listener is called once with `undefined`: messages may have been missed, so the listener reads its truth again.
- **CA-32** The first connection calls no listener.
- **CA-14** Once the release that a subscription returned has resolved, its listener is not called again, and every other listener keeps receiving, including those on the same channel.
- **CA-15** If a listener throws, the exception is discarded, every other listener still receives the same message or the same notice of a gap (CA-13), and the connection keeps running.
- **CA-16** The command deadline does not apply to the subscriber connection.
- **CA-17** The subscriber connection is not closed for being idle: a quiet channel is healthy. (inspection)
- **CA-18** After `close()`, no listener is called and the connection is closed.
- **CA-24** `subscribePattern(pattern, listener)` behaves as `subscribe` does (CA-11 to CA-15, CA-18, CA-31), for every channel that matches the glob `pattern`.
- **CA-33** A pattern listener receives the channel of each message beside it.
- **CA-34** When a lost connection is restored, a pattern listener is called with neither message nor channel.

### Memory cache

Constrained by the [caching rule](../../../.agents/rules/caching.md#how-it-is-built) and [bounded work](../../../docs/system/performance-and-capacity.md#required-behavior).
It is for values that never change, so it has no removal: a changed value has another key.
It never reads a source: its consumer reads, also inside a transaction, and never waits for another caller's read.

- **CA-36** `createMemoryCache({ name, maxBytes, lifetimeMs })` returns an empty cache that shares nothing with any other.
- **CA-37** `find(key)` returns the very value kept under exactly that key, or `undefined`.
- **CA-38** `keep(key, value, readStartedAt)` keeps a value whose read from its source began at `readStartedAt`, a time of `performance.now()`.
- **CA-39** A value is not found once its lifetime has passed, counted from `readStartedAt`.
- **CA-40** Each value's lifetime is `lifetimeMs` shortened at random by up to 10%, so values kept together do not all end together.
- **CA-41** **Limit:** the kept values together never exceed `maxBytes`; the least recently used go first.
- **CA-42** A value's size is two bytes for each character of its key and of its JSON text.
- **CA-43** A value larger than `maxBytes` is not kept, and every other value stays.

Its metrics carry the cache's name as `offscreen.cache.name`, and never a key or a value.

- **CA-44** A value found counts in `offscreen.cache.requests` with `offscreen.cache.outcome` `hit`, and each call of `keep` counts there as `miss`.
  A key that is not found counts nothing by itself, because only its consumer learns from the source whether the value may be kept.
- **CA-45** Each call of `keep` records the seconds since `readStartedAt` in `offscreen.cache.load.duration`, in buckets from 1 ms to 10 s.
- **CA-46** Each value removed to make room counts in `offscreen.cache.evictions`; one whose lifetime has passed does not, even when it is what makes the room.

### Public surface

- **CA-23** `@offscreen/cache` exports at runtime exactly `createMemoryCache`, `createRedisClient`, `createSubscriber` and `findRedisConfig`.

## Services

The connection to Redis needs none: it is two clients and the rules of one setting.

| Service              | Responsible for                                           | Statements     | May call | Not its job                                         |
| -------------------- | --------------------------------------------------------- | -------------- | -------- | --------------------------------------------------- |
| `MemoryCacheService` | Keeping values in process memory within size and lifetime | CA-37 to CA-46 | none     | Reading a source, or deciding which values are kept |

Whole package: CA-1 to CA-36.

## Files

| Folder | Holds                                                    | May import from |
| ------ | -------------------------------------------------------- | --------------- |
| `./`   | The Redis connection and the memory cache of one process | none            |

| File                      | Its job                                                                                               | Must not hold                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `index.ts`                | The `.` entry: the names of CA-23 and their types                                                     | Behavior (the files beside it)                                  |
| `redis-config.rules.ts`   | `findRedisConfig`: whether the setting names an acceptable Redis (CA-1 to CA-4)                       | Connecting (`command.client.ts`)                                |
| `command.client.ts`       | `CommandClient`: the SDK client with the fail-fast policy values, its error report and `RedisClient`  | Anything of the subscriber connection (`subscriber.client.ts`)  |
| `command.module.ts`       | `createRedisClient` (CA-5)                                                                            | Client behavior (`command.client.ts`)                           |
| `subscriber.client.ts`    | `SubscriberClient`: the one publish-and-subscribe connection, its listeners, their return and release | The command policy (`command.client.ts`)                        |
| `subscriber.module.ts`    | `createSubscriber` (CA-10)                                                                            | Listener behavior (`subscriber.client.ts`)                      |
| `memory-cache.service.ts` | `MemoryCacheService`: find, keep, the size of a value, its lifetime and the counts                    | Creating its instruments' provider (`@offscreen/observability`) |
| `memory-cache.module.ts`  | `createMemoryCache` (CA-36)                                                                           | Behavior (`memory-cache.service.ts`)                            |
| `subscriber.types.ts`     | `RedisSubscriber`, `SubscriberListener`, `PatternListener`                                            | Behavior (`subscriber.client.ts`)                               |

## Owned data

None: the package writes no key in Redis, and what a memory cache holds is gone with its process; each consumer owns the keys and channels it uses.

## Invariants

- **CA-19** The package holds no module-level client, connection or cache: each belongs to the call that created it, and its caller owns its lifetime. (inspection)

## Bounds

- **CA-20** **Limit:** the client holds at most the queue limit of commands waiting to be sent or answered; a further command rejects at once.
- **CA-21** **Limit:** a connection attempt that is not established within the connect timeout fails, and the next attempt waits for the reconnect delay. (inspection)
- **CA-22** **Limit:** the delay before a reconnection grows with each failure in a row, carries random jitter and never exceeds its cap plus the jitter.
- **Policy:** the command deadline, queue limit, connect timeout, reconnect delay with its cap and jitter, heartbeat interval and idle socket timeout are the constants in [`src/command.client.ts`](src/command.client.ts).

## Best effort

- **CA-35** A message published while the subscriber is not connected is lost; the listener learns of the gap by CA-13. (analysis)

## Concerns

| Concern                   | Answer                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Authorization             | None: a caller has the rights of the Redis user in its own URL (CA-2); the server enforces them.                               |
| Untrusted input           | CA-4; a value read from Redis is checked by the consumer that knows its shape.                                                 |
| Secrets and personal data | CA-4, CA-9                                                                                                                     |
| Concurrent calls          | CA-20, CA-26                                                                                                                   |
| Repetition and retry      | CA-6, CA-8                                                                                                                     |
| A dependency fails        | CA-6 to CA-8, CA-12, CA-13, CA-27, CA-31                                                                                       |
| Atomicity                 | None: each command is one call of the SDK, and the package combines none.                                                      |
| Retention and erasure     | CA-39; content that can be erased is never kept in memory ([caching rule](../../../.agents/rules/caching.md#how-it-is-built)). |
| Telemetry                 | CA-9, where the caller writes the log record; CA-44 to CA-46. A lookup in memory cannot fail, so there is no count of errors.  |
| Paid or external calls    | None: Redis is part of the deployment and no call is paid.                                                                     |

## Not required

- A cache for browsers or web packages ([caching rule](../../../.agents/rules/caching.md#where-it-lives)).
- Channel names, message content and when to publish: [Story Play](../../domain/story-play/REQUIREMENTS.md#best-effort).
- Connecting at startup, readiness and draining before `destroy()`: the hosts ([API](../../../apps/api/REQUIREMENTS.md#required-behavior)).
- Retrying a failed command: the caller, which knows whether it may run twice ([retries](../../../docs/system/durability-and-recovery.md#required-behavior)).
- Connection pools for blocking commands or `WATCH` transactions: the consumer that needs one uses the SDK's own.

## Open questions

- What is the interface of the cache in Redis? What they must guarantee is in the [caching rule](../../../.agents/rules/caching.md#how-it-is-built). Decides: the tech lead, together with the first cache that passes the rule. Waits: every read cached in Redis; no package writes its own cache meanwhile.
- Which command deadline and queue limit does a real cache need? Today's values are estimates. Decides: the owner, when the first consumer that caches has measured its load ([capacity](../../../docs/system/performance-and-capacity.md#required-behavior)). Waits: nothing until then.
