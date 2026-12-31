# SQL | one layout for every statement

**Owns:** how SQL text is written wherever it stands: in `sql` templates, in table declarations, in tests and in new hand-written migrations. **Does not own:** tables, types, transactions, paging and when to use the query builder ([stack data](stack-data.md)), which class holds a query ([service structure](../../rules/service-structure.md)), or proof that a query is right ([integration testing](../../rules/integration-testing.md)).

Every sentence is binding. The layout is what `sql-formatter` produces for PostgreSQL. **Do not align by hand, and do not invent a nicer layout for one statement.** Someone who has read one statement of this repository can read them all.

**Lint holds** the layout, the case of keywords and types, typed joins, one-letter aliases after `AS`, `NOT IN` with a query, `BETWEEN` and `OFFSET`; the [lint of one file](../../project/PROJECT.md#commands) with `--fix` lays a whole statement out. **Review keeps** `AS` itself, qualified columns, `SELECT *`, the names, comments and whether the query is right.

## Words

- **Keywords are UPPERCASE:** `SELECT`, `FROM`, `AND`, `IS NULL`, `ON CONFLICT`, `ASC`. Names, functions and types are lowercase: `usage_meter`, `coalesce`, `now()`, `uuid`.
- **Every alias has `AS`,** for columns and for tables.
- **Every join says its type:** `INNER JOIN`, `LEFT JOIN`, `CROSS JOIN`. No `RIGHT JOIN`, and no tables joined by a comma.
- **An alias or a CTE name says what its rows are:** `spent`, `latest_version`, `chunk`. Never one letter, never `t1`.
- **With more than one table, every column is qualified.**
- **A column whose name is also one of these keywords stands in double quotes:** `"values"`.

## Layout

- **SQL is written in backticks,** never in quotes and never joined from strings.
- **A whole statement starts on the line after the backtick.** It is never a single line, however short.
- **Each clause keyword stands on its own line,** and its contents are indented by two spaces below it. One column, one condition or one assignment a line.
- **A comma ends its line.** `AND` and `OR` begin theirs.
- **A comment inside SQL is `--` on a line of its own,** and says why.

## Shape

- **A query inside a query is a CTE with a name.** The exceptions are `EXISTS`, a single value and a list of `VALUES`.
- **The columns are named.** `SELECT *` is allowed only from a CTE of the same statement.
- **`NOT EXISTS`, never `NOT IN` with a query:** one `NULL` in the list makes `NOT IN` return nothing.
- **A range of time is `>= start AND < end`,** never `BETWEEN`, which includes both ends.
- **The next page is a comparison of rows:** `(created_at, id) < (${createdAt}, ${id})`. Never `OFFSET`.
- **Above a statement that takes a row lock or an advisory lock, a TypeScript comment says what the lock serializes.**

## Values, names and fragments

- **In SQL text, tables and columns are written by their names.** `${…}` holds a value or a fragment. A statement full of `${table.column}` cannot be read or pasted into `psql`, and PostgreSQL refuses such a column in the list of `UPDATE … SET`. The test on a real database, which every native statement has, finds a wrong name.
- **A fragment is one complete condition or one complete list,** held in a constant or function named for what it means. It brings its own parentheses when it contains `OR`. It may stand on one line.
- **A column is interpolated only into a fragment several queries share,** which takes the column as its parameter. A query that uses such a fragment gives that table no alias.
- **`sql.raw` takes only text that stands in the source,** never a value that came from outside.
- **A statement stays in its repository method.** One composed of fragments is built by a function in a `*-statement.mapper.ts` beside it. There are no `.sql` files outside the migrations.

## Examples

A query with a CTE and a join:

```ts
sql`
  WITH
    spent AS (
      SELECT
        meter_id,
        sum(settled_microusd) AS total
      FROM
        usage_meter_day
      WHERE
        "day" >= ${from}::date
        AND "day" < ${to}::date
      GROUP BY
        meter_id
    )
  SELECT
    meter.id,
    meter.scope_key,
    coalesce(spent.total, 0)::text AS total
  FROM
    usage_meter AS meter
    LEFT JOIN spent ON spent.meter_id = meter.id
  WHERE
    meter.mode = ${mode}
    AND meter.account_id = ${accountId}
  ORDER BY
    meter.scope_key,
    meter.id
  LIMIT
    ${limit}
`;
```

A write that adds to a row that may exist:

```ts
sql`
  INSERT INTO
    usage_meter_day (meter_id, "day", settled_microusd)
  VALUES
    (
      ${meterId},
      ${day}::date,
      ${delta}::bigint
    )
  ON CONFLICT (meter_id, "day") DO UPDATE
  SET
    settled_microusd = usage_meter_day.settled_microusd + excluded.settled_microusd
  RETURNING
    meter_id
`;
```

An update from a list of values:

```ts
sql`
  UPDATE usage_meter_day AS meter_day
  SET
    settled_microusd = meter_day.settled_microusd + delta.settled
  FROM
    (
      VALUES
        ${values}
    ) AS delta (meter_id, settled)
  WHERE
    meter_day.meter_id = delta.meter_id
    AND meter_day."day" = ${day}::date
`;
```

A fragment and the statement that uses it:

```ts
// The platform's own meters have no account.
const payer =
  accountId === null ? sql`account_id IS NULL` : sql`account_id = ${accountId}`;

// Serializes the reservations on the meters of one payer.
sql`
  SELECT
    id
  FROM
    usage_meter
  WHERE
    mode = ${mode}
    AND ${payer}
  FOR UPDATE
`;
```

## Table declarations and migrations

- **The SQL inside a table declaration** (`check(…)`, an index's `.where(…)`, a default) follows the same words and layout. Changing its text, even the case of one letter, makes Drizzle drop the constraint or index and create it again: generate that migration in the same change.
- **An applied migration is never edited or formatted.** Its checksum is in the ledger of every database.

## Review

These are findings: a statement laid out by hand, a name that does not say what its rows are, a table written as `${table}` outside a shared fragment, a lock without its reason, and a condition built from strings. SQL built from input that is not a parameter is Critical.
