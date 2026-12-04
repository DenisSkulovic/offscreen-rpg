# Persistence and caching

Source baseline: `06686dbc667791b76fd0b542a3730759048764f4` (2026-12-03). This page records generic storage boundaries, not a game-state schema, Library design or publication protocol. The former game persistence specification is retired.

## Storage ownership

| Capability | Owner | Boundary |
| --- | --- | --- |
| Relational state | [Database](database-infrastructure.md) | PostgreSQL transactions; domain owns meaning and authorization |
| Physical objects | [Object Storage](../../../packages/foundation/object-storage/README.md) | Bounded byte I/O and write-once conditional puts |
| Immutable revisions | [Document Versioning](../../../packages/foundation/document-versioning/CONTRACT.md) | Exact logical revision identity, validation, encoding and reconstruction |
| Optional acceleration | [Cache](../../../packages/foundation/cache/README.md) | Typed cache stores, codecs and origin protection |
| Durable execution history | [Temporal Runtime](../../../packages/foundation/temporal-runtime/README.md) | Generic client/Worker custody; Temporal history is execution evidence, not domain truth |

A successful byte upload or workflow completion is not by itself a committed business transition. Consumers must separately design durable references, authorization, idempotency, publication and recovery. No cross-store atomicity, garbage collection, backup/restore or tenant publication design is implied by these foundation packages.

### Object storage boundary

**Accepted renewal target (2026-12-04, OBJ-D01):** owner ratified the bounded [native byte-storage evolution](https://github.com/DenisSkulovic/offscreen-rpg/blob/0f989a3ab5a5e861e7b9f643cb0cc8028d6a0bfc/work/designs/open/object-storage/E1.md) after [independent pass 02](../../../work/designs/open/object-storage/committee/pass-02.md). The package owns conditional immutable PUT and exact bounded GET; callers own opaque stable keys, logical equality, authorization, publication and unknown-write reconciliation. Composition owns the native AWS SDK client, credentials and lifetime. Explicit key absence is `missing`; a missing bucket, ambiguous response, denied access or failed body is not. A 32 MiB absolute byte cap, caller-selected smaller ceiling, direct destination assembly and a 30-second abort deadline with awaited local settlement protect the byte boundary, not a process-wide memory or wall-clock SLA. A successful conditional acknowledgment or 412 does not establish logical equality or attribution; abort does not prove no remote commit. The filesystem adapter becomes testing-only with a declared subpath. No runtime provisioning, arbitrary mutable storage API or app activation. See the [package target](../../../packages/foundation/object-storage/README.md#accepted-renewal-target) for exact mechanics and [infrastructure](object-storage-infrastructure.md) for existing custody. This is selected authority, not implemented or native-qualified. G01–G04 and DOC-H02 remain binding; no old objects or resource deletion authorized.

**Current source (until coordinated cutover):** Object Storage treats keys as opaque bounded relative names; `putIfAbsent` must not overwrite final bytes. An existing key does not prove equal content or authorized access. Reads are bounded and failure is not absence. The local adapter trusts its root and is not a hostile-filesystem sandbox. The S3 adapter requires correct private bucket policy, conditional-write behavior and actual native qualification. See [infrastructure](object-storage-infrastructure.md). The accepted renewal corrects the current missing-bucket classification and body settlement defects. The current public local adapter and provisioning helpers are transitional source facts, not permission to build new consumers on them.

Document Versioning verifies exact immutable logical records, not just physical object hashes. Its package contract owns the encoding/decoding and I/O bounds. It has no authorization, domain head, Library membership or SQL table. A consumer must independently authorize references and decide what revision is visible. The UUID version mismatch with Content Packages is an explicit unresolved ingestion seam; do not silently weaken either validator. Historical native DV-A1–A7 proof is recorded in its README at the original revision, not a current app integration or scale claim. No automatic deletion or erasure policy follows.

## Redis boundary

**Accepted renewal target (2026-12-04, CACHE-D01):** owner ratified the bounded [native Redis evolution](../../../work/designs/open/cache/E1-DRAFT.md) at `35c2b38ed7c171ad0f18c607c877555c560a107c`, with [independent defense](../../../work/designs/open/cache/committee/pass-01.md). Redis is a selected optional foundation. The selected package target is one root export, native `redis@6.4.0`, validated optional `REDIS_URL`, one client per consuming process, bounded native queue and a small caller deadline; process-owned `connect()` and `destroy()`, explicit capped reconnect strategy, no offline queue, no generic store/strategy/L1-L2/bulkhead or breaker. The consuming capability owns inline cache-aside, authorization, complete key/payload identity, expiry and bounded authoritative fallback. PostgreSQL commits first; advisory DEL is not a freshness fence. Exact reads require an authorized immutable revision or bypass; stale-tolerant reads use conservative observation-anchored expiry. No negative caching, stale-on-error or cache authority by default. This is the selected future contract, not implemented or qualified. No consuming application is activated. Compose and dedicated Kind realization and native/consumer acceptance remain gated.

**Current implemented package (until the coordinated cutover):** the legacy store/codec/strategy and lifecycle descriptions below are source facts, not permission to build new consumers on the retired target. The construction Change reconciles these sections and [stack data conventions](../../../.agents/rules/stack-data.md#redis-and-caching) atomically with the source and verifier cutover. Other storage boundaries remain unchanged.

Redis is optional disposable acceleration. Loss, eviction, restart and failover cannot alter permissions, spending, command preconditions, committed state or durable execution. Never use the generic cache as a wallet, business lock, authoritative absence, write-behind store, or sole durable copy. Optional degraded Redis should not fail app readiness merely because acceleration is absent. Native installation and operator custody belong to [Redis infrastructure](redis-native-infrastructure.md), not the cache package. Do not flush shared Redis or touch foreign environments.

## Package ownership and public API

`@offscreen/cache` provides explicit typed byte stores (`./core`, `./memory`, `./redis`), `./codecs` and `./strategies`; the root composes the optional Redis adapter. Memory-only consumers need not load Redis. Composition roots own configuration, lifetime and shutdown; consuming domains own eligibility, identity, authorization, validation and freshness. No implicit ORM caching or generic domain interception.

A store hit contains bytes and absolute expiry. A miss or bypass is not proof of absence at origin; a cached null is distinct from miss. Cache-aside origin failure remains an error. Cache or telemetry failure must not discard a valid authoritative result. Validate every returned payload at the consuming boundary and bound bytes before decoding/writing. Do not use cached values for authoritative post-write verification or conditional-write decisions.

## Identity, consistency and freshness

Use the existing canonical bounded hashed key format with environment, namespace, schema version and exact identity tuple. Include actual owner/tenant and resource identity as required. No credentials, private text or email in keys. Authorization precedes lookup and coalescing; hashes do not confer permission. Version incompatible schemas rather than requiring global flush.

| Strategy | Rule |
| --- | --- |
| Immutable | Authorized exact identity must imply the same verified bytes |
| Versioned | Lookup by preflight identity; populate under actual observed identity, not stale requested identity |
| Expiring | Bound freshness by source observation; current shared expiring population is skipped without a safe revision fence |

No implicit strategy. Preserve absolute expiry across copies and tier promotion; no TTL renewal or upward jitter. No default stale-on-error or negative caching of transient, forbidden or corrupt results. Deletion is reclamation, not consistency. Mutable/shared cache policy belongs to a concrete consumer and must be designed explicitly. Do not preselect story snapshots, Library tries, derived indexes or media caches now.

## Concurrency and origin protection

Single-flight is per process: register leader before dispatch, bound active keys/waiters, detach individual cancelled waiters without cancelling other consumers, and keep underlying capacity until settlement. Invalidation fences late population without prematurely releasing the old generation. Origin bulkhead bounds concurrency, queue and deadline; an outage bypasses cache, not origin protection. No cache retry of arbitrary origin effects. Process-local budgets multiply across replicas. Distributed refresh coordination is not implemented business exclusivity; only design it if measured duplicate work warrants it.

## Connection lifecycle and resilience

The Redis adapter uses bounded startup/reconnect, no offline queue, bounded outstanding commands and circuit breaking. Caller timeout does not prove SDK command settlement: release command slots only on physical settlement or connection destruction. Prevent closed instances from reconnecting; no blind replay. Retain the previously recorded disposal limitation: some adapter disposal failures are absorbed and pending connection attempts are not all awaited; no physical quiescence certification from app cleanup tests. Reassess on the cache owner before relying on that guarantee.

The package owns numerical defaults and configuration validation; inspect source before tuning. Bound per-process memory and serialized payloads. Weighted LRU measures estimated weight, not exact heap. No automatic cache of large private media. Report bounded namespace/tier/outcome labels, hit/miss/bypass, origin load, saturation, eviction and degraded duration, not raw keys, IDs, private text or secrets. Telemetry errors remain harmless.

## Evidence tiers and limits

Use the foundation READMEs and [verification](verification-programmes.md) for the actual test commands and boundaries. Offline injected cache and storage tests do not establish native Redis, S3 IAM, distributed coalescing, physical connection cleanup, or tenant isolation. Native platform, capacity and production exposure need separately authorized evidence. Hosted Redis needs appropriate authentication, TLS/network isolation, eviction/memory policy and recovery according to measured requirements. No deployment, data mutation or new infrastructure activation is authorized here.

The [pre-reset contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/06686dbc667791b76fd0b542a3730759048764f4/docs/technical/platform/persistence-and-caching.md) retains historical cache receipts and old workload-specific policies. Those workload designs are not current implementation instructions.
