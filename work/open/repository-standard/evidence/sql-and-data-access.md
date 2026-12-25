# SQL and data access

**Dated:** 2026-12-25, read on `3d68490bfb`. Study only; no repository file but this one changed.

**Verdict.** The data access is sound: parameterized SQL, owned tables, keyset paging, no float money, bounded timeouts. What is missing is a written style and a tool that holds it: 267 of 348 SQL texts found use lower-case keywords or pack several clauses on a line. Adopt one style, the one `sql-formatter` produces (keywords UPPERCASE, clause keyword on its own line, contents indented, trailing commas, no "river" alignment), and enforce it with `eslint-plugin-sql` plus three lint selectors, with no custom program. Of the tools tried on our statements, two silently changed the meaning of one, one silently did nothing, and this route kept every token. Table declarations (`*.table.ts`) must be left alone for now: upper-casing a `CHECK` there makes Drizzle generate a migration. Two current rules are wrong or unworkable: `CREATE INDEX CONCURRENTLY` cannot run under our migration runner, and `${table.column}` references cannot be used in an `UPDATE ... SET` list.

"FACT" was read at a linked source or path, or produced by an experiment. "JUDGMENT" is mine. Experiments ran in a scratch directory on copies of our files; no database, Docker or test suite ran.

## 1. Findings, by value

### 1. One style, chosen so a tool can produce it

**What guides say.**

| Point           | [sqlstyle.guide](https://www.sqlstyle.guide/) | [Mozilla](https://docs.telemetry.mozilla.org/concepts/sql_style.html) | [dbt](https://docs.getdbt.com/best-practices/how-we-style/2-how-we-style-our-sql) |
| --------------- | --------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Keywords        | UPPER                                         | UPPER                                                                 | lower                                                                             |
| Layout          | "river" (keywords right-aligned)              | left-aligned, clause keyword on own line                              | left-aligned, 4 spaces                                                            |
| Commas          | after the item                                | end of line                                                           | trailing                                                                          |
| `AS`, join type | `AS` always                                   | `AS` and join type always                                             | `AS` and join type always                                                         |

- FACT: the PostgreSQL manual says ["a convention often used is to write key words in upper case and names in lower case"](https://www.postgresql.org/docs/current/sql-syntax-lexical.html), and unquoted names are folded to lower case, so changing keyword case cannot change meaning. Strings and quoted names are what a tool must not touch.
- JUDGMENT: **UPPER** (owner's wish, PostgreSQL, two of three guides); it also separates SQL from the TypeScript around it. **Left-aligned**, not river: a river is aligned by hand, and `${...}` holes of different lengths break it. **Trailing commas**, as in our TypeScript. **2 spaces**, as in our TypeScript. **`AS` and the join type written out** (`INNER JOIN`, `LEFT JOIN`). Function and type names lower-case (`count`, `uuid`, `timestamptz`): they are names, not keywords.
- Before (`packages/commerce/usage/src/allowance/meters/meter.repository.ts`):

```sql
select id::text, account_id::text, scope_key, settled_microusd::text as settled, held_microusd::text as held
from usage_meter
where mode = ${mode} and (account_id is null or account_id = ${accountId})
```

After (actual tool output):

```sql
SELECT
  id::text,
  account_id::text,
  scope_key,
  settled_microusd::text AS settled,
  held_microusd::text AS held
FROM
  usage_meter
WHERE
  mode = ${mode}
  AND (
    account_id IS NULL
    OR account_id = ${accountId}
  )
```

- Cost: this is long. SQL files grow (one repository went from 234 to 325 lines with the recommended settings). Check the file-size allowance of `pnpm check:structure` during conversion.

### 2. Enforcement: what each candidate did to our code

Inputs: `meter.repository.ts`, `stored-text.repository.ts`, `search-statement.mapper.ts`, `grep-page.mapper.ts`, then all 97 files that hold SQL. Versions: sql-formatter 15.10.1, prettier 3.9.7, prettier-plugin-embed 0.8.2, prettier-plugin-sql 0.20.0, prettier-plugin-sql-cst 0.27.0, eslint-plugin-sql 3.4.1, SQLFluff 4.6.1, libpg-query 18.3.0, Squawk 2.77.0.

| Candidate                                                           | What happened on our statements                                                                                                                                                                                                                                | Verdict                  |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `prettier-plugin-embed` + `prettier-plugin-sql`                     | Formats everything, but **changed a string**: `E'\n'` in `search-statement.mapper.ts` became a real newline plus four spaces, so `lines_before` would be counted wrongly. Exploded every fragment                                                              | Reject                   |
| `prettier-plugin-embed` + `prettier-plugin-sql-cst`                 | Nicest layout, but cannot parse fragments (tuples, predicates): `meter.repository.ts` and `grep-page.mapper.ts` stayed **unformatted** while `--check` reported success. Adds `;`                                                                              | Reject                   |
| SQLFluff (`placeholder` templater)                                  | All rules: **broke SQL**, `COLLATE "C"` became `COLLATE h."C"`, and join conditions were reordered. Layout and capitals only: no damage seen, but `UPDATE ... FROM (VALUES ${values}) AS v` cannot be parsed. Needs Python and text extraction from TypeScript | Reject                   |
| SafeQL (`@ts-safeql`)                                               | Not run: needs a database or a migrations-built one, and [its guides](https://safeql.dev/guide/getting-started.html) list Kysely, pg, Postgres.js, Prisma and others, not Drizzle. It type-checks, it does not format                                          | Not adopted              |
| libpg-query                                                         | 8 of 18 extracted statements fail to parse, those with `${...}` in a table or fragment position                                                                                                                                                                | No use as a checker here |
| `eslint-plugin-sql` `sql/format` (runs sql-formatter inside ESLint) | **No token or string changed** in 97 files; no format errors left after `--fix`; Prettier run afterwards did not undo it; `E'\n'` kept                                                                                                                         | **Adopt**                |
| `sql/no-unsafe-query`                                               | 164 hits, on SQL written without a tag                                                                                                                                                                                                                         | Not as configured        |
| Squawk, on all 47 migrations                                        | 440 findings in 46 files; see finding 6                                                                                                                                                                                                                        | Optional, new files only |

**The recommended configuration** (one new development dependency, `eslint-plugin-sql`):

```js
'sql/format': ['error',
  { ignoreInline: true, ignoreTagless: false },
  { language: 'postgresql', keywordCase: 'upper', dataTypeCase: 'lower', functionCase: 'lower' }],
```

plus three `no-restricted-syntax` selectors, registered under their own name as `eslint.config.mjs` already does for `offscreen-web/restricted-syntax`, so no later block replaces them:

1. a lower-case keyword (`select`, `from`, `where`, `and`, ...) in the text of a `sql` template: covers fragments, which the formatter skips;
2. a `sql` template that starts with `SELECT|INSERT|UPDATE|DELETE|WITH` and has no line break: a whole statement is never one line;
3. a quoted-string SQL argument to `.query(...)`: SQL is written in backticks, so the formatter sees it.

Selectors 1 and 2 were run; selector 3 was not.

**Limits of the tool, stated so nobody is surprised:**

- It treats a few column names as keywords: `day` became `DAY` (9 places) and once `url`. Harmless to PostgreSQL; write `"day"` and it is left alone.
- `AND` under a `JOIN` sits level with the `JOIN`, not indented under `ON`.
- It keeps the author's starting indentation, and does not re-indent code inside `${...}`.
- One-line fragments stay as written (only their keyword case is checked). This is wanted: formatting them put `sql`, `` on three lines.
- Line width is not enforced.
- **Review keeps:** `AS`, join type, alias and CTE names, comments, `SELECT *`, whether the query is right.

JUDGMENT: if the wart list proves annoying, the next step is a rule of about 100 lines calling `sql-formatter`'s `formatDialect` (tried: removing `DAY` from the dialect's keyword list works). Not now: the repository prefers a dependency to its own tooling.

### 3. `sql` templates: plain names, or `${table.column}`

- FACT: Drizzle's [sql docs](https://orm.drizzle.team/docs/sql) turn interpolated tables and columns into quoted identifiers, and `sql<T>` is only a type claim with no runtime mapping. With 0.45.2, `UPDATE ${t} SET ${t.mode} = ...` rendered as `SET "usage_meter"."mode" = $1`, which PostgreSQL rejects (a `SET` column cannot be qualified).
- FACT (ours): the rule says reference declared tables "where practical". `usage` and `text-versioning` mostly write plain names; `document-collections` writes references. In `search-statement.mapper.ts` the content search has over 30 holes in about 45 lines.

```ts
// before
join ${collectionSearchChunk} on ${collectionSearchChunk.collectionId} = ${cdv.collectionId} and ${collectionSearchChunk.textId} = ${cdv.bodyTextId}
// after
INNER JOIN collection_search_chunk AS chunk
  ON chunk.collection_id = version.collection_id
  AND chunk.text_id = version.body_text_id
```

- JUDGMENT: **write plain names in hand-written SQL; `${}` holds values and fragments.** It reads like SQL, can be pasted into `psql`, and the formatter sees real words. What we lose is the compile error on a column rename. The builder keeps that for ordinary queries, and every native statement already must have a real-PostgreSQL test, which fails on a wrong name. A reference stays only where a shared fragment takes a column (`maskedOut(column, ids)`); that fragment then needs the query to use the table's real name, not an alias. This reverses a current sentence, so the owner should see it.
- **Builder or SQL:** keep the current rule (builder for simple reads and writes; SQL for CTEs, window functions, upserts, locking and aggregates). Counts in `packages/*/src` outside specs: 176 builder selects, 72 inserts, 76 updates; 51 `.execute(` calls. Whole statements written through `sql<T>` inside builder calls (`grep-page.mapper.ts` window clauses) are fragments.
- **Where long SQL lives:** inline in the repository method. A statement composed from parts goes in a `*-statement.mapper.ts` beside it, as `search-statement.mapper.ts` does. **No `.sql` files:** they need a loader or code generator, lose `tx` typing and cannot compose.
- **Alternatives:** Kysely has a typed builder that SafeQL can check, and pgTyped generates types from `.sql` files against a live database (both from general knowledge for pgTyped, not re-read). Neither fixes anything we lack; keep Drizzle.
- **Fragments:** a fragment is one complete condition or list, has a name that says what it means, and brings its own parentheses if it contains `OR`. Join with `sql.join`. `sql.raw` only for fixed text from a constant list (20 uses in source outside specs, mostly in table checks; not audited one by one).
- **Typed results:** `execute<Row>` is unchecked (24 uses). Keep: name the columns in the statement to match the type, read `bigint` money as `text` then `BigInt` (as `MeterRepository` does), and let the real-PostgreSQL test prove the shape.

### 4. Table declarations must not be reformatted casually

- FACT: in a two-file scratch schema, changing only keyword case inside `check()` and an index `.where()` made drizzle-kit 0.31.10 generate `DROP CONSTRAINT` + `ADD CONSTRAINT` and `DROP INDEX` + `CREATE INDEX`.
- FACT (ours): 20 `*.table.ts` files hold lower-case SQL; the latest snapshot has 162 check constraints. `tools/db-migrations` `check:schema` would fail.
- JUDGMENT: exclude `*.table.ts` from the SQL lint rules, and never format applied migrations (DB-33; their content hash is in each ledger). The alternative is one deliberate migration that re-adds every check and partial index. **Owner decision** (it locks and rescans tables; cheap now, not later).

### 5. Migration rules that do not match the runner

- FACT: all pending migrations apply in **one transaction** (`DB-19`; Drizzle's `migrate`). [`CREATE INDEX CONCURRENTLY` cannot run inside a transaction](https://www.postgresql.org/docs/current/sql-createindex.html). `stack-data.md` says to create big indexes `CONCURRENTLY`. It cannot be done today.
- JUDGMENT: for the same reason, `NOT VALID` followed by `VALIDATE` in one run keeps the first statement's lock until commit; the two steps belong to two releases.
- FACT: the runner already sets `lock_timeout` 2 s (`target-database.repository.ts:6`) and `statement_timeout` 60 s (`migrator.client.ts:8`).
- FACT: 0 `CONCURRENTLY`, 0 `NOT VALID`, 0 `COMMENT ON` in 47 migrations. 9 carry random generator names (`0008_lying_union_jack` ...). Several are edited or wholly hand-written (`0044`, `0046`), with good explaining comments; the rule only says "generated".
- Change: fix the two sentences; require `--name`; allow hand-written SQL with a comment saying why. A real need for `CONCURRENTLY` is a change to `@offscreen/db`'s requirements, not a workaround.

### 6. Squawk

- FACT: top findings: `prefer-bigint-over-int` 80, `constraint-missing-not-valid` 67, `ban-drop-constraint` 52, `require-lock-timeout` 46, `require-statement-timeout` 46. It reads files one by one and cannot know the runner sets timeouts.
- JUDGMENT: useful before the first deployment with real data, noise until then. If adopted, lint only files added after `0046`, and exclude the two timeout rules, the two concurrent-index rules and the prefer-bigint rules.

## 2. Other conventions

| Topic                      | Industry                                                                                                        | Our rule                       | Our code (command)                                                                                                                                                    | Change                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Method names               | verbs with a fixed meaning                                                                                      | by meaning and scope           | `git grep -hoE "^  (private )?async \w+" '*.repository.ts'`: find 96, insert 38, list 23, mark 18, lock 17, save 14, read 14                                          | Fix meanings (rule text). `read`/`find` overlap                                                            |
| `SELECT *`                 | named columns; dbt allows `*` from a final CTE                                                                  | columns for API reads          | `git grep -niE 'select \*' '*.ts'`: 53, mostly tests; source: `login-rights.repository.ts`, `from h` in search. `.select()` whole row: 58                             | No `*` from a table in source SQL; `*` from a CTE of the same statement is fine                            |
| Lock comments              | not standard                                                                                                    | "state which one in a comment" | 11 lock sites in source; 6 have a comment within 14 lines (rough script)                                                                                              | Comment above each lock: what it serializes                                                                |
| Keyset paging              | [seek, never `OFFSET`](https://use-the-index-luke.com/no-offset)                                                | keyset, index matching         | `git grep -nE "\.offset\("`: none; row comparison `(a, b) < (x, y)` in `story.repository.ts`                                                                          | Name the row-comparison form                                                                               |
| Time, money                | [`timestamptz`, not `money`](https://wiki.postgresql.org/wiki/Don%27t_Do_This); half-open ranges, not `BETWEEN` | same, no `BETWEEN` rule        | No float money. `timestamp` without zone only in `authn/src/db/auth.table.ts` (known debt)                                                                            | Add `>= start AND < end`                                                                                   |
| `NOT IN`                   | [use `NOT EXISTS`](https://wiki.postgresql.org/wiki/Don%27t_Do_This)                                            | none                           | 0 in SQL; `notInArray` 2                                                                                                                                              | Add                                                                                                        |
| `jsonb`                    | document-shaped only                                                                                            | same, Zod both ways            | 11 columns (`git grep "jsonb(" '*.table.ts'`); validation not audited                                                                                                 | None                                                                                                       |
| Constraint and index names | explicit, PostgreSQL suffixes                                                                                   | named when hand-written        | snapshot script: 15 of 75 foreign keys end `_fk`, 14 of 36 unique `_unique`, 3 of 44 indexes odd (Drizzle and Better Auth defaults)                                   | Require explicit names for new ones (`foreignKey({ name })`); renaming old ones needs a migration          |
| `COMMENT ON`               | used by some teams; no common standard                                                                          | none                           | 0                                                                                                                                                                     | Do not require. The doc comment on the table declaration owns the meaning                                  |
| Timeouts                   | bound every statement and idle transaction                                                                      | owned by `@offscreen/db`       | statement 10 s, idle 10 s (`database-config.schema.ts`); local overrides via `set_config(..., true)` in grep, search, finance lock. No general runtime `lock_timeout` | State that overrides are local to the transaction. A runtime `lock_timeout` is a `db` requirement question |
| `EXPLAIN`                  | evidence for performance claims                                                                                 | verify before claiming         | 1 mention in integration files                                                                                                                                        | A new index or speed claim records the plan in the issue                                                   |
| Test SQL                   | same style as source                                                                                            | none                           | 202 `.query()` texts, 124 lower-case                                                                                                                                  | Same rules; backticks                                                                                      |

## 3. Proposed rule text

For `.agents/rules/stack-data.md`, a new section "SQL style" and edits to "Queries" and "Migrations".

- **(B)** Keywords are UPPERCASE. Names, functions and types are lowercase.
- **(B)** SQL is written in backticks. `eslint --fix` lays it out; do not hand-align it.
- **(B)** A whole statement starts on the line after the backtick. Each clause keyword has its own line; its contents are indented two spaces; commas end lines.
- **(B)** A fragment may be one line. It is one complete condition or list, and has its own parentheses if it contains `OR`.
- **(B)** Write `AS` for every alias and the type of every join (`INNER JOIN`, `LEFT JOIN`, `CROSS JOIN`). No `RIGHT JOIN`, no comma joins.
- **(B)** A CTE name says what its rows are. No one-letter CTE names. More than one table: qualify every column.
- **(B)** Nest a query only for `EXISTS` or one scalar value; otherwise name it in a CTE.
- **(B)** In SQL text write table and column names; `${}` holds values and fragments. Interpolate a column only to pass it to a shared fragment. A column the formatter upper-cases is written in double quotes.
- **(B)** No `SELECT *` from a table in source. No `NOT IN` with a subquery. Time ranges are `>= start AND < end`.
- **(B)** A comment inside SQL is `--` on its own line and says why.
- **(B)** `find*` returns one row or `undefined`; `list*` an array with a limit; `insert*`, `update*`, `delete*` do that; `mark*` moves a state; `lock*` selects `FOR UPDATE`; `count*` and `has*`/`is*` return a number or boolean.
- **(B)** Above every row or advisory lock, a comment says what it serializes.
- **(B)** New constraints and indexes are named: `_pkey`, `_fkey`, `_key`, `_check`, `_idx`.
- **(B)** A migration is generated with `--name`; hand-written SQL in it has a comment saying why. An applied migration is never edited or reformatted.
- **(B)** All pending migrations run in one transaction: no `CONCURRENTLY`, and `NOT VALID` and `VALIDATE` go in separate releases.
- **(B)** `*.table.ts` SQL is outside the formatter; changing its text changes the schema.

### Worked example: SELECT with CTEs and joins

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

### Worked example: INSERT ... ON CONFLICT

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

### Worked example: UPDATE ... FROM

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

### Worked example: a composed fragment

```ts
// The platform's meters have no account.
const payer =
  accountId === null ? sql`account_id IS NULL` : sql`account_id = ${accountId}`;
const scopes = sql.join(
  keys.map((key) => sql`${key}`),
  sql`, `,
);
sql`
  SELECT
    id
  FROM
    usage_meter
  WHERE
    mode = ${mode}
    AND ${payer}
    AND scope_key IN (${scopes})
  FOR UPDATE
`;
```

The four examples were run through the recommended `sql/format` settings as written here: no change. `AS`, join type and names are by hand, under the rules above.

## 4. Size of the conversion

Files the recommended rules report, from running them on copies of every tracked `.ts`/`.tsx`. "Source" includes table files. "Statements" is a separate script's count of SQL texts that are lower-case or packed (out of all found).

| Unit                          | Source files                 | Test files | Statements off style                         | Format / case / one-line findings |
| ----------------------------- | ---------------------------- | ---------- | -------------------------------------------- | --------------------------------- |
| platform/document-collections | 15                           | 10         | 60 of 62                                     | 16 / 156 / 23                     |
| commerce/usage                | 9                            | 14         | 53 of 53                                     | 53 / 89 / 5                       |
| domain/story-play             | 5                            | 14         | 20 of 20                                     | 28 / 23 / 3                       |
| domain/storyteller            | 5                            | 4          | 20 of 20                                     | 2 / 30 / 6                        |
| domain/admin                  | 4                            | 2          | 24 of 25                                     | 8 / 31 / 4                        |
| ai/model-execution            | 3                            | 3          | 2 of 2                                       | 7 / 9 / 2                         |
| domain/stories                | 1                            | 3          | 19 of 19                                     | 15 / 9 / 0                        |
| foundation/db                 | 1                            | 4          | 22 of 83                                     | 5 / 16 / 29                       |
| commerce/billing              | 4                            | 0          | 9 of 9                                       | 0 / 9 / 2                         |
| foundation/text-versioning    | 2                            | 1          | 8 of 9                                       | 8 / 25 / 2                        |
| tools/db-migrations           | 0                            | 3          | 6 of 17                                      | 13 / 0 / 0                        |
| infra/development             | 0                            | 4          | 12 of 12                                     | 6 / 0 / 0                         |
| commerce/entitlements         | 0                            | 1          | 9 of 9                                       | 5 / 0 / 0                         |
| platform/authn                | 0                            | 1          | not counted                                  | 7 / 0 / 0                         |
| apps/api, apps/web            | 0                            | 0          | 3 of 3 (quoted strings; selector 3, not run) |                                   |
| **Total**                     | **49 (20 are `*.table.ts`)** | **64**     | **267 of 348**                               | **173 / 397 / 76**                |

So: **about 93 files to convert** (29 source, 64 test), plus 20 table files if the owner chooses the migration. "Case" counts pieces of template text, not statements. Much of it is `--fix`; the case and one-line findings are by hand or a one-off script. Each converted package needs its integration tests once. Suggested order: add the rule per package as that package is converted, `usage` and `document-collections` first.

## 5. For the owner

1. Table declarations: leave them lower-case (recommended for now), or one migration that rewrites all checks and partial indexes.
2. Plain names in SQL instead of `${table.column}` (recommended; reverses a current rule).
3. Accept the tool's long layout as the style. It is consistent, not compact.

## Not verified

- No integration test ran; "meaning unchanged" is a comparison of tokens and strings before and after, on the 97 files (not on the further 16 the untagged-template setting reaches).
- The rules were not wired into the real `eslint.config.mjs`; `check:structure` effects were not measured.
- Selector 3 was not run. The lower-case selector may flag a keyword-like word inside a SQL string; false hits were not checked one by one.
- SafeQL, pgTyped and Kysely were not run.
- The GitLab SQL guide's body could not be read; it is not cited. CASE, subquery and long-predicate layout follow the formatter rather than a compared source.
- Counts come from scripts that may miss SQL built from plain variables or in `.mjs` files.
