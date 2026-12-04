# CACHE-D01 | E1 target proposal: native Redis, capability-owned caching

**Impact-only revalidation:** published main `a2b201ef75e0c94b403b613b0e841d3f8299a4fc`. The Redis and caching section of `.agents/rules/stack-data.md` is byte-identical to the original reviewed baseline; only SQL query conventions changed. All other handoff dependency blobs and the dossier README are unchanged. Original source evidence remains bound to `f2cb74638afd9e74da67c32d34fd752f6d958a3c`. No runtime tests rerun.

**Status:** owner-ratified 2026-12-04 for the exact defended package architecture and coordination direction at `35c2b38ed7c171ad0f18c607c877555c560a107c`; see [independent pass 01](committee/pass-01.md) and [construction planning](CONSTRUCTION-PLAN.md). Published main revalidated at `b0b547b88a04a86025d4d01b3f501b04d4a81f19`: candidate cache source, tests and proposal unchanged; architecture-rule changes are archive links only. Original investigation and transport proof retain their original SHAs. Implementation planning authorized; no Ready, commission, live infrastructure operation, resource deletion or consumer activation. Infrastructure construction and actual qualification remain separately gated. Local unpublished worktrees/index unobserved.

## Decision and scope

Redis is first-class infrastructure alongside SQL and object storage, not a mandatory dependency of every application. Keep `@offscreen/cache` in `packages/foundation/cache` as a small server-only native Redis integration for optional cache-aside. Select the official `redis` SDK at exactly 6.4.0 for the proposed cutover (existing package still pins 5.8.2). The stable November 23 release fixes the shutdown race; version-matched owner-run transport probes passed. Recheck package advisory and lockfile compatibility before commission; do not silently substitute another version or enable experimental features. No generic store or strategy interface. The package supplies configuration, native client construction and a caller deadline; the process owns lifecycle, the capability owns actual caching policy and authorization. A future Redis-dependent capability may use the native SDK and its own composition, not pretend it is a cache. Do not create a speculative `@offscreen/redis` package now.

| Considered alternative | Disposition |
| --- | --- |
| Direct node-redis everywhere | Native command calls selected; share only the small genuine composition and deadline invariants to avoid duplicated unsafe options. |
| Existing adapter and strategy engine | Reject: imposes many unneeded contracts, no invalidation method, custom reconnection and lifecycle defects. |
| ioredis or framework cache manager | No demonstrated need to change client or adopt a generic store. Existing repo standard and official Redis examples already use native node-redis. The 6.4.0 native transport proof removes the identified reason to switch clients. Reconsider a maintained alternative only if remaining qualification identifies an unresolved material SDK limitation. |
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
    unit/
      config.test.ts
      deadline.test.ts
    integration/
      redis.test.ts      # disposable real Redis and fault paths
```

Four production files rather than 28. No new app module or domain abstraction merely to make the package appear used. Follow existing package TS/build/test conventions at construction; do not create an alternate compiler/test framework. Keep workspace name and location. Remove `lru-cache` dependency from this workspace only after verifying no remaining local use; no global dependency removals without lockfile/consumer evidence.

### Consumers and migration boundary

All 20 workspace/root manifests enumerated at the original reviewed tree were inspected. No deployable or domain manifest declared the cache workspace. At `ff0926bfe4facec90ec7a81f37f07a0ce3cbad18`, the owner ran the supplied diagnostic's tracked-source census over `apps`, `packages`, `tools`, `infra`, `scripts`, root `package.json` and `pnpm-lock.yaml` using `@offscreen/cache`, literal redis imports/requires and `packages/foundation/cache` as search anchors. It found 14 external paths and seven matching cache-package paths; no application source/manifest matches. Updated API/Web manifests were checked and have no cache/Redis dependency. The results are a targeted committed-source census, not a search of every environment-key variant, arbitrary dynamic reference, historical document or unpublished worktree.

| Current reference group | Proposed cutover disposition |
| --- | --- |
| `tools/verification/package.json`, `pnpm-lock.yaml` | Remove the obsolete cache-verifier dependency only with the owning verifier retirement or replacement. Align any retained direct Redis fixture dependency with 6.4.0 after checking its actual use; regenerate and review the shared lockfile through its current custodian. |
| `tools/verification/suites/packages/cache/{adapter.mjs,adapter.test.mjs,manifest.mjs}` | CA-S01 invokes cache tests, CA-S02 invokes the soon-retired distributed harness; other scenarios report NOT-RUN. Replace or retire these claims atomically with the native package cutover. Prefer ordinary package tests and one honest native integration route over a scenario catalogue that describes deleted behavior. |
| `tools/verification/runner/{catalog,cli,execute,plan,report}.test.mjs` | Reconcile only the actual cache subject/profile/fixture assertions and registration affected by the chosen truthful cutover. Preserve shared runner and unrelated subjects; no stale PASS or invented coverage. |
| `scripts/repo-tools/{code-health,module-graph}.test.mjs` | Existing named paths are tooling fixture inputs, not production imports. Preserve independent fixture behavior; change only expectations that depend on the real removed source. |
| `infra/images/release/release-process-env-shim.mjs` | Historical strict-env workaround names the cache and old Redis tuning variables. No actual deployable cache consumer. Verify the shim's real entrypoint/legacy custody before retirement; do not modify release tooling in this dossier. |
| `packages/foundation/README.md` | Update the actual package test layout and remove the obsolete distributed-test description during cutover. |

The targeted local environment-key, command, import and documentation census at `fc4c013ab2b8d8c11ea7bca22aef848a68912ba3` is inspected and classified in the [construction register](CONSTRUCTION-PLAN.md) and its package packet. No live consumer of the retired API identified; retained legacy recovery and synthetic references are explicitly distinguished. The accepted cutover uses ordinary package tests and retires the obsolete cache-specific verifier. Reconcile current documentation and manifest/lockfile atomically with source; actual dependency/advisory checks, readiness, custody and commission remain separate. No runtime qualification claim.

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
    RESP: 2,
    commandOptions: { timeout: 100 },
    socket: {
      connectTimeout: 500,
      socketTimeout: 30_000,
      reconnectStrategy: (retries) =>
        Math.min(50 * 2 ** Math.min(retries, 6), 2000)
        + Math.floor(Math.random() * 200),
    },
    pingInterval: 10_000,
  });

  client.on('error', () => {
    try { report(); } catch { /* Observability must not crash the process. */ }
  });

  return client;
}
```

The report callback receives no raw SDK error or credentials; integrate existing Pino/OTel using static bounded error category and connection transitions, not a proprietary event system. The composition root starts `connect()` once for optional cache and attaches a rejection handler that cannot throw; do not await an indefinite retry before listening. `isReady` is a dynamic observation and actual command rejection is definitive for that operation. `isOpen` is not readiness. Use the SDK's `reconnectStrategy` callback with capped exponential backoff and jitter, because both 5.8.2 and 6.4.0 native defaults explicitly stop on `SocketTimeoutError`. No custom circuit breaker, connection generation, reconnect timer or external retry loop. `connectTimeout` bounds an individual connection attempt, not total reconnect duration. `socketTimeout` is inactivity, not a per-command deadline. The 100ms queued command timeout is explicit (v6 defaults to 5000ms); the 100ms caller deadline below also bounds waiting for a sent reply. `RESP: 2` avoids introducing client-side caching or protocol changes. The 30s inactivity/10s heartbeat defaults are proposed production settings, not measured production guarantees. Repeated bad credentials remain an optional-cache outage, with bounded telemetry; no readiness failure or repeated application-level connect calls.

### Deadline and failure semantics

Selected SDK's `commandsQueueMaxLength` counts waiting-to-write and waiting-for-reply commands. Ordinary timeout and abort cancel unsent commands only. 6.4.0 introduces `rejectInFlight: true` but labels it experimental; it preserves reply-order slots even after callers reject, and sent writes may already have executed. Do not use this experimental option. Do not claim that `AbortSignal.timeout` cancels a server-side write, or recycle a custom outstanding slot when the caller stops waiting. Use native queue ownership and a small caller race:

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

### Shutdown: selected native lifecycle and evidence

Use process-owned admission stop and drain, then call native `client.destroy()` for disposable cache. Do not wait for outstanding cache writes, do not call deprecated `quit()`, do not create an external reconnect loop or force process exit from a library. Preserve DB/auth/telemetry ordering in host. Unlike 5.8.2, 6.4.0 `socket.ts` increments a teardown epoch, discards pending sockets after teardown, checks socket liveness during/after initiation and checks closed state before reconnect/backoff continuation; repeated socket destruction is safe. Upstream fixes [#3499](https://github.com/redis/node-redis/pull/3499) and [#3531](https://github.com/redis/node-redis/pull/3531) directly address the prior shutdown race. Prefer this native mechanism rather than a workaround.

**Owner-run diagnostic receipt (2026-12-04):** the supplied `cache-d01-native-proof.py` ran at main `ff0926bfe4facec90ec7a81f37f07a0ce3cbad18`, Node v24.19.0, fresh temporary npm install of exact `redis@6.4.0` with lifecycle scripts disabled. Python artifact SHA-256 `bce00295087b6c11e3098b49e05a151dfb7c9b085ec89b22e7f314e226c9cb6b`; embedded JS SHA-256 `7fb32e7fbee8cf89cb1a0327fd2fa21a477667d48d37eae8168faeec2c7926a1` (digest transcription corrected from the original supplied Python artifact; bytes and owner result unchanged; [preserved specimen](evidence/native-transport-proof.cjs.txt)). The loopback peer speaks minimal RESP2 and controls DNS completion, AUTH response and GET/PING replies; it is not a real Redis database. Each probe ran in its own Node subprocess with strict unhandled rejection and a 12s outer failure deadline. Owner returned the following output (not independently rerun by designer):

```text
PASS pending-connect: redis=6.4.0 node=v24.19.0
PASS pending-reconnect: redis=6.4.0 node=v24.19.0
PASS handshake: redis=6.4.0 node=v24.19.0
PASS queue-recovery: redis=6.4.0 node=v24.19.0
PASS: 4 native SDK transport probes; real Redis/ACL/TLS/integration tests NOT RUN
```

The first two destroy during held DNS completion, release the lookup and assert no new ready event, closed client and peer cleanup; handshake holds AUTH, destroys and checks rejected connection/closed peer; queue recovery sends 256 GETs to a silent peer, checks caller deadline rejection and queue-full on the next GET, then native socket-timeout reconnect, a successful GET with no replay, and idle heartbeat stability. Repeated destroy and natural subprocess exit are exercised. Queue recovery uses 750ms socket inactivity and 200ms heartbeat (not proposed 30s/10s), 100ms caller/queue deadlines and the explicit jittered reconnect strategy; pending DNS cases use fixed 100ms reconnect for deterministic fixture timing. Proof is actual SDK transport evidence for the design decision, not compiled implementation, real-server qualification, exact production timeout measurement or proof of arbitrary DNS/TLS/half-responsive fault cleanup. Keep remaining native faults and host drain/termination-budget checks at implementation qualification, with real Redis ACL/TTL/DEL and cold-outage load evidence where applicable. No runtime activation before those relevant checks pass; stop on a material contradiction rather than add machinery.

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

Accepted DEV target is Compose + native host development, one project per canonical checkout path, explicit loopback ports and independent credentials. At `ff0926bfe4facec90ec7a81f37f07a0ce3cbad18`, `docs/runbooks/development.md` and `infra/development/config.mjs` document and implement the current five role-specific ignored 0600 files, `dev:setup <docker-context> <web-port> <postgres-port>`, generated strict role configuration and fixed API port 3001. Two checkout Redis services can be isolated concurrently; two complete host API stacks cannot currently run on the same host. DEV owns extension of config/secret custody and explicit service start/stop, including safe treatment of already-generated files without overwriting secrets. Current `compose.yaml` defines PostgreSQL only. No return to Tilt/Kind daily development or speculative Redis dependency in host startup. INFRA's current `docs/runbooks/deployment-testing.md` targets `kind-offscreen-test`, `lab-edge`, plain Helm and separate migration Job; Redis belongs to separately installed internal test platform, not the five-object application release or its migration/readiness. No changes to legacy estates. Counterpart acknowledgement is not yet received; offers below remain subject to those owners and the exact native chart/image selection.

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

1. Author draft published at `074d6e9bedfbbd9127eb28b46867d1a4a851bd8a`; native SDK transport selection proof returned at `ff0926bfe4facec90ec7a81f37f07a0ce3cbad18`; reconciled candidate published at `35c2b38ed7c171ad0f18c607c877555c560a107c`. Current [construction register](CONSTRUCTION-PLAN.md) owns the completed targeted caller/test disposition and remaining dependency/advisory checks, independent packet readiness, DEV/INFRA acknowledgement and server image/chart before applicable commission. No infrastructure mutation implied.
2. Independent pass 01 DEFENDED and owner ratification received for the bounded package and coordination direction. [Construction planning](CONSTRUCTION-PLAN.md) owns the current gate and exact next source-map closure; no Ready/commission before independent packet readiness and the owner’s named commission.
3. Prepare small ordered Changes after ratification: (a) package/consumer verification census and minimal native package cutover, tests and truthful verifier migration; (b) Compose service under DEV custody; (c) dedicated Kind native deployment under INFRA custody. Shared lockfile/canonical-doc edits have one owner at a time; b/c may follow counterpart availability and do not block source-only package tests. Exact file anchors and tests must be frozen from fresh actual source. No app consumer Change until actual capability exists. Retired old APIs and contracts must have no live callers before removal.

| Proof | Required discriminating result |
| --- | --- |
| Provider-free | Config absence vs invalid scheme/database/auth, sanitized errors; single root export, no removed entrypoint imports; deadline returns within scheduling tolerance and handles late rejection; compile/typecheck/lint/tests for touched workspaces; verifier registry honest about executed and not-run scenarios. |
| Native SDK/Redis disposable | Authenticated connection, wrong credential/ACL denial, native GET/SET with expiry and DEL, cache key isolation, bounded key/value handling; cold cache, malformed payload handled by representative capability fixture; no side effects on origin failure. |
| Native fault / lifecycle | Design probe 4/4 PASS as recorded above; constructed package must exercise the same native transport semantics and remaining unavailable-at-start, actual Redis restart, queued abort, late write/freshness, partial peer fault and host drain/termination-budget behavior on owned fixtures. Prove no replay, bounded outstanding work and natural subprocess exit; exact production settings checked separately where material. If native guarantee fails, stop and return to designer. No proof by fake timer alone. |
| Dev + Kind | Two isolated worktrees, wrong credentials fail, correct project-scoped endpoint, bounded memory and eviction, authenticated probe, no public exposure/persistence; explicit start/stop and recovery; app startup/readiness unchanged before a consumer exists. Do not modify previous environments. |
| First real consumer (later) | Authorized tenant/revision isolation, wrong/malformed/stale payload rejection, commit then DEL or revision fence, concurrent stale-write race, Redis unavailable and cold load bounded at expected concurrency, valid origin result survives cache and telemetry failure. Non-cache reliability semantics and production sizing separately accepted. |

Owner-run transport probe 4/4 PASS, targeted committed-source census returned; designer inspected version-matched SDK/source and current counterpart runbooks. Source examples remain uncompiled. No real Redis/ACL/TLS/integration, package construction, deployment, provider calls or existing environment mutations performed. Remaining gates: independent packet readiness, exact dependency/advisory receipt and shared-file custody before construction commission; counterpart acknowledgement and exact image/chart before infrastructure commission; native/real Redis and host qualification before activation. Independent defense and owner ratification are now recorded; do not claim qualified implementation or production readiness.

## Evidence and upstream references

- Repository: pinned [cache source](https://github.com/DenisSkulovic/offscreen-rpg/tree/f2cb74638afd9e74da67c32d34fd752f6d958a3c/packages/foundation/cache), [data rules](https://github.com/DenisSkulovic/offscreen-rpg/blob/f2cb74638afd9e74da67c32d34fd752f6d958a3c/.agents/rules/stack-data.md), [persistence contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/f2cb74638afd9e74da67c32d34fd752f6d958a3c/docs/technical/platform/persistence-and-caching.md), [DEV](../../open/development-environments/README.md), [INFRA](../../open/application-deployment/E1.md).
- Official Redis [Node.js client](https://redis.io/docs/latest/develop/clients/nodejs/), [production usage](https://redis.io/docs/latest/develop/clients/nodejs/produsage/), [cache-aside with Node.js](https://redis.io/docs/latest/develop/use-cases/cache-aside/nodejs/), [eviction](https://redis.io/docs/latest/develop/reference/eviction/), [ACL](https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/), [SET](https://redis.io/docs/latest/commands/set/), [release notes](https://redis.io/docs/latest/operate/oss_and_stack/stack-with-enterprise/release-notes/redisce/).
- Version-matched node-redis source: historical [5.8.2 queue](https://github.com/redis/node-redis/blob/redis%405.8.2/packages/client/lib/client/commands-queue.ts), [socket](https://github.com/redis/node-redis/blob/redis%405.8.2/packages/client/lib/client/socket.ts), [client](https://github.com/redis/node-redis/blob/redis%405.8.2/packages/client/lib/client/index.ts); selected [6.4.0 release](https://github.com/redis/node-redis/releases/tag/redis%406.4.0), [socket lifecycle](https://github.com/redis/node-redis/blob/redis%406.4.0/packages/client/lib/client/socket.ts), [client](https://github.com/redis/node-redis/blob/redis%406.4.0/packages/client/lib/client/index.ts), [queue](https://github.com/redis/node-redis/blob/redis%406.4.0/packages/client/lib/client/commands-queue.ts), [command options](https://github.com/redis/node-redis/blob/redis%406.4.0/docs/command-options.md), [package manifest](https://github.com/redis/node-redis/blob/redis%406.4.0/packages/redis/package.json) (Node >=20). Native source plus discriminating probe is stronger evidence than moving latest docs; no claim that upgrade cancels sent writes or solves all network faults.
