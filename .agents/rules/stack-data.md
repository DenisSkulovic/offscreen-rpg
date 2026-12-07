# Data stack conventions | PostgreSQL, Drizzle, migrations, Redis

**Standing:** repository convention, 2026-12-03 ([conventions renewal](../../work/sessions/entries/2026-12-03/repo--engineering-conventions--6b0d3e2a9c4f4e1b8a7d5c3f2e1a9b04.md)). **Load when** declaring tables, writing queries or transactions, generating migrations, or adding a cache. Placement: [architecture boundaries](architecture-boundaries.md#packages--standard-internal-shape). Tiers **B/D/A**: [definitions](code-quality.md#convention-tiers). The ratified [DB-D01 runtime](../../docs/technical/platform/database-infrastructure.md) (one `pg` Pool per SQL process, native Drizzle, package-owned `db/tables.ts`, one application migration stream) wins over anything here. Design-level choices: [data-model-review](../skills/data-model-review/SKILL.md), [transactional-correctness-review](../skills/transactional-correctness-review/SKILL.md), [cache-performance-review](../skills/cache-performance-review/SKILL.md).

Stack: PostgreSQL 18 (some local stacks 17), `pg` 8, `drizzle-orm` 0.45 and `drizzle-kit` 0.31. **Drizzle's website now defaults to v1.0 beta docs;** use APIs that exist in 0.45 (`relations()` for relational queries, not v1 `defineRelations`; global `casing` is not used here, see below).

## Ownership

- **(B)** A capability package owns its tables, queries and transactions (`src/db/tables.ts` → `src/db/tables/` when large; `src/db/queries.ts` or queries beside the operation). Apps never declare tables or write SQL. No other package writes a capability's tables; reads across capabilities go through the owner's exported function, or a read-only join the owner documents.
- **(B)** No generic repository (`BaseRepository<T>`, `findById/findAll/save` for every table), no universal transaction/unit-of-work framework, no ORM-entity → domain-model → DTO mapper chain for rows that are already the shape needed. A query function returns a plain typed row or a named projection.
- **(B)** The generic types `Db`, `Tx` and `Executor` come from `@offscreen/db`; a package declares no copy and re-exports none. `@offscreen/usage` still has its own `Db`/`Tx` aliases; replace them when a Change next owns that package.
- **(D)** A business operation is a plain typed function that receives the native `Db`, or an `Executor`/`Tx` when it runs on the caller's connection. No service class or database wrapper around it.
- **(D)** Organize files by business responsibility, not by technical layer: [Storyteller profiles](../../packages/domain/storyteller/src/profiles) separates creation, revisions, members and availability. Extract a shared mutation procedure only when it holds a real shared invariant, such as the lock, authorize, receipt order in [`mutation.ts`](../../packages/domain/storyteller/src/profiles/mutation.ts).

## Naming (D)

Follow the PostgreSQL wiki's [Don't Do This](https://wiki.postgresql.org/wiki/Don't_Do_This) and the conventions already in the schema (Better Auth's generated tables, existing usage tables):

| Thing                 | Convention                                                    | Example                                                                                                               |
| --------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Table                 | `snake_case`, **singular** noun                               | `story`, `story_revision`, `usage_reservation`                                                                        |
| Column                | `snake_case`; FK is `<referenced_singular>_id`                | `owner_id`, `story_id`, `created_at`                                                                                  |
| Drizzle identifiers   | camelCase export and keys with **explicit** snake_case names  | `export const storyRevision = pgTable('story_revision', { storyId: uuid('story_id') … })`                             |
| Booleans              | predicate                                                     | `is_archived`, `email_verified`                                                                                       |
| Timestamps            | past-participle `_at`                                         | `created_at`, `published_at`, `expires_at`                                                                            |
| Constraints / indexes | PostgreSQL's own suffixes, named explicitly when hand-written | `story_pkey`, `story_owner_id_fkey`, `story_slug_key` (unique), `story_status_check`, `story_owner_id_created_at_idx` |

Explicit column names (rather than Drizzle's `casing` option) keep declarations greppable from SQL and match generated auth tables; do not mix both styles in one package.

## Types and constraints

- **(D)** IDs: `uuid` primary keys (`uuid('id').primaryKey().defaultRandom()`) for entities that cross the API; application-generated IDs are fine when the caller needs the ID before insert (idempotent `PUT`). `bigint`/`integer` `generatedAlwaysAsIdentity()` for internal append-only rows. Never `serial`. Tables generated by Better Auth keep its `text` IDs.
- **(B)** Timestamps are `timestamp('…', { withTimezone: true })` (`timestamptz`), stored in UTC; `created_at` defaults to `now()`; `updated_at` is set by the writing operation. No `timestamp` without time zone in new columns (the current Better Auth migration is existing debt).
- **(B)** Money and exact quantities: integer minor units (`bigint`) or `numeric(p, s)`; never `real`/`double precision`, never the `money` type. Text is `text` with a `CHECK` for real length limits, not `varchar(n)`/`char(n)`.
- **(D)** Enumerated states: `text` + `CHECK (status IN (…))` or a `pgEnum` when the set is stable; the TypeScript type is the matching union.
- **(B)** Invariants the database can enforce are enforced there: `NOT NULL`, foreign keys (`onDelete: 'restrict'` by default; `cascade` only for owned child rows), `UNIQUE` (including partial unique indexes for "one active per owner"), `CHECK`. Index every foreign key column that is filtered or joined (PostgreSQL does not index referencing columns automatically).
- **(D)** `jsonb` only for genuinely document-shaped or opaque payloads, validated with Zod on read and write; anything filtered, joined, constrained or updated independently is a column.

## Queries

- **(D)** Query functions are named by meaning and scope: `findStoryForOwner`, `listStoriesForOwner`, `insertStoryRevision`, `reserveUsage`. No `getData`, `fetchAll`, `query1`.
- **(B)** Authorization scope is in the `WHERE` clause (`and(eq(story.id, id), eq(story.ownerId, ownerId))`), not a post-filter in TypeScript.
- **(B)** Lists are bounded: every list query has a `limit` with a server maximum. Pagination is **keyset** on a unique ordered key (`created_at, id`), with an index matching the order; offset only for small admin lists. Ordering is always deterministic (ties broken by `id`).
- **(D)** Select the columns the caller needs (`db.select({ id: story.id, title: story.title })`) for API reads; `select()` of the whole row is fine inside an operation that needs it.
- **(B)** No N+1: load related rows with a join, one `inArray` batch query, or Drizzle relational queries; never a query per row in a loop.
- **(D)** Two first-class query forms, chosen per query by which reads better and is safer: the Drizzle builder (simple CRUD, dynamic filters, anything whose result shape benefits from inferred types and compile-time schema checks) and native SQL through Drizzle's `sql` template executed on the same `db`/`tx` (window functions, recursive CTEs, complex aggregations, `FOR UPDATE SKIP LOCKED`, atomic upserts and other PostgreSQL-specific statements). Native SQL is not a discouraged escape hatch; do not contort a query into builder chains to avoid it, and do not hand-write SQL for a trivial lookup the builder expresses clearly.
- **(B)** Native SQL stays on the Drizzle executor (never a separate `pool.query()`), so it participates in the caller's transaction. Reference declared tables and columns (`${story.id}`, `${story}`) rather than hardcoded names where practical so renames surface at compile time. Declare the row type at the boundary and validate it with Zod when the shape is not otherwise guaranteed; a type annotation on raw results is not proof. Every native query has a real-PostgreSQL test (see [code quality](code-quality.md)).
- **(B)** Parameterized SQL only. Raw SQL uses the `sql` template tag; never string concatenation with input (`sql.raw` only for fixed, non-input fragments).
- **(A)** Design indexes from the real queries (filter + order columns), verify with `EXPLAIN (ANALYZE, BUFFERS)` on realistic data before claiming performance. For material storage and search decisions, apply [production workload and capacity](target-driven-renewal.md#production-workload-and-capacity): account for long-lived history, distinct and similar content, hot resources, aggregate growth, index/write/WAL/backup amplification and retrieval cost. Compare authoritative body custody, physical encoding and searchable projections independently where relevant. Native indexing or compression is useful evidence of capability, not proof that retaining and indexing every full historical body is the best total-system choice. Do not add a separate storage or search service without a justified trade-off.

## Transactions and concurrency

- **(B)** The business operation owns the transaction: it calls `db.transaction(async (tx) => …)` and passes `tx` to the query functions it composes (query functions take the executor as their first parameter). Helpers never open or commit their own transaction inside someone else's. A native savepoint (`tx.transaction`) is the exception where atomicity needs it, as in [`createStoryInTransaction`](../../packages/domain/stories/src/stories/create-story.ts). No network/provider call inside an open transaction.
- **(D)** Expected business outcomes are typed results ([errors](code-quality.md#typescript-conventions)). When a refusal arises after a provisional write, throw a dedicated exception that carries the outcome so the transaction rolls back, and turn it back into a result at the boundary that opened the transaction.
- **(D)** Number the phases of a transaction whose ordering matters ([narration](code-quality.md#scan-first-narration-for-ai-authored-algorithms)). References: [explicit Drizzle queries](../../packages/domain/stories/src/stories/locks.ts), [a business-owned transaction](../../packages/platform/document-collections/src/collections/create-collection.ts).
- **(B)** Concurrent updates are explicit: an optimistic `revision` column checked in the `UPDATE … WHERE revision = $expected` (0 rows → conflict result), or `SELECT … FOR UPDATE` (`.for('update')`) on the row that serializes the decision, or a unique constraint that makes the duplicate fail. State which one in a comment.
- **(B)** Idempotency for retried commands is a unique key in the database (`operation_id`), not an in-memory check. Money/spend uses the existing usage fences ([spending](spending.md)).
- **(B)** [AUTHZ/ENT dispatch boundary](../../docs/technical/platform/spending-and-entitlements.md#selected-authority-and-dispatch-boundary): mutable spend prerequisites use fresh reads on the same Usage transaction after finance-first and relevant stable owner locks. All affected writers serialize on those anchors (including absent-child predicates); ordinary unrelated domain writes need no finance lock. No root-to-finance upgrade, broad role grants, stale permission or network in the transaction. Prove actual role and writer/lock map at real integration; acknowledged dispatch is the cutoff, settlement survives revocation.
- **(D)** Default isolation (`read committed`); raise it (`{ isolationLevel: 'serializable' }`) only with retry-on-serialization-failure and a reason.

```ts
export async function publishRevision(
  db: Db,
  input: PublishRevision,
): Promise<PublishResult> {
  return db.transaction(async (tx) => {
    // 1. Lock the story row: publication is serialized per story.
    const [current] = await tx
      .select({ revision: story.revision })
      .from(story)
      .where(and(eq(story.id, input.storyId), eq(story.ownerId, input.ownerId)))
      .for('update');
    if (!current) return { kind: 'not-found' } as const;
    if (current.revision !== input.expectedRevision)
      return { kind: 'conflict', current: current.revision } as const;

    // 2. Write the revision and advance the head in the same transaction.
    await insertStoryRevision(tx, input);
    await tx
      .update(story)
      .set({ revision: current.revision + 1, updatedAt: new Date() })
      .where(eq(story.id, input.storyId));
    return { kind: 'published', revision: current.revision + 1 } as const;
  });
}
```

## Migrations

- **(B)** One application migration stream generated by `drizzle-kit generate` from the package-owned schemas (DB-D01, `tools/db-migrations`). Generated SQL is reviewed and committed; history is append-only — never edit or delete an applied migration; fix forward.
- **(B)** Production-affecting changes are expand → migrate/backfill → contract across releases: add nullable/defaulted columns, backfill in bounded batches outside the DDL transaction, add `NOT NULL`/constraints with `NOT VALID` + `VALIDATE` where large, create big indexes `CONCURRENTLY`, drop only after no running version reads the column.
- **(D)** Migrations run as a separate release step with the migrator role, never on app startup. `drizzle-kit push` is for throwaway local databases only.
- Depth: [data modeling and migrations](../knowledge/data-modeling-and-migrations.md).

## Redis and caching

**Standing (owner direction 2026-12-03):** Redis is a **selected foundation** of this stack: it protects PostgreSQL from repeated hot reads and will serve rate limiting and live fan-out. `@offscreen/cache` is the native thin integration (config, client, caller deadline); Redis infrastructure realization remains separate.

- **(B)** Cache deliberately, not by reflex: cache a read because it is hot, expensive or must shield PostgreSQL from load, and say which. Fix an obviously bad query or missing index rather than hiding it behind a cache. Redis is never the authority for permissions, money, command preconditions, locks guarding business invariants or the only copy of data ([persistence and caching](../../docs/technical/platform/persistence-and-caching.md#redis-boundary)).
- **(D) Client:** the official `redis` (node-redis) package through `@offscreen/cache`: one client per process, created disconnected by the composition root, `connect()`ed once with a rejection handler and always with an `error` listener (an unhandled error event crashes the process). Fixed settings: `disableOfflineQueue: true`, bounded command queue, a short per-command deadline and explicit capped, jittered reconnect backoff (not the SDK default). Check `isReady` dynamically; on shutdown stop admission, drain, then `destroy()`. The client is passed to packages as a parameter. `createClientPool` only for blocking commands or `WATCH` transactions.
- **(D) Pattern:** **cache-aside**, written inline in the owning capability: read key → on hit, Zod-parse the value (a parse failure is a miss) → on miss, load from PostgreSQL, `SET key value EX ttl`. On write: commit to PostgreSQL first, then `DEL` the key. No write-through/write-behind, no negative caching or stale-on-error by default, no generic `cached(fn)` strategy framework.
- **(B) Failure:** Redis errors and timeouts are a cache miss, logged once and counted; the request continues against PostgreSQL. Readiness never fails because an optional cache is down.
- **(B) Keys:** `<capability>:<entity>:v<schemaVersion>:<id>[:<variant>]`, e.g. `library:document:v1:3f2a…`. Any per-user value includes the owner/tenant in the key, and authorization happens **before** the cache lookup. No secrets, emails or free text in keys. Bump `v<n>` instead of flushing when the cached shape changes.
- **(B) Bounds:** every key has a TTL (downward-only jitter for bulk-populated keys so expiry never exceeds the observation bound); values are bounded in size; no `KEYS`, no unbounded `SMEMBERS`/`HGETALL`/`LRANGE 0 -1` on growing collections — use `SCAN` with `COUNT` or bounded ranges. Assume eviction can drop any key at any time.
- **(A) Races:** cache-aside can repopulate stale data (reader loads old row, writer commits and deletes, reader then sets old value). The observation-anchored TTL bounds that staleness; when it is unacceptable, resolve the authorized immutable revision for exact reads, or bypass the cache. A compare-to-self freshness fence is not a fix. Use single-flight (a short `SET NX PX` lock or in-process promise de-duplication) only for a measured stampede on an expensive key.
- **(A)** In-process caches (`lru-cache` or a `Map` with a size bound) are fine for immutable per-process data and need no Redis.

## References

[PostgreSQL constraints](https://www.postgresql.org/docs/current/ddl-constraints.html) · [PostgreSQL wiki: Don't Do This](https://wiki.postgresql.org/wiki/Don't_Do_This) · [Drizzle PostgreSQL column types](https://orm.drizzle.team/docs/column-types/pg) · [Drizzle transactions](https://orm.drizzle.team/docs/transactions) · [Drizzle cursor pagination](https://orm.drizzle.team/docs/guides/cursor-based-pagination) · [node-redis production usage](https://redis.io/docs/latest/develop/clients/nodejs/produsage/) · [Redis cache-aside](https://redis.io/docs/latest/develop/use-cases/cache-aside/) · [node-redis client pool](https://github.com/redis/node-redis/blob/master/docs/pool.md).
