# 0007 | PostgreSQL is the one authoritative store, reached through Drizzle and node-postgres, and each package owns its tables

- **Status:** Accepted
- **Date:** 2026-12-10
- **Scope:** Architecture
- **Decided by:** Owner

## Context

Storyhand keeps accounts and sessions, stories and their configuration, versioned documents, Storyteller profiles, provider spending and operator audit. Most of this is relational: memberships, ownership, ordered history, immutable revisions and money. Several changes have to commit together or not at all, such as admitting a writing attempt with its records, or publishing a passage with its documents, edition and draft changes. Narrative text itself is variable in shape.

The store and its access library were first chosen in the [technical architecture of 2026-09-17](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/architecture.md). That page weighed MongoDB against PostgreSQL with JSONB for variable fields, and Prisma against Drizzle, and chose PostgreSQL with Drizzle and reviewed SQL migrations. The first implementation declared every table in one shared database package.

Two later choices shaped the present form. The [package architecture convention of 2026-12-03](https://github.com/DenisSkulovic/offscreen-rpg/blob/914ac379141e6e9ce4c611d44c310740c580af6e/work/undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md) moved table declarations and queries into the package that owns the data. The [database foundation renewal (DB-D01)](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/database-foundation-renewal/E1-DRAFT.md), accepted the same day, replaced a repository-owned managed runtime (its own client leases, queue and transaction wrapper) with one native node-postgres pool per SQL-consuming process and the native Drizzle client. No comparison of other PostgreSQL drivers or query builders was recorded.

## Decision drivers

- **Atomic and durable commits.** Admission, publication and effect commits are atomic with their records, and duplicate deliveries converge to one outcome ([Story Play invariants](../../packages/domain/story-play/REQUIREMENTS.md#invariants)).
- **One owner per kind of data.** A package owns its declarations, writes and transactions; a shared database or foreign key confers no write authority ([ownership and dependency law](../system/platform/database-infrastructure.md#ownership-and-dependency-law), [storage ownership](../system/platform/persistence-and-caching.md#storage-ownership)).
- **Short transactions with database-enforced integrity.** Constraints, row locks and domain-owned idempotency inside short SQL-only transactions ([transaction execution and errors](../system/platform/database-infrastructure.md#transaction-execution-and-errors)).
- **Reviewed, preserved schema history.** Generated migrations are reviewed and kept; incompatible changes go through expand and contract ([schema composition and evolution](../system/platform/database-infrastructure.md#schema-composition-and-evolution)).
- **Exact historical reads.** A past publication reads back exactly as it was ([reading and history](../../packages/domain/story-play/REQUIREMENTS.md#reading-and-history)).
- **Maintainability.** An engineer new to the code can see the SQL that runs, and the locks it takes.

## Considered options

1. **PostgreSQL through Drizzle over node-postgres, with tables declared in the owning package.**
   - Atomic commits: PostgreSQL transactions, constraints and row locks provide them directly.
   - One owner: each package declares and queries its own tables; the database package holds only the connection, client and migration runner.
   - Short transactions: Drizzle's native transaction runs SQL-only callbacks; locks are expressed in the query.
   - Schema history: Drizzle Kit generates SQL from every package's tables into one reviewed migration history.
   - Exact reads: immutable rows with ordinary constraints.
   - Maintainability: queries stay close to SQL. Drizzle is pre-1.0, and defects in its node-postgres transaction handling were found and had to be corrected locally.
2. **PostgreSQL through Prisma.**
   - Atomic commits and exact reads: the same database guarantees.
   - One owner: Prisma generates one client from one schema, which fits a central model better than tables owned by separate packages.
   - Short transactions: interactive transactions exist, but row locks such as `FOR UPDATE` need raw SQL.
   - Schema history: generated migrations, comparable.
   - Maintainability: the 2026-09-17 page judged it viable and noted its developer experience; its query API hides more of the SQL.
3. **A document store (MongoDB) for narrative state.**
   - Atomic commits: multi-document transactions exist, but the data's memberships, money and ordered history are relational.
   - One owner and integrity: references and uniqueness across collections are enforced in application code rather than by constraints.
   - Exact reads and variable text: fits variable narrative shapes well; PostgreSQL JSONB already covers that need.
   - Maintainability: a second data model for little gain. The 2026-09-17 page judged flexible lore no reason to select it.
4. **Keep one shared schema package that declares every table (the initial shape).**
   - Atomic commits, short transactions, exact reads: the same as option 1.
   - One owner: fails. Every domain's tables sit in one package, so ownership of writes is invisible and any package can reach any table.
   - Schema history: simplest to generate, from one place.
   - Maintainability: the shared package grows with every domain and couples them.

## Decision

We will keep all authoritative product data in PostgreSQL, accessed through Drizzle ORM over one node-postgres pool per SQL-consuming process, with each package declaring, writing and opening the transactions for its own tables.

The database foundation package provides the pool, the Drizzle client and the migration runner and declares no domain tables. One migration history is generated from every package's tables and reviewed before it is applied. Other stores hold only derived or transient copies.

## Consequences

- Changes that have to agree commit in one PostgreSQL transaction, with constraints and locks enforcing integrity.
- A change that spans two owners goes through the owning package's transaction-scoped operations, not through its tables. Table ownership is checked in review, because no tool detects a package writing another's table.
- Losing Redis, object storage or Temporal history loses no product truth; restoring PostgreSQL restores the product state.
- PostgreSQL is a single point of failure for every capability. There is no highly available database today.
- Every process pool counts against the server's connection limit, so capacity is admitted across all pools together.
- Drizzle upgrades are checked against the repository's transaction cleanup tests, and the local correction is dropped when upstream behaves the same way.
- Variable narrative content is stored as text, versioned documents or JSONB under relational identity, not as an untyped whole-world document.

## Revisit when

- A measured workload exceeds what one PostgreSQL primary serves within the bounds its requirements state.
- A requirement appears that needs a consistency or access model PostgreSQL does not offer, such as a store spanning regions with independent writes.
- Drizzle stops being maintained, or its node-postgres transaction behavior cannot be made correct without forking it.

## Realized in

- [Information view](../architecture/information.md)
- [Building blocks](../architecture/building-blocks.md)
- [Solution strategy: one owner for each kind of state](../architecture/solution-strategy.md#p4-one-owner-for-each-kind-of-state)
- [Transactions and idempotency](../architecture/concepts/transactions-and-idempotency.md)
- [Ownership and dependency law](../system/platform/database-infrastructure.md#ownership-and-dependency-law)
- [Where domain SQL lives](../../packages/foundation/db/README.md#where-domain-sql-lives)
