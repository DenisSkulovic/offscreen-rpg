# CACHE-D01 | E1 target proposal: native Redis, capability-owned caching

**Impact-only revalidation:** published main `a2b201ef75e0c94b403b613b0e841d3f8299a4fc`. The Redis and caching section of `.agents/rules/stack-data.md` is byte-identical to the original reviewed baseline; only SQL query conventions changed. All other handoff dependency blobs and the dossier README are unchanged. Original source evidence remains bound to `f2cb74638afd9e74da67c32d34fd752f6d958a3c`. No runtime tests rerun.

**Status:** author draft, not independently defended, ratified, Ready or commissioned. Reviewed published main `f2cb74638afd9e74da67c32d34fd752f6d958a3c`. Local worktrees, index and in-flight unpublished source were not observable. The owner selected investigation and documentation only on 2026-12-04. No runtime edits, Redis operations, provider calls, resource migration or deletion are authorized. This proposal is not an amendment to accepted technical contracts until ratification.

## Decision and scope

Redis is first-class infrastructure alongside SQL and object storage, not a mandatory dependency of every application. Keep `@offscreen/cache` in `packages/foundation/cache` as a small server-only native Redis integration for optional cache-aside. Keep the existing official `redis` SDK (currently pinned 5.8.2) as the design baseline; recheck maintained patch/security status before commission. No generic store or strategy interface. The package supplies configuration, native client construction and a caller deadline; the process owns lifecycle, the capability owns actual caching policy and authorization. A future Redis-dependent capability may use the native SDK and its own composition, not pretend it is a cache. Do not create a speculative `@offscreen/redis` package now.

| Considered alternative | Disposition |
| --- | --- |
| Direct node-redis everywhere | Native command calls selected; share only the small genuine composition and deadline invariants to avoid duplicated unsafe options. |
| Existing adapter and strategy engine | Reject: imposes many unneeded contracts, no invalidation method, custom reconnection and lifecycle defects. |
| ioredis or framework cache manager | No demonstrated need to change client or adopt a generic store. Existing repo standard and official Redis examples already use native node-redis. Reconsider a maintained alternative only if version-matched lifecycle evidence identifies an unresolved material SDK limitation. |
| SDK client-side caching / bespoke L1+L2 | Defer until actual measurements show a need. A small independent bounded in-process cache can remain a local capability decision, not a Redis foundation obligation. |
| Distributed locks, rate limits, streams, pub/sub | Outside this evolution. Native commands may be appropriate later with real failure semantics, ownership and isolated eviction policy. |

## Source diagnosis and target map

At the reviewed SHA `packages/foundation/cache` has 28 production TS files, 17 unit files and 3 other files under the test directory; README reports 110 historical unit scenarios (not rerun). Manifest exposes six entrypoints (`.`, `./core`, `./codecs`, `./memory`, `./redis`, `./strategies`) and depends on redis 5.8.2, lru-cache 11.5.3 and zod 4.6.5. Counts refer to repository tree, not estimates of runtime footprint.

| Existing source (relative to cache/src) | Decision and reason |
| --- | --- |
| `index.ts`, `redis/cache-adapter.ts` | Replace with explicit root exports; startup `enabled` snapshot is not dynamic availability. Optional configuration is absence, not a fake store. |
| `redis/redis-config.ts`, `redis/redis-connection.ts` | Replace with simple validated URL and native client. Current code disables SDK reconnect, manages generation/timers, drops client reference without closing it; startup timer calls a conditional settlement that need not resolve while connecting. Shutdown does not prove socket quiescence. |
| `redis/command-executor.ts`, `redis/adapter-commands.ts`, `redis/redis-circuit-breaker.ts` | Remove custom executor, breaker and adapter shims. Retain the invariant of bounded outstanding work and caller latency via SDK queue bound plus small deadline utility. Current adapter checks signal before submission, not native abort on queued work. |
| `redis/redis-store.ts`, `redis/envelope.ts` | Remove custom wire format; native JSON string/binary where justified. Existing get/set interface does not expose DEL. Preserve bounds and source-observed freshness, not Base64 packaging. |
| `core/cache-store.ts`, `core/cache-key.ts`, `core/cache-policy.ts`, remaining core and codecs | Remove generic types, disabled/fake store, length-prefixed identity hash protocol, shared policy and codecs. Keep unambiguous schema-versioned tenant keys and validated payloads; simple readable identifiers suffice for canonical IDs. |
| `memory/memory-store.ts`, `memory/tiered-store.ts`, `memory/weighted-lru.ts` and barrel | Remove shared memory tiers. Existing L1 promotion preserves expiry, but no cross-process invalidation; extra copy/expiry scanning and abstraction not needed. |
| `strategies/bind-cache.ts`, `resilience/single-flight.ts`, `resilience/bulkhead.ts` and barrel | Remove generic strategy/coalescing/bulkhead. Current expiring population is disabled; versioned identity and absolute expiry are valuable principles. Origin protection must still be demonstrably bounded by the actual serving capability; current bulkhead limits queue wait rather than execution. Single-flight is per process, not distributed. |
| Unit and distributed harness | Replace implementation-specific tests with targeted native-boundary proof. Preserve historical receipts as historical; do not treat removed legacy behavior as currently qualified. |

Target footprint (illustrative exact filenames, not an execution packet):

```text
packages/foundation/cache/
  package.json           # one root export; redis + existing Zod for config
  README.md              # how to compose, native patterns, guarantees and exclusions
  src/
    index.ts             # explicit public exports only
    config.ts            # readRedisConfig
    client.ts            # createRedisClient + RedisClient type
    deadline.ts          # withRedisDeadline
  test/
    config.test.ts
    deadline.test.ts
    integration/
      redis.test.ts      # disposable real Redis and fault paths
```

Four production files rather than 28. No new app module or domain abstraction merely to make the package appear used. Follow existing package TS/build/test conventions at construction; do not create an alternate compiler/test framework. Keep workspace name and location. Remove `lru-cache` dependency from this workspace only after verifying no remaining local use; no global dependency removals without lockfile/consumer evidence.

### Consumers and migration boundary

All 20 workspace/root manifests enumerated at the reviewed tree were inspected. No deployable or domain manifest declares the cache workspace. `tools/verification/package.json` declares it and redis 5.8.2. `tools/verification/suites/packages/cache/adapter.mjs` invokes the workspace unit suite and distributed harness for CA-S01/S02; its other cases return NOT-RUN. `manifest.mjs` advertises legacy memory, Redis, pressure, recovery, SQL and story-snapshot cases. Do not retain false support or fabricate migrated proof. Before implementation packet selection, use a fresh complete local `git grep` over imports, commands, env keys, verifier registry, lockfile, docs and test paths, not just manifests; hosted code search returned no matches even for known references and is not sufficient. Inventory remaining test assertions before deletion. Atomically replace/reconcile the verifier manifest, adapter, adapter tests, registration and verification-programmes contract or retire the old subject with a truthful replacement. Retain independently owned Redis disposable resource tooling if useful to actual tests. No blanket removal of shared tooling. Reconcile package manifest/lockfile and `docs/technical/platform/persistence-and-caching.md` after acceptance; update `.agents/rules/stack-data.md` native shutdown guidance and freshness details as appropriate then, not by this draft.

`apps/api/src/server.ts` creates database/auth and composes `app.ts` / `app.module.ts`; `bootstrap/database-lifecycle.ts` owns native Nest shutdown coordination. No current consumer warrants another app provider or a readiness dependency. The first actual consumer integrates Redis at this composition boundary, not inside a controller or every service constructor. Web has no direct Redis access; Worker gets a client only when a real workload uses it. No speculative joins to AI, object storage or text versioning.

## Native client and configuration contract

One native client per consuming process and compatible cache endpoint/credentials. No per-request connect, pool or duplicate connection in this evolution. For a separately justified blocking/subscription/WATCH workload, use the SDK's appropriate dedicated connection or pool and a separate contract. `readRedisConfig` accepts optional `REDIS_URL`; absence is intentionally disabled, malformed configured input is a startup configuration error. Accept `redis:` / `rediss:`, explicit host/port, database 0 (omitted or /0), no query or fragment; require runtime authentication for actual local and deployment connections. Never expose URI, credentials or validation input in errors. Keep validated config at process boundary, not arbitrary package environment reads. No new tuning knobs: candidate constants below, change only with evidence. Reconcile old `REDIS_KEY_PREFIX`, connect/operation timeout settings with actual consumers before retirement. Isolated instances make environment prefix unnecessary; no shared deployment across environments in E1.

Representative TypeScript (design sketch, not compiled):

```ts
import { createClient } from 'redis';

export type RedisClient = ReturnType<typeof createClient>;

export function createRedisClient(url: string, report: () => void): RedisClient {
  const client = createClient({
    url,
    disableOfflineQueue: true,
    commandsQueueMaxLength: 256,
    socket: { connectTimeout: 500, socketTimeout: 30_000 },
    pingInterval: 10_000,
  });

  client.on('error', () => {
    try { report(); } catch { /* Observability must not crash the process. */ }
  });

  return client;
}
```

The report callback receives no raw SDK error or credentials; integrate existing Pino/OTel using static bounded error category and connection transitions, not a proprietary event system. The composition root calls `void client.connect().catch(report)` once for optional cache; do not await an indefinite retry before listening. Use native default reconnect backoff, `isReady` as a dynamic observation and normal command rejection as definitive for that operation. `isOpen` is not readiness. No custom circuit breaker or reconnect timers. `connectTimeout` bounds an individual connection attempt, not total reconnect duration. `socketTimeout` is inactivity, not a per-command deadline; heartbeat and timeout values are initial hypotheses to qualify for idle and silent-fault behavior, not latency guarantees.

### Deadline and failure semantics

Pinned SDK's `commandsQueueMaxLength` counts both waiting-to-write and waiting-for-reply commands. Native abort cancels unsent commands only: `commandsToWrite` removes abort handlers on send. The 5.12.1 and 6.0.0 tagged command-option documentation likewise describes queue-time timeout, not a sent-command deadline. Do not claim that `AbortSignal.timeout` cancels a server-side write, or recycle a custom outstanding slot when the caller stops waiting. Use native queue ownership and a small caller race:

```ts
export async function withRedisDeadline<T>(
  client: RedisClient,
  command: (redis: RedisClient) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('Redis caller deadline exceeded'));
      controller.abort();
    }, 100);
  });

  try {
    return await Promise.race([
      timeout,
      command(client.withAbortSignal(controller.signal)),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
```

Use a typed local timeout error if required for metrics, not a command-result protocol. Restrict callback to one native nonblocking command (no arbitrary business callback or multi-command retry loop). Race attaches a rejection handler to late SDK settlement; no unhandled rejection. Queue remains bounded until replies or connection failure; no manual queue or parallel operation counter. Check `isReady` to skip when offline, but still catch command failure; use no automatic retries at capability level. Timeout after send = outcome unknown; safe for optional GET/SET/DEL only when cache semantics tolerate it. No retry of unknown writes. Command queue bound is a count, not byte cap; enforce value/key limits and bounded request intake. Socket timeout may not recover a partially responsive peer; saturation and fallback must remain bounded. If native tests demonstrate pathological recovery, revisit supported client/options before commissioning, not invent a framework.

### Shutdown: explicit evidence gate

Use process-owned admission stop and drain. Native v5 `close()` waits for outstanding commands; `destroy()` rejects them and closes the assigned socket. Prefer `destroy()` after host drain for disposable cache (no need to finish cache writes); never use deprecated `quit()` as a shutdown guarantee. Avoid double shutdown. Preserve DB/auth/telemetry ordering in host. During connect/reconnect the pinned socket code has an important limitation: `#createSocket()` may hold a local pending socket before assigning `#socket`; `destroySocket()` only closes the assigned one. The 5.12.1 and 6.0.0 tagged sources show a similar shape. Native in-process shutdown while connecting/reconnecting, late socket readiness and process exit bounds therefore require discriminating native evidence. Do not certify physical quiescence from a mocked close. No automatic reconnect loop outside the SDK. Before final ratification of the lifecycle boundary, prove native shutdown/reconnect behavior on a controlled fixture and select the smallest supported mitigation or revised client if the test fails; do not delegate that architecture decision to an implementation agent. No runtime activation until this is resolved. Normal server/container shutdown must respect existing termination budget; no forced exit from a library.

## Capability-level caching policy

Cache-aside, not a framework: authorize the specific request and resolve authoritative identity before cache access; GET → validate → origin on miss → optional SET. On writes commit SQL first and then best-effort DEL for mutable keys. Do not use cache as a lock, ACL, financial balance, command precondition, durable data or source of truth. No negative caching initially, no stale-on-error, no cached provider failures, no generic write-through/write-behind. Distinguish hit, absent key, invalid payload, bypass (unavailable/deadline/overload) in diagnostics; return ordinary authoritative behavior, not a fake empty value. Origin failure remains an origin failure.

Use `<capability>:<entity>:v<schemaVersion>:<tenant>:<id>[:<revision-or-variant>]` for tenant-owned data, omit tenant only for genuinely public/shared data. Validate canonical identifier components (e.g. UUID or bounded fixed tokens with no separator), bound complete key to 256 UTF-8 bytes initially; no secrets, raw emails, free text or arbitrary concatenation. If actual compound parameters require hashing, canonicalize and hash locally in that capability, no generic identity protocol. Version incompatible schemas; avoid old envelope key collisions and do not flush databases. JSON values use capability Zod schema, check UTF-8 byte length before parse and before write; proposed initial default max 64 KiB for small cacheable records, exceptions require measured workload and explicit bounds. Redis response buffering happens before application validation, so this is not a wire allocation limit. Trust only ACL-restricted internal writers; use native binary mappings for a real binary workload, not Base64 by default. Never cache large assets just because Redis can store them.

Every cache entry expires; TTL belongs to capability, no universal default. Example 60 seconds for an explicitly stale-tolerant read; immutable revision cache could choose 5 minutes based on working set. For bulk simultaneous population use bounded downward jitter (e.g. 0–10% below max) when freshness is capped. Never refresh TTL on a read. For mutable cache freshness, anchor TTL to a conservative observation time before origin read, not delayed publication. Use native absolute `PXAT` where necessary; require adequate clock alignment and validate observation/expiry when a bounded wall-clock guarantee matters. Do not rely on clock-based TTL for exact business consistency. Ordinary `SET`+`EX` is appropriate for immutable keys and relative retention, not a strict source-observation freshness guarantee.

Example for an illustrative already-authorized immutable revision; no proposed domain implementation:

```ts
const key = `docs:revision:v1:${tenantId}:${documentId}:${revisionId}`;

if (redis?.isReady) {
  try {
    const raw = await withRedisDeadline(redis, (r) => r.get(key));
    if (raw !== null && Buffer.byteLength(raw, 'utf8') <= 65_536) {
      const parsed = revisionSchema.safeParse(JSON.parse(raw));
      if (parsed.success && parsed.data.id === revisionId) {
        return parsed.data; // authorization and exact identity already established
      }
    }
  } catch {
    // Record bounded cache outcome; fall through to origin.
  }
}

const revision = await readAuthorizedRevisionFromOrigin();
if (redis?.isReady) {
  try {
    const value = JSON.stringify(revision);
    if (Buffer.byteLength(value, 'utf8') <= 65_536) {
      await withRedisDeadline(redis, (r) => r.set(key, value, {
        expiration: { type: 'EX', value: 300 },
      }));
    }
  } catch {
    // Optional cache population must not change the authoritative result.
  }
}
return revision;
```

For mutable values `await commitOrigin();` then best-effort deadline-bound `DEL`. Concurrent reader may load an old value before commit and SET it after DEL (including late timed-out SET). A short TTL alone only bounds staleness; acceptable only where the capability explicitly permits that staleness. For exact results resolve authorized current revision from origin, key on that observed immutable identity and publish under actual observed identity, or skip caching. A stale cache revision compared only against itself is not a fence. No Lua lock, version side channel or double-delete framework. The initial reference example is immutable deliberately; mutable caching requires a real domain freshness decision.

### Origin protection and observability

Redis miss or failure must not create unbounded fallback. Do not add a generic bulkhead when there is no consumer. Before a capability activates cache, prove the authoritative path independently meets request admission/concurrency, database pool acquisition and query timeout, queue and overload limits at the intended replica count. A pool max alone does not bound pending requests. Use existing host/capability mechanisms, bounded worker intake, normal 503/overload behavior as appropriate; no silently degraded unbounded DB retries. Load qualification includes cold cache and cache outage, not just warm hit latency. Introduce coalescing for a measured hot-key stampede only, with bounded unique work and waiters, cancellation and authorization isolation; not a foundation default.

Report bounded metrics via existing observability owner: hit/miss/invalid/unavailable/timeout/saturated, origin fallback/latency, reconnect and recovery, Redis memory/evictions. Log connection transitions once per transition (rate-limit repetitive errors); do not log each miss or raw key/value/URI/error detail. No arbitrary labels per user/document. Native metrics and process-local bounded counters are sufficient; no monitoring subsystem or new app wiring in this draft. Ensure telemetry callback cannot mask origin results.

## Infrastructure coordination offer (DEV-D01 / INFRA-D01)

Accepted DEV target is Compose + native host development, one project per canonical worktree, fixed loopback ports and independent credentials. At reviewed main `compose.yaml` currently defines PostgreSQL only. Existing Tilt/Kind-slot machinery is not the selected new target. INFRA targets on-demand `kind-offscreen-test` with native Helm, not legacy dev/release estates. Previous batch owns live/shared changes; this dossier only offers requirements. No counterpart acknowledgement yet.

| Property | Worktree Compose | Dedicated Kind test |
| --- | --- | --- |
| Activation | Explicit service `redis`, native `docker compose ... up -d --wait redis` using existing project/port/secret conventions | Explicitly install Redis in the dedicated test environment, separate from app migration/readiness; do not start legacy estates |
| Endpoint | `127.0.0.1:<assigned-port>` from host, unique per worktree | Internal ClusterIP/DNS only, no ingress/NodePort/host publication |
| Auth | Per-worktree private runtime credentials, same existing ignored/0600 secret custody; no secrets in argv, tracked YAML or logs | Secret-backed runtime ACL, no public exposure; app receives only intended credential; separate probe/admin credential if needed |
| Storage | Disposable singleton, no volume/AOF/RDB | Disposable singleton, no PVC/AOF/RDB; no HA claim |
| Memory | Initial maxmemory 32 MiB, container limit 128 MiB, `allkeys-lru` | Same starting bounds; historical request 20m CPU/32 MiB, limit 500m/128 MiB; measure RSS/headroom and eviction before wider use |
| Config | Official pinned image, native config/ACL and authenticated PING healthcheck | Official pinned image and ordinary native Helm manifests: ConfigMap/nonsecret redis.conf, Secret ACL, Deployment, Service; reuse old chart only if it can meet target without carrying obsolete profiles/installer |

Set `save ""`, `appendonly no`, explicit `maxmemory` and `maxmemory-policy allkeys-lru`, no public endpoint; use explicit ACL user restricted to its keyspace and required command set (GET/SET/DEL/PING plus actual SDK handshake commands as qualified), disable default user, deny destructive/admin commands to runtime. Auth is not encryption: loopback trusted local/dev and isolated test scope only; production/remote untrusted networking requires TLS with certificate verification, network isolation and separate production operational decision. Health probes must authenticate without putting secrets in argv/logs and check Redis itself, not impose cache availability on API/Worker readiness. Redis availability should be visible separately. Use isolated instance and separate credentials rather than DB-number isolation. Do not mix security-critical/non-evictable counters or queues with allkeys-lru cache. No new distributed coordination or shared tenant allocator.

The old Redis platform at `infra/platform/redis/chart` uses digest-pinned 8.2.1, allkeys-lru 32 MiB, singleton Recreate, ConfigMap and ClusterIP, but is unauthenticated and legacy-profile-bound; `install.mjs`, `custody.mjs`, `inventory.mjs`, `readiness.mjs`, `smoke-proof.mjs` serve old workflows. `docs/technical/platform/redis-native-infrastructure.md` records qualified historical isolated evidence, not canonical cutover. Retain prior resources, credentials, history and recovery tooling until separate disposition. Do not add to old installer/slot lifecycle. At infra planning choose a currently maintained patched Redis version in the accepted server line, verify exact official digest, chart/manifest and ACL/healthcheck semantics; old 8.2.1 pin must not be blindly carried forward. Exact current image digest and chart fit are unresolved and block infra construction, not this design-only coordination offer. Dev and test must use compatible native options. No production hosting decision here.

## Delivery sequence and acceptance boundary

1. Publish author draft on main through guarded handoff. Reconcile any current main drift in relevant owners. Resolve native SDK shutdown and command behavior with version-matched focused evidence before final lifecycle ratification; no infrastructure mutations implied by author draft. Confirm DEV/INFRA acceptance of offered contract and ownership; settle server image/chart before infra commission.
2. Obtain mandatory independent material design defense against exact proposed candidate and update draft in response. Ratify exact choices with owner. No Ready/commission before these gates.
3. Prepare small ordered Changes after ratification: (a) package/consumer verification census and minimal native package cutover, tests and truthful verifier migration; (b) Compose service under DEV custody; (c) dedicated Kind native deployment under INFRA custody. Shared lockfile/canonical-doc edits have one owner at a time; b/c may follow counterpart availability and do not block source-only package tests. Exact file anchors and tests must be frozen from fresh actual source. No app consumer Change until actual capability exists. Retired old APIs and contracts must have no live callers before removal.

| Proof | Required discriminating result |
| --- | --- |
| Provider-free | Config absence vs invalid scheme/database/auth, sanitized errors; single root export, no removed entrypoint imports; deadline returns within scheduling tolerance and handles late rejection; compile/typecheck/lint/tests for touched workspaces; verifier registry honest about executed and not-run scenarios. |
| Native SDK/Redis disposable | Authenticated connection, wrong credential/ACL denial, native GET/SET with expiry and DEL, cache key isolation, bounded key/value handling; cold cache, malformed payload handled by representative capability fixture; no side effects on origin failure. |
| Native fault / lifecycle | Unavailable at start does not block optional host; recovery without new client or replay; silent peer with queued and sent commands, deadline and queue saturation, late write cannot violate freshness; Redis restart; idle connection stays usable; close/destroy during initial connect, reconnect and outstanding work, no late active sockets or hanging host/subprocess beyond budget. If native guarantee fails, stop and return to designer. No proof by fake timer alone. |
| Dev + Kind | Two isolated worktrees, wrong credentials fail, correct project-scoped endpoint, bounded memory and eviction, authenticated probe, no public exposure/persistence; explicit start/stop and recovery; app startup/readiness unchanged before a consumer exists. Do not modify previous environments. |
| First real consumer (later) | Authorized tenant/revision isolation, wrong/malformed/stale payload rejection, commit then DEL or revision fence, concurrent stale-write race, Redis unavailable and cold load bounded at expected concurrency, valid origin result survives cache and telemetry failure. Non-cache reliability semantics and production sizing separately accepted. |

No tests, live resources or implementation were executed during this investigation. Source examples are uncompiled design specimens; the test inventory is not a test result. Complete local source/test/consumer census, native lifecycle proof, current image pin and counterpart acknowledgement remain explicit open gates. Do not claim independent ratification, qualified implementation or production readiness from this artifact.

## Evidence and upstream references

- Repository: pinned [cache source](https://github.com/DenisSkulovic/offscreen-rpg/tree/f2cb74638afd9e74da67c32d34fd752f6d958a3c/packages/foundation/cache), [data rules](https://github.com/DenisSkulovic/offscreen-rpg/blob/f2cb74638afd9e74da67c32d34fd752f6d958a3c/.agents/rules/stack-data.md), [persistence contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/f2cb74638afd9e74da67c32d34fd752f6d958a3c/docs/technical/platform/persistence-and-caching.md), [DEV](../development-environments/README.md), [INFRA](../application-deployment/E1.md).
- Official Redis [Node.js client](https://redis.io/docs/latest/develop/clients/nodejs/), [production usage](https://redis.io/docs/latest/develop/clients/nodejs/produsage/), [cache-aside with Node.js](https://redis.io/docs/latest/develop/use-cases/cache-aside/nodejs/), [eviction](https://redis.io/docs/latest/develop/reference/eviction/), [ACL](https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/), [SET](https://redis.io/docs/latest/commands/set/), [release notes](https://redis.io/docs/latest/operate/oss_and_stack/stack-with-enterprise/release-notes/redisce/).
- Version-matched node-redis source (read via connector): [5.8.2 command queue](https://github.com/redis/node-redis/blob/redis%405.8.2/packages/client/lib/client/commands-queue.ts), [socket lifecycle](https://github.com/redis/node-redis/blob/redis%405.8.2/packages/client/lib/client/socket.ts), [client](https://github.com/redis/node-redis/blob/redis%405.8.2/packages/client/lib/client/index.ts), [SET options](https://github.com/redis/node-redis/blob/redis%405.8.2/packages/client/lib/commands/SET.ts), [5.12.1 command options](https://github.com/redis/node-redis/blob/redis%405.12.1/docs/command-options.md), [6.0.0 command options](https://github.com/redis/node-redis/blob/redis%406.0.0/docs/command-options.md). Native source is stronger evidence for pinned behavior than moving latest docs; no claim that upgrading alone solves lifecycle or sent-command cancellation.
