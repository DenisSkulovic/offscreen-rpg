# The plan of a query | proof that a query stays fast

**Owns:** how an integration case proves that a query reads through its index. **Does not own:** how a query is written ([SQL](sql.md), [data](stack-data.md)), or what else an integration case may prove ([integration testing](../../rules/integration-testing.md)).

## The plan of a query

A query that has lost its index still answers rightly, and only years of data show it. So the plan of such a query is proven.

**Which queries.** A query of the application that reads, changes or deletes rows of a table that grows with the number of accounts or with what they do, unless it finds at most one row by a whole primary key or unique key. That takes in every list and page, every count and sum, and every read, change or delete by other columns; a plain insert needs no proof. A new or changed query of this kind without its proof is a High finding.

**The proof** is a case of the package that owns the query:

- It runs the package's own code through `planQueries` of the test database, so that the plan is of the statement as it really ran, never of a copy of its SQL.
- It holds rows enough, of the one who asks and of others, that PostgreSQL chooses the index by itself: thousands, then `ANALYZE`, and no planner setting changed.
- For every growing table the plan reads it asserts the table, the index by name, so that the case fails without it, and about as many rows as the answer takes (a page takes one more than it shows).
- Where an index gives the order of a list, it asserts that nothing is sorted.
- It bounds the pages touched, because an index read from end to end can show few rows.

The list of plans also holds what a foreign key or a function ran for the statement, such as the rows that a delete takes along, so a case picks a plan by its statement. Over many loops PostgreSQL gives rounded averages, so a few rows dropped in each loop can go uncounted; the bound on pages still sees them.

A query that must read more rows than it returns, such as a sum, bounds them by what does not grow with use, or says beside itself why it cannot. The [list of stories](../../../packages/domain/stories/test/integration/story-list-plan.integration.ts) is the example, and [reading a plan](../../../docs/guides/database.md) says what the figures mean.
