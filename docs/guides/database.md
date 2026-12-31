# See the database

**Type:** guide. **Task:** See this checkout's tables, how they relate and what is in them, as a map, in a database client or from the terminal, and how PostgreSQL runs a query on them. **Reader:** a contributor whose checkout [runs locally](fresh-clone-bootstrap.md).

Each kind of data and the package that owns it are in the [information view](../architecture/information.md). What the commands guarantee is in the [development environment requirements](../../infra/development/REQUIREMENTS.md#required-behavior) (DEV-22 to DEV-25, DEV-38): their login can change nothing, and it cannot read the rows of `account`, `session` and `verification`, which hold live credentials.

## Prerequisites

- PostgreSQL running and migrated: `pnpm dev:up`, then `pnpm dev:migrate`.
- For the map, network access on first use: it fetches one pinned container image and one pinned npm package.
- For a client, [DBeaver Community](https://dbeaver.io/download/) or any other PostgreSQL client.

## Steps

Use whichever of them answers your question.

**The map: which tables exist and how they connect.**

1. Run:

   ```sh
   pnpm dev:data map
   ```

   It reads the running database and serves the map until Ctrl-C. Add a port when 8791 is taken: `pnpm dev:data map <port>`.

2. Open the address it prints and choose an area. Select a table for its columns and to light up what it connects to. **Show: Key Only** displays the columns that link tables.

**A client: browse rows, filter, follow a reference.**

1. Run:

   ```sh
   pnpm dev:data connect
   ```

   It prints the host, port, database, user and the file that holds the password.

2. In DBeaver, create a PostgreSQL connection with those values. Copy the password from the file yourself. In the connection's settings, mark it read-only so the editor says so too.
3. Open **Databases → game → Schemas → public → Tables** and double-click a table: **Data** shows its rows, **ER Diagram** its neighbours.

**The costs: which statements take the most time.**

The database counts what each statement costs, with PostgreSQL's [`pg_stat_statements`](https://www.postgresql.org/docs/18/pgstatstatements.html). Play a story or run the journey you care about, then:

```sh
pnpm -s dev:data statements
```

It lists the 20 statements that took the most time in all since counting began, each with its calls, mean time, rows and login. A value sent as a parameter shows as `$1`; utility statements are not counted. A database from before needs `pnpm dev:up` once, which restarts PostgreSQL and keeps its data; until then the command answers `pg_stat_statements must be loaded via "shared_preload_libraries"`.

**The design load: which statements are slow with much data.**

This one needs Docker and no running checkout. It also needs the Temporal CLI that `scripts/test-services.sh start` downloads once, and says so when it is missing.

```sh
pnpm dev:load
```

It starts a database of its own, records each statement that the integration tests of the server packages send there, fills a database at the [design load](../system/performance-and-capacity.md#design-load) with invented data and runs each statement on it with bound values (DEV-71, DEV-72). It takes about ten minutes, about 10 GB of disk, 4 GB of memory for its container and as much again for the tests, a limit it can set only where `systemd-run` works, and removes all of it at the end.

The table holds the statements that take 5 ms or more, touch 1,000 pages or more, read a table of 1,000 rows or more without an index, or read at least 1,000 rows and ten times what they return. The column `values` says `recorded` where the values are as a test sent them, `load` where an id that names nothing in the invented data was replaced by the commonest one, such as the account with 5,000 stories, and `missing` where none was found, so that row says little. The limits are the largest a test asked for.

Under the table it names each statement that returned no rows with a value that is not from the invented data, whose figures therefore say little, and each that it could not run, with the reason. A few rows of the table are the tests' own questions, not the application's. Statements refused to the application's login, which tests send on purpose, are counted as not planned. Not seen are statements that no such test sends, those of `apps/`, and plain inserts. One connection runs one statement at a time, so nothing is said about many people at once.

**The terminal: one question, one answer.** Coding agents use this one.

```sh
pnpm -s dev:data query '\dt'
pnpm -s dev:data query '\d story_step'
pnpm -s dev:data query 'select kind, count(*) from story_step group by kind'
```

`\dt` lists the tables. `\d <table>` shows the columns, the constraints, and the tables it points to and is pointed to by. Anything else is one SQL statement; put a `limit` on a list.

**A plan: how PostgreSQL runs one query.** This one is the page of a member's stories, shortened:

```sh
pnpm -s dev:data query "explain (analyze, buffers)
  select story_id, created_at from story_member
  where user_id = 'someone' and can_read
  order by created_at desc, story_id desc limit 21"
```

`explain` with `analyze` runs the query and prints each step of it, the innermost first. Read:

- **How a table is read.** `Index Scan using <index>` or `Index Only Scan` goes to the rows through the index; `Seq Scan` reads the whole table.
- **How much is read.** `rows` in the part that says `actual` is what a step returned, for each of its `loops`. `Rows Removed by Filter` was read and thrown away. `Buffers` counts the pages touched.
- **`Sort`.** The rows were put in order after they were read. An index in that order spares it, and the `limit` then stops the reading early.

A development database holds few rows, and there PostgreSQL rightly reads a whole table although an index exists. So this shows the shape of a query, not that it stays fast: that is proven [at volume in a test](../../.agents/stacks/postgres/query-plans.md#the-plan-of-a-query).

### Clear expired sign-ins

In a release a job deletes expired sessions and begun sign-ins every hour. Development has no such job, and such rows are accepted from nobody. To delete them by hand, build the package and run its command with the database address of the API:

```bash
pnpm exec turbo run build --filter=@offscreen/authn
node --env-file=.env.api packages/platform/authn/dist/src/clear-expired.entry.js
```

It prints how many rows it deleted.

## Result

- The map command prints `dev data: <n> tables drawn` and an address, and the address shows one card for each area.
- The client lists the tables and refuses an edit.
- The query prints a table, or PostgreSQL's own error.
- `pnpm dev:load` prints a Markdown table, how many statements it planned and why others were not, and how long it took.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `password authentication failed` in the client | The database volume was recreated, or the password was renewed | Run `pnpm dev:data connect` and copy the password again |
| `permission denied for table session` | The rows are live credentials | Read the structure with `\d session`; the rows stay closed |
| `permission denied` for another table | It is in a schema added after the login was created | Run `pnpm dev:data connect`, which renews the rights |
| `dev:load` says that a container name is already in use | An earlier run was killed before it could clean up | Remove it with `docker rm -fv <name>` |
| The map says a table is in no area | A new table's name matches no area | Add it to `AREAS` in [`data-map.ts`](../../infra/development/data-map.ts) |
