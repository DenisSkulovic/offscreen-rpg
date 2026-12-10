# Persistence and caching

Source baseline: `06686dbc667791b76fd0b542a3730759048764f4` (2026-12-03). This page records generic storage boundaries, not a game-state schema, Library design or publication protocol. The former game persistence specification is retired.

## Storage ownership

| Capability | Owner | Boundary |
| --- | --- | --- |
| Relational state | [Database](database-infrastructure.md) | PostgreSQL transactions; domain owns meaning and authorization |
| Physical objects | [Object Storage](../../../packages/foundation/object-storage/README.md) | Bounded byte I/O and write-once conditional puts |
| Text encoding | [Text Versioning](../../../packages/foundation/text-versioning/CONTRACT.md) | Pure zstd codec: digest, full and delta frames, chain policy, verified decoding, decode admission |
| Optional acceleration | [Cache](../../../packages/foundation/cache/README.md) | Native Redis config, client and caller deadline |
| Durable execution history | [Temporal infrastructure](temporal-infrastructure.md) | Generic client/Worker custody; Temporal history is execution evidence, not domain truth |

A successful byte upload or workflow completion is not by itself a committed business transition. Consumers must separately design durable references, authorization, idempotency, publication and recovery. No cross-store atomicity, garbage collection, backup/restore or tenant publication design is implied by these foundation packages.

### Object storage boundary

**Accepted renewal target (2026-12-04, OBJ-D01):** owner ratified the bounded [native byte-storage evolution](https://github.com/DenisSkulovic/offscreen-rpg/blob/0f989a3ab5a5e861e7b9f643cb0cc8028d6a0bfc/work/designs/open/object-storage/E1.md) after [independent pass 02](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/object-storage/committee/pass-02.md). The package owns conditional immutable PUT and exact bounded GET; callers own opaque stable keys, logical equality, authorization, publication and unknown-write reconciliation. Composition owns the native AWS SDK client, credentials and lifetime. Explicit key absence is `missing`; a missing bucket, ambiguous response, denied access or failed body is not. A 32 MiB absolute byte cap, caller-selected smaller ceiling, direct destination assembly and a 30-second abort deadline with awaited local settlement protect the byte boundary, not a process-wide memory or wall-clock SLA. A successful conditional acknowledgment or 412 does not establish logical equality or attribution; abort does not prove no remote commit. The filesystem adapter is testing-only at a declared subpath. No runtime provisioning, arbitrary mutable storage API or app activation. See the [package target](../../../packages/foundation/object-storage/README.md#accepted-renewal-target) for exact mechanics and [infrastructure](object-storage-infrastructure.md) for existing custody. The source is implemented; native qualification is separate. G02–G04 and DOC-H02 remain binding; no old objects or resource deletion authorized.

**Current source (OBJ-D01-01):** the accepted renewal is implemented as source and unit-proven provider-free; it is not native-qualified. The runtime export is the two-operation port, `S3ObjectStorage` over a caller-owned SDK client, `ObjectStorageError` and the byte ceiling. The filesystem adapter is a testing-only subpath fixture that trusts its root and is not a hostile-filesystem sandbox. An existing key does not prove equal content or authorized access. Native S3 behavior, actual provider proof and infrastructure (G02, G03, DOC-H02) are NOT RUN. See [infrastructure](object-storage-infrastructure.md).

Text Versioning is a pure codec. It computes the SHA-256 digest of well-formed UTF-8 text, encodes `raw`, `zstd` or `zstd-delta` frames, applies the chain policy and decodes chains with digest verification and bounded concurrent admission. It owns no storage, authorization, SQL table or I/O. Consumers own their content tables: Document Collections stores collection-scoped, write-once delta chains in PostgreSQL ([STOR-INV-1](../../../work/archive/2026-12/other/2026-12-10--domain-capabilities/document-collections/STORAGE-INVESTIGATION.md), WVW-10, on `main`; [requirements](../../../packages/platform/document-collections/README.md#requirements)). Load and recovery qualification (STOR-Q1, STOR-Q4) is NOT RUN. No automatic deletion or erasure policy follows from the codec.

## Redis boundary

**Selected and implemented as source (2026-12-04, CACHE-D01-01):** owner ratified the bounded [native Redis evolution](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/cache/E1-DRAFT.md) at `35c2b38ed7c171ad0f18c607c877555c560a107c`, with [independent defense](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/cache/committee/pass-01.md). Redis is a selected optional foundation. `@offscreen/cache` is one root export over native `redis@6.4.0`: validated optional `REDIS_URL`, one client per consuming process, bounded native queue, a 100 ms caller deadline, process-owned `connect()` and `destroy()`, explicit capped reconnect, no offline queue, and no generic store, strategy, memory tier, bulkhead or breaker. The consuming capability owns inline cache-aside, authorization, complete key/payload identity, expiry and bounded authoritative fallback. PostgreSQL commits first; advisory DEL is not a freshness fence. Exact reads require an authorized immutable revision or bypass; stale-tolerant reads use conservative observation-anchored expiry. No negative caching, stale-on-error or cache authority by default. The source and unit tests exist; this is **not native-qualified**: real Redis, ACL/TLS, outage and drain behavior, Compose/Kind realization and consumer acceptance are NOT RUN and remain gated. No consuming application is activated.

Redis is optional disposable acceleration. Loss, eviction, restart and failover cannot alter permissions, spending, command preconditions, committed state or durable execution. Never use the generic cache as a wallet, business lock, authoritative absence, write-behind store, or sole durable copy. Optional degraded Redis should not fail app readiness merely because acceleration is absent. Native installation and operator custody belong to [Redis infrastructure](redis-native-infrastructure.md), not the cache package. Do not flush shared Redis or touch foreign environments.

## Package ownership and public API

`@offscreen/cache` exports `readRedisConfig`, `createRedisClient`, `withRedisDeadline`, `RedisDeadlineError` and the `RedisClient` type from its root only; see the [package README](../../../packages/foundation/cache/README.md). Composition roots own configuration, lifetime and shutdown; consuming domains own eligibility, identity, authorization, validation and freshness. No implicit ORM caching or generic domain interception.

A miss or bypass is not proof of absence at origin. Cache-aside origin failure remains an error. Cache failure must not discard a valid authoritative result. Validate every returned payload at the consuming boundary and bound bytes (256-byte keys, 64 KiB values) before parsing or writing. Do not use cached values for authoritative post-write verification or conditional-write decisions.

## Identity, consistency and freshness

Keys carry environment, namespace, schema version and the exact identity tuple, including the actual owner/tenant and resource. No credentials, private text or email in keys. Authorization precedes lookup; a key does not confer permission. Version incompatible schemas rather than requiring a global flush.

| Strategy | Rule |
| --- | --- |
| Immutable | Authorized exact identity implies the same verified bytes |
| Versioned | Resolve the authoritative revision first; populate under the actually observed identity |
| Expiring | Bound freshness by source observation, absolute expiry, downward-only jitter |

Every `SET` expires. No TTL renewal or upward jitter, no stale-on-error, no negative caching of transient, forbidden or corrupt results. Deletion is reclamation, not consistency. Mutable or shared cache policy belongs to a concrete consumer and is designed explicitly.

## Connection lifecycle and resilience

The client uses no offline queue, a 256-command queue (a count, not bytes), a 100 ms per-command deadline and capped jittered reconnect. A caller timeout does not prove the command did not run, and a sent write may still execute. The host connects once, checks readiness dynamically, stops admission and drains before `destroy()`. There is no blind replay or retry. Origin protection under sustained saturation is the consumer's responsibility. Report bounded outcome labels (hit, miss, bypass), origin load and degraded duration, never raw keys, IDs, private text or secrets.

## Evidence tiers and limits

Use the foundation READMEs and [verification](verification-programmes.md) for the actual test commands and boundaries. Offline cache and storage unit tests do not establish native Redis, S3 IAM, distributed coalescing, physical connection cleanup, or tenant isolation. Native platform, capacity and production exposure need separately authorized evidence. Hosted Redis needs appropriate authentication, TLS/network isolation, eviction/memory policy and recovery according to measured requirements. No deployment, data mutation or new infrastructure activation is authorized here.

The [pre-reset contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/06686dbc667791b76fd0b542a3730759048764f4/docs/technical/platform/persistence-and-caching.md) retains historical cache receipts and old workload-specific policies. Those workload designs are not current implementation instructions.
