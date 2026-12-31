# Data stack conventions | PostgreSQL, Drizzle, migrations, Redis

**Owns:** the repository's conventions for declaring tables, writing queries and transactions, generating migrations and adding a cache; load it when doing any of those. **Does not own:** the layout of SQL text ([SQL](sql.md)), placement ([architecture boundaries](../../rules/architecture-boundaries.md#packages--standard-internal-shape)), the convention tiers ([code quality](../../rules/code-quality.md#convention-tiers)), the native pool, Drizzle client and migration stream, which win over anything here ([database package requirements](../../../packages/foundation/db/REQUIREMENTS.md)), or design-level choices ([data-model-review](../../skills/data-model-review/SKILL.md), [transactional-correctness-review](../../skills/transactional-correctness-review/SKILL.md), [cache-performance-review](../../skills/cache-performance-review/SKILL.md)).

Stack: PostgreSQL, `pg`, and Drizzle 0.x (`drizzle-orm`, `drizzle-kit`); the exact versions are pinned in the [workspace catalog](../../../pnpm-workspace.yaml) and the package manifests. **Drizzle's website defaults to its v1.0 beta docs;** use APIs that exist in the pinned 0.x release (`relations()` for relational queries, not v1 `defineRelations`; global `casing` is not used here, see below).

## Ownership

- **(B)** A capability package owns its tables, queries and transactions (`*.table.ts` and `*.repository.ts`). Apps never declare tables or write SQL. No other package writes a capability's tables; reads across capabilities go through the owner's exported service, or a read-only join the owner documents.
- **(B)** No generic repository (`BaseRepository<T>`, `findById/findAll/save` for every table), no universal transaction/unit-of-work framework, no ORM-entity → domain-model → DTO mapper chain for rows that are already the shape needed. A repository method returns a plain typed row or a named projection, and exists because a service needs it.
- **(B)** The generic types `Db`, `Tx` and `Executor` come from `@offscreen/db`; a package declares no copy and re-exports none.
- **(B)** Queries and writes live in a `*.repository.ts` class of the owning feature, constructed with the native `Db`; the service that carries out the operation opens the transaction and passes `tx` (an `Executor`/`Tx`) as the first parameter ([service structure](../../rules/service-structure.md)). No wrapper around the database client itself.
- **(D)** Organize folders by business responsibility, not by technical layer; the kinds of file sit side by side inside a feature. Share a mutation procedure only when it holds a real shared invariant, such as the order of lock, authorize and receipt; it is then a method of an injected service.

**See before you change.** Read the tables you touch as they are in the running database, with what points to them: `pnpm -s dev:data query '\d <table>'` ([see the database](../../../docs/guides/database.md)).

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

- **(D)** Repository methods are named by meaning and scope: `findStoryForOwner`, `listStoriesForOwner`, `insertStoryRevision`, `reserveUsage`. No `getData`, `fetchAll`, `query1`.
- **(B)** Authorization scope is in the `WHERE` clause (`and(eq(story.id, id), eq(story.ownerId, ownerId))`), not a post-filter in TypeScript.
- **(B)** Lists are bounded: every list query has a `limit` with a server maximum. Pagination is **keyset** on a unique ordered key (`created_at, id`), with an index matching the order; offset only for small admin lists. Ordering is always deterministic (ties broken by `id`).
- **(D)** Select the columns the caller needs (`db.select({ id: story.id, title: story.title })`) for API reads; `select()` of the whole row is fine inside an operation that needs it.
- **(B)** No N+1: load related rows with a join, one `inArray` batch query, or Drizzle relational queries; never a query per row in a loop.
- **(D)** Two first-class query forms, chosen per query by which reads better and is safer: the Drizzle builder (simple CRUD, dynamic filters, anything whose result shape benefits from inferred types and compile-time schema checks) and native SQL through Drizzle's `sql` template executed on the same `db`/`tx` (window functions, recursive CTEs, complex aggregations, `FOR UPDATE SKIP LOCKED`, atomic upserts and other PostgreSQL-specific statements). Native SQL is not a discouraged escape hatch; do not contort a query into builder chains to avoid it, and do not hand-write SQL for a trivial lookup the builder expresses clearly.
- **(B)** Native SQL stays on the Drizzle executor (never a separate `pool.query()`), so it participates in the caller's transaction. Its text follows the [SQL rule](sql.md). Declare the row type at the boundary and validate it with Zod when the shape is not otherwise guaranteed; a type annotation on raw results is not proof. Every native query has a real-PostgreSQL test (see [code quality](../../rules/code-quality.md)).
- **(B)** Parameterized SQL only, in the `sql` template tag; [values, names and fragments](sql.md#values-names-and-fragments) says what may stand in it.
- **(A)** Design indexes from the real queries (filter + order columns), verify with `EXPLAIN (ANALYZE, BUFFERS)` on realistic data before claiming performance; [which queries keep that proof in a test](../../rules/integration-testing.md#the-plan-of-a-query) is the integration testing rule. For material storage and search decisions, apply [production workload and capacity](../../rules/design.md#workload-and-capacity): account for long-lived history, distinct and similar content, hot resources, aggregate growth, index/write/WAL/backup amplification and retrieval cost. Compare authoritative body custody, physical encoding and searchable projections independently where relevant. Native indexing or compression is useful evidence of capability, not proof that retaining and indexing every full historical body is the best total-system choice. Do not add a separate storage or search service without a justified trade-off.

## Transactions and concurrency

- **(B)** The outermost service opens the transaction with `db.transaction(async (tx) => …)` and passes `tx` to the repository methods and services that take part. None of them opens or commits its own. A native savepoint (`tx.transaction`) is the exception where atomicity needs it. No network/provider call inside an open transaction.
- **(D)** Expected business outcomes are typed results ([outcomes](../typescript/typescript.md#outcomes)). When a refusal arises after a provisional write, throw a dedicated exception that carries the outcome so the transaction rolls back, and turn it back into a result at the boundary that opened the transaction.
- **(D)** Number the phases of a transaction whose ordering matters ([narration](../../rules/code-quality.md#design-and-human-readability)).
- **(B)** Concurrent updates are explicit: an optimistic `revision` column checked in the `UPDATE … WHERE revision = $expected` (0 rows → conflict result), or `SELECT … FOR UPDATE` (`.for('update')`) on the row that serializes the decision, or a unique constraint that makes the duplicate fail. State which one in a comment.
- **(B)** Idempotency for retried commands is a unique key in the database (`operation_id`), not an in-memory check. Money/spend uses the existing usage fences ([spending](../../project/spending.md)).
- **(B)** [AUTHZ/ENT dispatch boundary](../../../packages/commerce/usage/REQUIREMENTS.md#required-behavior): mutable spend prerequisites use fresh reads on the same Usage transaction after finance-first and relevant stable owner locks. All affected writers serialize on those anchors (including absent-child predicates); ordinary unrelated domain writes need no finance lock. No root-to-finance upgrade, broad role grants, stale permission or network in the transaction. Prove actual role and writer/lock map at real integration; acknowledged dispatch is the cutoff, settlement survives revocation.
- **(D)** Default isolation (`read committed`); raise it (`{ isolationLevel: 'serializable' }`) only with retry-on-serialization-failure and a reason.

```ts
// publish-revision.service.ts
export class PublishRevisionService {
  constructor(
    private readonly db: Db,
    private readonly stories: StoryRepository,
  ) {}

  async publish(input: PublishRevision): Promise<PublishResult> {
    return this.db.transaction(async (tx) => {
      // 1. Publication is serialized per story by the lock on its row.
      const story = await this.stories.lockForOwner(tx, input);
      const decision = decidePublication(story, input.expectedRevision);
      if (decision.kind !== 'publish') {
        return decision;
      }
      // 2. The revision and the story's head advance in the same transaction.
      await this.stories.insertRevision(tx, input, decision.revision);
      await this.stories.advanceHead(tx, input.storyId, decision.revision);
      return { kind: 'published', revision: decision.revision };
    });
  }
}

// story.repository.ts
async lockForOwner(tx: Tx, { storyId, ownerId }: OwnedStory) {
  const [row] = await tx
    .select({ revision: story.revision })
    .from(story)
    .where(and(eq(story.id, storyId), eq(story.ownerId, ownerId)))
    .for('update');
  return row;
}
```

## Migrations

- **(B)** One application migration stream generated by `drizzle-kit generate` from the package-owned schemas ([migration tool](../../../tools/db-migrations/REQUIREMENTS.md), applied by the [database package](../../../packages/foundation/db/REQUIREMENTS.md)). It is generated with `--name <what it changes>`; SQL written or edited by hand in it has a comment that says why. Generated SQL is reviewed and committed; history is append-only — never edit or delete an applied migration; fix forward.
- **(B)** Production-affecting changes are expand → migrate/backfill → contract across releases: add nullable/defaulted columns, backfill in bounded batches outside the DDL transaction, add a constraint on a large table as `NOT VALID` in one release and `VALIDATE` it in the next, drop only after no running version reads the column. All pending migrations run in [one transaction](../../../packages/foundation/db/REQUIREMENTS.md#required-behavior), so `CREATE INDEX CONCURRENTLY` cannot run in one, and `NOT VALID` with `VALIDATE` in the same release saves nothing. An index that must be built concurrently changes the requirements of `@offscreen/db` first.
- **(D)** Migrations run as a separate release step with the migrator role, never on app startup. `drizzle-kit push` is for throwaway local databases only.
- Depth: [data modeling and migrations](../../knowledge/data-modeling-and-migrations.md).

## Redis and caching

Redis is a **selected foundation** of this stack: it carries cached reads, the shared rate limits and live fan-out, and it is never the authority. When a read is cached, in which layer and how: [caching](../redis/caching.md). The client is [`@offscreen/cache`](../../../packages/foundation/cache/README.md); the server is specified in the [Redis platform](../../../infra/kubernetes/platform/redis/REQUIREMENTS.md).

## References

[PostgreSQL constraints](https://www.postgresql.org/docs/current/ddl-constraints.html) · [PostgreSQL wiki: Don't Do This](https://wiki.postgresql.org/wiki/Don't_Do_This) · [Drizzle PostgreSQL column types](https://orm.drizzle.team/docs/column-types/pg) · [Drizzle transactions](https://orm.drizzle.team/docs/transactions) · [Drizzle cursor pagination](https://orm.drizzle.team/docs/guides/cursor-based-pagination) · [node-redis production usage](https://redis.io/docs/latest/develop/clients/nodejs/produsage/) · [Redis cache-aside](https://redis.io/docs/latest/develop/use-cases/cache-aside/) · [node-redis client pool](https://github.com/redis/node-redis/blob/master/docs/pool.md).
