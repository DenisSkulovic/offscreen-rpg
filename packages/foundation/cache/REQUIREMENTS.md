# packages/foundation/cache requirements

- **ID prefix:** `CA`
- **Kind:** server package
- **Owns:** the Redis connection setting, a command client that fails fast, and a publish-and-subscribe connection of its own, for each process that uses Redis; and the two caches of a server, one in process memory and one in Redis (the one in Redis is not built); and the open listeners of a process: what waits for each, its asking of the consumer's permission, their count and their end.
- **Does not own:** who may listen, to what and how many at once (the consumer), what is cached, under which key and for how long ([caching rule](../../../.agents/rules/caching.md)), the channels and messages ([Story Play](../../domain/story-play/REQUIREMENTS.md#best-effort)), the Redis server and its users ([development Redis](../../../infra/development/README.md#optional-redis-service), [Redis platform](../../../infra/kubernetes/platform/redis/REQUIREMENTS.md)).

## Purpose

Cache connects a process to Redis for optional cache reads, shared counters and publish and subscribe, so that a slow or lost Redis costs each call at most one short, bounded wait.
It also keeps values that never change in the memory of a process, so that a value many callers share is not read from its source each time.
And it tells the open listeners of a process that a topic changed, each only while its consumer still permits it.
Redis is never authority: losing it loses no truth ([data integrity](../../../docs/system/data-integrity.md#invariants)).
Consumers: the API, the Worker, and Story Play, which receives both connections ([0009](../../../docs/decisions/0009-redis-progress-hints.md)) and keeps its open subscriptions and streams as listeners; and Storyteller, which keeps the built-in storytellers in memory ([STL-48](../../domain/storyteller/REQUIREMENTS.md#required-behavior)).

## Promises

- **CA-P1** **Without Redis the work goes on.** A program starts, runs and stops while Redis is missing, full, gone or silent. The connection comes back by itself when Redis does, and many programs do not all return at the same moment.
  For: [optional dependencies never fail readiness](../../../docs/system/observability-and-operability.md#health), [losing a derived copy loses no truth](../../../docs/system/data-integrity.md#invariants), [the API](../../../apps/api/REQUIREMENTS.md) (API-29), [the Worker](../../../apps/worker/REQUIREMENTS.md) (WRK-31).
- **CA-P2** **A slow Redis never holds up its caller.** Each command gets an answer or an error within a short fixed time, and an error at once when there is no connection. A connection on which Redis has fallen silent is given up. The error does not say that nothing happened. But nothing is sent again by itself, and nobody receives the answer to another's command.
  For: [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [every action is acknowledged at once](../../../docs/product/policies/responsiveness.md#required-behavior), [the API](../../../apps/api/REQUIREMENTS.md) (API-29).
- **CA-P3** **A listener knows when it may have missed something.** Whoever listens for messages receives each one that arrives and learns where it came from, whatever other listeners do. A message sent during a break is lost, and after the break every listener is told so, and reads the truth again. A connection that stays open but has fallen silent counts as a break.
  For: [progress hints](../../../docs/system/data-integrity.md#required-behavior), [0009](../../../docs/decisions/0009-redis-progress-hints.md#consequences), [Story Play](../../domain/story-play/REQUIREMENTS.md#best-effort) (SP-180).
- **CA-P4** **Memory spares the database and stays small.** A value that many share is found in the memory of the program exactly as it was kept, instead of being read each time. It is forgotten after a set time, and values kept together are not all forgotten together. All of them never take more than the space they were given.
  For: [design load](../../../docs/system/performance-and-capacity.md#design-load), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [Storyteller](../../domain/storyteller/REQUIREMENTS.md#required-behavior) (STL-48).
- **CA-P5** **Passwords and private words stay out of the records.** Redis is entered only under a user's name and password, never as the default user. The refusal of a wrong address, the reports of trouble and the measurements never hold the address, the password, a key or a value. The error of a single call can name them.
  For: [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials), [separate Redis users](../../../docs/decisions/0009-redis-progress-hints.md#decision).
- **CA-P6** **An operator sees what a cache is worth.** For each cache in memory, the measurements show how often it helped, how long a read without it takes and whether it is too small. An outage of a connection to Redis is reported once when it begins, with its cause, and once when it is over.
  For: [useful diagnostic coverage](../../../docs/system/observability-and-operability.md#telemetry), [what is recorded of a cache](../../../.agents/rules/caching.md#what-is-recorded-and-proved), [development Grafana group](../../../infra/platform/observability/dev/REQUIREMENTS.md) (OBG-37).
- **CA-P7** **One small way to Redis and to a cache.** Every server-side package and program gets its connection or its cache from the same few functions. A wrong address is refused at the start, and what one caller got is never shared with another behind its back.
  For: [how a cache is built](../../../.agents/rules/caching.md#how-it-is-built), [the API](../../../apps/api/REQUIREMENTS.md), [the Worker](../../../apps/worker/REQUIREMENTS.md), [Storyteller](../../domain/storyteller/REQUIREMENTS.md).
- **CA-P8** **An open listener is told only while it may be, and holds little.** Whoever follows a topic waits for the next notice without asking again and again. It is told only after its consumer's permission function has agreed, it ends when that refuses or the caller leaves, and what waits for a slow reader stays bounded.
  For: [story membership](../../../docs/system/identity-and-access.md#story-membership), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-101, SP-148, SP-180, SP-198).

## Interface

### Offers

| Name                 | Kind     | Statements                                        |
| -------------------- | -------- | ------------------------------------------------- |
| `findRedisConfig`    | function | CA-1, CA-2, CA-4, CA-25                           |
| `createRedisClient`  | function | CA-5 to CA-9, CA-26, CA-27, CA-47, CA-58 to CA-60 |
| `createSubscriber`   | function | CA-10                                             |
| `createMemoryCache`  | function | CA-36                                             |
| `LiveListeners`      | class    | CA-50 to CA-57                                    |
| `MemoryCache`        | type     | CA-37, CA-39 to CA-41, CA-43                      |
| `RedisClient`        | type     | CA-5 to CA-8, CA-48                               |
| `RedisSubscriber`    | type     | CA-10 to CA-18, CA-24, CA-48                      |
| `SubscriberListener` | type     | CA-13, CA-30                                      |
| `PatternListener`    | type     | CA-24, CA-33                                      |
| `RedisReport`        | type     | CA-9, CA-59, CA-60                                |

### Errors

| Error                                       | Means                                                                                              | What changed                              | Statements          |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------- |
| `Error` "Invalid REDIS_URL configuration"   | The setting is not an acceptable Redis URL                                                         | Nothing                                   | CA-4                |
| `Error` "Redis subscriber is not connected" | The subscriber has no connection now                                                               | Nothing                                   | CA-12               |
| An error of the `redis` SDK, from a command | Not connected, queue full, connection lost, no reply within the deadline, or refused by the server | Unknown when the command was already sent | CA-6 to CA-8, CA-20 |
| An error of the server, from a subscription | The server refused the subscription                                                                | Nothing                                   | CA-31               |
| An error of the `redis` SDK, from a release | The connection is down or was given up                                                             | The listener is not called again          | CA-14               |

### Configuration

| Setting     | Required | Checked by        | Statements              |
| ----------- | -------- | ----------------- | ----------------------- |
| `REDIS_URL` | No       | `findRedisConfig` | CA-1, CA-2, CA-4, CA-25 |

## Required behavior

### Connection setting

Constrained by the separate Redis users of [0009](../../../docs/decisions/0009-redis-progress-hints.md#decision) and by [no credentials in telemetry or errors](../../../docs/system/privacy-and-data-lifecycle.md#invariants).

- **CA-1** When `REDIS_URL` is unset, `findRedisConfig(env)` returns `undefined`.
  Without it, a program could not start without Redis. (for CA-P1)
- **CA-2** When `REDIS_URL` is a `redis:` or `rediss:` URL with a host, a user other than `default`, a password and no database other than 0, the call returns it unchanged as `url`.
  It may leave out the port.
  Redis delivers messages across its databases, so another number would promise a separation that is not there. (for CA-P7)
- **CA-25** Where the URL names no port, the client connects to port 6379. (analysis)
  Another port would leave the program without Redis, although its address is right. (for CA-P7)
- **CA-4** If `REDIS_URL` is set to anything else, including a URL with a query, a fragment, whitespace or a control character, the call throws an error with a fixed message that carries neither the value nor a cause. (for CA-P5, CA-P7)

### Command client

Constrained by [bounded work](../../../docs/system/performance-and-capacity.md#required-behavior) and [optional dependencies never fail readiness](../../../docs/system/observability-and-operability.md#health).
The client's type is the official SDK's own, exported from [`src/command.client.ts`](src/command.client.ts).

- **CA-5** `createRedisClient(url, report)` returns a client of the official `redis` SDK and opens no connection: its caller calls `connect()` and `destroy()`.
  Without it, whoever makes a client would have to wait for Redis. (for CA-P1, CA-P7)
- **CA-48** `connect()` of a client or a subscriber resolves once Redis accepts the connection.
  Until then it tries again by itself, and rejects only when its caller ends the client or the subscriber.
  Without it, a program that started before Redis would never reach it. (for CA-P1)
- **CA-6** While the client is not connected (before `connect()`, while it reconnects and after `destroy()`), a command rejects at once and is never sent later. (for CA-P2)
- **CA-7** If a command has no reply within the command deadline ([policy](#bounds)), it rejects, whether or not it was already sent.
  A sent command may still have run on the server. (for CA-P2)
- **CA-26** When a reply arrives after its command's deadline, it is discarded, and later commands receive their own replies. (for CA-P2)
- **CA-8** If the connection drops, the commands waiting on it reject and none of them is sent again.
  Without it, one request of a person could count twice against their limit. (for CA-P2)
- **CA-27** When the connection drops, the client reconnects by itself until it is destroyed. (for CA-P1)
- **CA-47** If Redis answers nothing on a connection for the idle limit, not even a regular ping, the connection counts as dropped (CA-8, CA-13, CA-27), whatever is sent on it meanwhile. (not built)
  Without it, every command waits for its deadline and listeners hear nothing, for as long as the silence lasts. (for CA-P1, CA-P3)

### Outage report

- **CA-9** When a connection stops being ready, or cannot first be made, and its caller has not ended it, `report` is called once, with the one cause of CA-59 that the outage began with.
  A different failure before the connection is back reports nothing, so an outage stays one. (for CA-P5, CA-P6)
- **CA-59** The cause is one of `unreachable` (no connection can be made), `rejected` (Redis answers the connecting with an error, as to a wrong login), `silent` (Redis stops answering) and `lost` (a ready connection is closed or fails).
  Without it, an operator could not tell a wrong password from a dead server. (for CA-P6)
- **CA-60** When a connection whose outage was reported is ready again, `report` is called once with `restored`.
  Without it, nobody would know when the trouble was over. (for CA-P6)
- **CA-28** If `report` throws, the exception is discarded and the connection keeps running.
  Without it, a failing log would end the whole program. (for CA-P1)

### Subscriber

Constrained by [0009](../../../docs/decisions/0009-redis-progress-hints.md#consequences) and [progress hints are advisory](../../../docs/system/data-integrity.md#required-behavior).
The interface is `RedisSubscriber` in [`src/subscriber.types.ts`](src/subscriber.types.ts).

- **CA-10** `createSubscriber(client, report)` returns a subscriber with a connection of its own to the client's server, under the client's user; it never uses a connection of `client`.
  Only its `connect()` opens that connection.
  A connection that listens takes no other command, so on a shared one every command would fail. (for CA-P2, CA-P7)
- **CA-11** `subscribe(channel, listener)` resolves once the server has confirmed the subscription.
  Without it, a caller would believe that it hears while messages still pass it by. (for CA-P3)
- **CA-30** While subscribed, a listener receives each message published on its channel, as published. (for CA-P3)
- **CA-12** If the subscriber is not connected, a subscription rejects at once and its listener is not registered. (for CA-P3)
- **CA-31** If the server refuses a subscription, it rejects with the server's error and its listener is not registered. (for CA-P3)
- **CA-13** When a lost subscriber connection is restored, its subscriptions are restored first, and then every listener is called once with `undefined`: messages may have been missed, so the listener reads its truth again. (for CA-P3)
- **CA-14** From the call of the release that a subscription returned, its listener is not called again, whether the release succeeds or fails and whatever the connection does.
  Every other listener keeps receiving, including those on the same channel. (for CA-P3)
- **CA-15** If a listener throws, the exception is discarded, every other listener still receives the same message or the same notice of a gap (CA-13), and the connection keeps running. (for CA-P1, CA-P3)
- **CA-16** Neither the command deadline nor a quiet channel, on which nobody publishes while Redis still answers, ends a subscription or its connection.
  With them, a slow confirmation would leave a program without messages, and each quiet spell would make every listener read again for nothing. (for CA-P3)
- **CA-18** After `close()`, no listener is called and the connection is closed.
  Without it, the program could not end. (for CA-P1)
- **CA-24** `subscribePattern(pattern, listener)` behaves as `subscribe` does (CA-11 to CA-15, CA-18, CA-31), for every channel that matches the glob `pattern`.
  Without it, a program would need a subscription for each channel. (for CA-P3)
- **CA-33** A pattern listener receives the channel of each message beside it, and no channel with a notice of a gap.
  Without it, nobody could tell on which of the channels a message came. (for CA-P3)

### Memory cache

Constrained by the [caching rule](../../../.agents/rules/caching.md#how-it-is-built) and [bounded work](../../../docs/system/performance-and-capacity.md#required-behavior).
It is for values that never change, so it has no removal: a changed value has another key.
It never reads a source: its consumer reads, also inside a transaction, and never waits for another caller's read.

- **CA-36** `createMemoryCache({ name, maxBytes, lifetimeMs })` returns an empty cache that shares nothing with any other. (for CA-P7)
- **CA-37** What `keep(key, value, readStartedAt)` was given, `find(key)` returns: the very value kept under exactly that key, or `undefined`. (for CA-P4)
- **CA-39** A value is not found once its lifetime has passed.
  The lifetime counts from `readStartedAt`, the time of `performance.now()` at which the read from its source began. (for CA-P4)
- **CA-40** Each value's lifetime is `lifetimeMs` shortened at random by up to 10%.
  Without it, values kept together would all be read from the source again together. (for CA-P4)
- **CA-41** **Limit:** the kept values together never exceed `maxBytes`; the least recently used go first.
  A value counts as two bytes for each character of its key and of its JSON text. (for CA-P4)
- **CA-43** A value larger than `maxBytes` is not kept, and every other value stays.
  Without it, one large value would push out all the others for nothing. (for CA-P4)
- **CA-44** A value found counts in `offscreen.cache.requests` with `offscreen.cache.outcome` `hit`, and each call of `keep` counts there as `miss`.
  A key that is not found counts nothing by itself, because only its consumer learns from the source whether the value may be kept. (for CA-P6)
- **CA-45** Each call of `keep` records the seconds since `readStartedAt` in `offscreen.cache.load.duration`, in buckets from 1 ms to 10 s. (for CA-P6)
- **CA-46** Each value removed to make room counts in `offscreen.cache.evictions`; one whose lifetime has passed does not, even when it is what makes the room.
  Otherwise a cache would look too small when its values had only grown old. (for CA-P6)
- **CA-49** Each of these measurements carries the cache's name as `offscreen.cache.name`, and never a key or a value.
  Without the name, nobody could tell which cache helps. (for CA-P5, CA-P6)

### Live listeners

`new LiveListeners<T>()` holds the listeners that one consumer opens with `open({ topic, holder, notice, signal, permit, queued, recheckMs })`.
Each is an async iterator that gives `notice` once for each change it is told of.

- **CA-50** A listener listens from the call of `open` on, before its first read; one whose `signal` has already aborted is never counted or told.
  Without it, a change right after the opening would be missed. (for CA-P8)
- **CA-51** `announce(topic)` offers a notice to every open listener of that topic and to no other, and `announceAll()` to every open listener.
  The second is for when notices may have been missed. (for CA-P8, CA-P3)
- **CA-52** A listener asks `permit` before it keeps a notice for its reader.
  When `permit` answers no or fails, the listener ends and that notice is not kept. (for CA-P8)
- **CA-53** A notice that arrives while `permit` is being asked is kept when the answer is yes, without a second ask.
  Without it, a change could be lost, or each of many notices would ask at once. (for CA-P8)
- **CA-54** With `recheckMs`, `permit` is also asked each time that long has passed, so a listener of a quiet topic ends too once it may not listen.
  Such an ask keeps no notice of its own, and loses none that waits for its answer.
  Without `recheckMs`, `permit` is asked only for a notice. (for CA-P8)
- **CA-55** **Limit:** at most `queued` notices wait for a reader; one more is dropped, because those that wait already tell it to read again. (for CA-P8)
- **CA-56** A listener ends once, when its `signal` aborts, its reader returns, it is closed or `permit` ends it; it then asks nothing more and is no longer counted.
  A reader whose `signal` aborted is given nothing further, and after another end it is still given the notices that were waiting. (for CA-P8)
- **CA-57** `size` is the number of open listeners, and `count(holder, topic)` the number one holder has open, on one topic when it is named.
  Without them, a consumer could not limit what one holder takes. (for CA-P8)

### Public surface

- **CA-23** `@offscreen/cache` exports at runtime exactly `createMemoryCache`, `createRedisClient`, `createSubscriber`, `findRedisConfig` and `LiveListeners`. (for CA-P7)

## Services

The connection to Redis needs none: it is two clients and the rules of one setting.
The listeners need none either: they are state that a consumer's service holds.

| Service              | Responsible for                                           | Statements                                   | May call | Not its job                                         |
| -------------------- | --------------------------------------------------------- | -------------------------------------------- | -------- | --------------------------------------------------- |
| `MemoryCacheService` | Keeping values in process memory within size and lifetime | CA-37, CA-39 to CA-41, CA-43 to CA-46, CA-49 | none     | Reading a source, or deciding which values are kept |

Whole package: CA-1, CA-2, CA-4 to CA-16, CA-18 to CA-28, CA-30, CA-31, CA-33, CA-35, CA-36, CA-47, CA-48, CA-50 to CA-60.

## Files

| Folder       | Holds                                                                    | May import from |
| ------------ | ------------------------------------------------------------------------ | --------------- |
| `./`         | The Redis connection and the memory cache of one process, and the entry  | `listeners/`    |
| `listeners/` | Open listeners: what waits for each, its permission function and its end | none            |

| File                                | Its job                                                                                                                                                      | Must not hold                                                       |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `index.ts`                          | The `.` entry: the names of CA-23 and their types                                                                                                            | Behavior (the files beside it)                                      |
| `redis-config.rules.ts`             | `findRedisConfig`: whether the setting names an acceptable Redis (CA-1, CA-2, CA-4)                                                                          | Connecting (`command.client.ts`)                                    |
| `command.client.ts`                 | `CommandClient`: the SDK client with the fail-fast policy values, the end of a silent connection (CA-47) and `RedisClient`                                   | Anything of the subscriber connection (`subscriber.client.ts`)      |
| `command.module.ts`                 | `createRedisClient` (CA-5)                                                                                                                                   | Client behavior (`command.client.ts`)                               |
| `connection-report.state.ts`        | `ConnectionReport`: whether one connection is in an outage, its cause, and the two calls of `report` (CA-9, CA-28, CA-59, CA-60)                             | What a host writes about it (the consumer)                          |
| `subscriber.client.ts`              | `SubscriberClient`: the one publish-and-subscribe connection, its listeners, their return and release                                                        | The command policy (`command.client.ts`)                            |
| `subscriber.module.ts`              | `createSubscriber` (CA-10)                                                                                                                                   | Listener behavior (`subscriber.client.ts`)                          |
| `memory-cache.service.ts`           | `MemoryCacheService`: find, keep, the size of a value, its lifetime and the counts                                                                           | Creating its instruments' provider (`@offscreen/observability`)     |
| `memory-cache.module.ts`            | `createMemoryCache` (CA-36)                                                                                                                                  | Behavior (`memory-cache.service.ts`)                                |
| `subscriber.types.ts`               | `RedisSubscriber`, `SubscriberListener`, `PatternListener`                                                                                                   | Behavior (`subscriber.client.ts`)                                   |
| `listeners/live-listeners.state.ts` | `LiveListeners`: a consumer's open listeners by topic, their number for a holder and topic, and a notice to those of a topic or to all (CA-50, CA-51, CA-57) | A limit on how many may be open, or who may open one (the consumer) |
| `listeners/live-listener.state.ts`  | `LiveListener`: one listener's waiting notices up to its bound, its asking of the permission function and its end (CA-52 to CA-56)                           | What permits it (the consumer)                                      |

## Owned data

None: the package writes no key in Redis, and what a memory cache holds is gone with its process; each consumer owns the keys and channels it uses.

## Invariants

- **CA-19** The package holds no module-level client, connection or cache: each belongs to the call that created it, and its caller owns its lifetime; so does each list of listeners. (inspection)
  Without it, one caller that closes its connection would close another's. (for CA-P7)

## Bounds

- **CA-20** **Limit:** the client holds at most the queue limit of commands waiting to be sent or answered; a further command rejects at once.
  Without it, commands could pile up behind a slow Redis until the program has no memory left. (for CA-P1)
- **CA-21** **Limit:** a connection attempt that is not established within the connect timeout fails, and the next attempt waits for the reconnect delay. (inspection)
  Without it, an address where nobody answers would hold up the return for minutes. (for CA-P1)
- **CA-22** **Limit:** the delay before a reconnection grows with each failure in a row, carries random jitter and never exceeds its cap plus the jitter. (for CA-P1)
- **CA-58** **Limit:** the idle limit is 30 s and the time between two pings 10 s, so a silent connection is given up within 40 s.
  Three pings fit into the limit: one late answer does not end a connection, and a quiet channel keeps its own (CA-16). (for CA-P2, CA-P3)
- **Policy:** the command deadline, queue limit, connect timeout, reconnect delay with its cap and jitter, heartbeat interval and idle socket timeout are the constants in [`src/command.client.ts`](src/command.client.ts).

## Best effort

- **CA-35** A message published while the subscriber is not connected is never delivered later. (analysis)
  Whoever counted on that would skip the read that CA-13 asks for. (for CA-P3)

## Concerns

| Concern                   | Answer                                                                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | A caller has the rights of the Redis user in its own URL (CA-2). A listener decides no right: it asks its consumer (CA-52, CA-54).                 |
| Untrusted input           | CA-4; a value read from Redis is checked by the consumer that knows its shape.                                                                     |
| Secrets and personal data | CA-4, CA-9                                                                                                                                         |
| Concurrent calls          | CA-20, CA-26, CA-53                                                                                                                                |
| Repetition and retry      | CA-6, CA-8                                                                                                                                         |
| A dependency fails        | CA-6 to CA-8, CA-12, CA-13, CA-27, CA-31, CA-47, CA-48, CA-52, CA-58                                                                               |
| Atomicity                 | None: each command is one call of the SDK, and the package combines none.                                                                          |
| Retention and erasure     | CA-39; content that can be erased is never kept in memory ([caching rule](../../../.agents/rules/caching.md#how-it-is-built)).                     |
| Telemetry                 | CA-9, CA-59, CA-60, where the caller writes the log record; CA-44 to CA-46, CA-49. A lookup in memory cannot fail, so there is no count of errors. |
| Paid or external calls    | None: Redis is part of the deployment and no call is paid.                                                                                         |

## Not required

- A cache for browsers or web packages ([caching rule](../../../.agents/rules/caching.md#where-it-lives)).
- Deciding what may be cached: a right, a session and an allowance never are, and what can be erased never stays in the memory of a program ([caching rule](../../../.agents/rules/caching.md#the-decision)).
- Channel names, message content and when to publish: [Story Play](../../domain/story-play/REQUIREMENTS.md#best-effort).
- Connecting at startup, readiness and draining before `destroy()`: the hosts ([API](../../../apps/api/REQUIREMENTS.md#required-behavior)).
- Retrying a failed command: the caller, which knows whether it may run twice ([retries](../../../docs/system/durability-and-recovery.md#required-behavior)).
- Keeping the error of a command out of the records: the caller, because it can name an address or a key ([no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants)).
- Connection pools for blocking commands or `WATCH` transactions: the consumer that needs one uses the SDK's own.

## Open questions

### Defects to fix

Here a promise of this set, or of a unit that uses it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** a connection that stays open but answers nothing is not given up, as when the server hangs. There are two causes. On the client, sending counts as activity: each ping or command restarts the idle socket timeout, so it never ends the connection. The subscriber has no idle socket timeout, and its first unanswered ping stays open, so no other is sent and nothing is reported. Meanwhile every command waits for its full deadline, and the listeners are not told. The screen of a story then reads by itself ([Story Play Web](../../web/story-play/REQUIREMENTS.md), SPW-26), so a new passage appears seconds later. Recommended: give the subscriber the idle socket timeout, which a quiet channel survives because of its pings; the client needs a way of its own, because every write restarts that timer. Decides: the tech lead, how. Waits: CA-P3, CA-47.
- **Defect:** an outage is reported again with every attempt to connect, every second or two, with no cause and no end, although [an outage is logged once](../../../.agents/rules/caching.md#when-the-cache-fails). Decides: the tech lead, how. Waits: CA-9, CA-59, CA-60.
- **Defect:** the API cannot stop cleanly while Redis has not answered, or has fallen silent ([the API](../../../apps/api/REQUIREMENTS.md#open-questions)). For this set it means only that `connect()` waits (CA-48), and that a release waits on a silent connection (CA-47).
- **Defect:** a release that fails leaves its listener to be called again once the connection is back. Decides: the tech lead, how. Waits: CA-14.

### Questions for the owner

None was found: what is lost without Redis, and what may be cached at all, is already decided.

### For the tech lead to find out

- **Needs clarification:** what is the interface of the cache in Redis? What it must guarantee is in the [caching rule](../../../.agents/rules/caching.md#how-it-is-built), which also says how erased content leaves it. Decides: the tech lead, together with the first cache that passes the rule. Waits: every read cached in Redis; no package writes its own cache meanwhile.
- **Needs clarification:** which command deadline and queue limit does a real cache need? Today's values are estimates. Decides: the tech lead, when the first consumer that caches has measured its load ([capacity](../../../docs/system/performance-and-capacity.md#required-behavior)). Waits: nothing until then.
- **Needs clarification:** who needs `subscribe`, for one channel? Both consumers listen by pattern. Recommended: keep it. Decides: the tech lead; the owner before it is removed. Waits: CA-11.
