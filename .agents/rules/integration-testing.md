# Integration testing | our code against one real dependency

**Owns:** what an integration case may prove, how it gets its real dependency and its data, its helpers, its time, which queries need proof of their plan, and how we see what the cases cover. **Does not own:** which kind of test a case must be, or stubs ([testing](testing.md)), whole-application journeys ([end-to-end testing](end-to-end-testing.md)) or when suites run ([verification](verification.md)).

An integration case runs our real code against one real dependency: PostgreSQL, Redis, Temporal, object storage, a process, a socket. It exists for what a stub cannot show, because a stub only repeats what we believe about the dependency. Everything else the case touches is a fake from its owner.

## What belongs here

Name the way the **dependency** could prove us wrong. If there is none, the case is a unit test.

| Boundary                                             | Prove here                                                                                                                                                       | Prove in a unit test                          |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| **Repository, on PostgreSQL**                        | The right rows are read, written, filtered and ordered; constraints, grants, locks and races; a rollback leaves nothing                                          | What is decided from the rows                 |
| **Package service, on PostgreSQL**                   | For each command one accepted case, one refused case that writes nothing, and each race or lost commit it must survive                                           | Every other variant of the decision           |
| **Migration**                                        | Upgrading rows that existed before it; the resulting grants                                                                                                      |                                               |
| **Route, on the assembled API**                      | One case for each concern of the pipeline: routing, validation, session, guard, error answer, with status, headers and body. Never one for each route or refusal | What a controller passes on, and each refusal |
| **Release definition, on Helm**                      | What the rendered objects guarantee: ports, rights, secrets by reference, limits                                                                                 |                                               |
| **Layout and focus, in a browser**                   | What only a real browser computes                                                                                                                                | What a component shows                        |
| **A control that enforces a rule, on its real tool** | It refuses one violation and accepts one clean tree                                                                                                              |                                               |
| **Workflow, on a Temporal test server**              | Order, retries, timers, cancellation; a recorded history still replays after a change                                                                            | What an activity decides                      |
| **Cache, storage, provider client**                  | The contract cases its fake also passes; a timeout, a refusal and a lost connection                                                                              | Mapping of answers                            |
| **Process or command**                               | It starts, refuses a bad setting, reports readiness, stops on a signal                                                                                           | Parsing and wording                           |

- **Reading a file, rendering our own text templates or calling a fake program is not a real dependency.** Such a case is a unit test or a static check. What the operating system itself decides (file modes, symbolic links, locks, signals) is one.
- **A neighbor's real service replaces its fake** only where the database ties the two together, such as a foreign key into its rows or one shared transaction.
- **One dependency for each case.** A built process gets all it needs to start. Otherwise a case needs a second real one only when the behavior is between the two, such as a workflow that commits to the database; its title says so.
- **An outside service we do not run (a model provider, Stripe) is never called.** Its fake answers at the network edge.

## Every case earns its place

- **A case names the production failure that only it would catch.** One that cannot is deleted, however long it has existed.
- **One mechanism, one or two cases.** More values of the same mechanism are unit cases, or nothing.
- **Contract cases are the exception:** the same cases run against the fake as unit tests and against the real dependency here, so that the fake stays honest. They are not duplicates.
- **Scripts and tooling get no general suites.** They keep proof only for a control that enforces a rule, and for what could destroy data, leak a secret or act on the wrong target.
- **Size is never a reason to cut** proof of money, races, locks, grants, isolation between people, erasure, or upgrades of existing rows, nor the only proof of a requirement.

## Vitest, in TypeScript

- **[Vitest](https://vitest.dev) runs unit and integration tests, Playwright the end-to-end ones.** A unit has one `vitest.config.ts` with a project for each kind, built from the shared configuration. No other runner is added, and `node:test` is refused ([test-kinds.check.ts](../../scripts/repo-tools/test-kinds.check.ts)).
- **Vitest's own features come first:** `test.extend` for what a case starts from, `globalSetup` for what a run needs once, `vi` for time and spies, `expect.poll` and `vi.waitFor` for waiting, `test.todo` for what is not built.
- **A library that relaxes itself in a test environment is told it is not in one.** Vitest sets `NODE_ENV` and `TEST`, and Better Auth then skips its origin checks. A unit that proves a security control of such a library clears both variables in its `vitest.config.ts`, as [authn](../../packages/platform/authn/vitest.config.ts) does.
- **The end of a case.** A stub that checks itself when a case ends uses `atCaseEnd` of `@offscreen/config/case-end`.
- **Test files and their helpers are `.ts`,** checked by the unit's `typecheck` and run without a build. A `.mjs` test is refused: nothing checks its types, so it keeps passing against a fake that no longer matches the real thing. `.mjs` stays only where a tool requires it.

## One behavior for each case

- **The title names the behavior and its statement ID,** as `BIL-12 a repeated event changes nothing`. History, ticket and task names do not belong in it.
- **Arrange, act once, assert.** Consider each outcome the statement promises: the answer, the new state, the calls sent out, the messages queued, the record left for operators. Assert those, and no others.
- **Act and assert through the public service or route.** Read a table directly only when the stored form is the promise: constraints, grants, erasure, a package's owned data.
- **An ID in the title proves nothing by itself.** Break the behavior once and see the case fail; one that stays green is not a proof.
- **Replay, recovery and repeated requests act more than once,** because the repetition is the behavior.
- **A refusal asserts both the refusal and that nothing was written.**
- **A test file never imports another test file.** What two share is a helper.
- **A case never needs another case.** It passes alone, in any order and beside any other.

## A real, private dependency

- **The same version as production, never a substitute:** no SQLite, no in-memory imitation of PostgreSQL, no Redis stand-in.
- **`scripts/test-services.sh` starts the services,** one disposable set for each checkout, kept in memory with durability off. It also names the folder of migrations that test databases are made from (`DB_TEST_MIGRATIONS`, relative to the repository). A test never starts a container itself and never skips because a service is missing: it fails and names the command to run. `pnpm test:integration` without a filter starts and removes a set itself when none is named. Only where the Compose services themselves are the subject does the test start them, as a disposable project.
- **Each test file gets a database of its own, cloned from one migrated template.** The migrations run once for each version of the history. A clone costs about 10 to 25 ms where a full migration costs about 450 ms, so files run side by side. Redis and object storage give each file its own key prefix or bucket, Temporal one server for each file and a task queue for each case.
- **Inside a file, each case makes its own account and records with unique values.** Nothing is cleaned between cases. A case gets a clone of its own when it touches what accounts share: platform limits and freezes, sweeps and queues, table locks, the schema, or a count of everything.
- **Do not wrap a case in a transaction that is rolled back.** Our commands open and commit their own transactions, so the wrapper either leaks or changes the code under test, and it hides commit-time failures and races.
- **Roles belong to the server, databases to the test.** The service setup creates the roles; a test file never creates, alters or drops one. The few cases that prove roles themselves run on a server of their own.
- **An upgrade case names the migration it starts from** and gets a database at that point, then applies the rest.

## The helpers

| Layer          | Does                                                                                              | Owner                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **Dependency** | Hands out a private, ready instance and removes it                                                | The unit that owns the client, beside its fake: one for PostgreSQL, one for Redis, and so on |
| **Arrange**    | Creates state through a public service: an account with an allowance, a story with three passages | The package that owns the state, exported from its `./testing`                               |
| **World**      | Puts one package's service together with its real dependency and the fakes of its neighbors       | That package, `test/fixtures/`                                                               |

- **One helper for each dependency in the repository.** A second one that creates a database is a High finding.
- **Every helper works with no arguments and takes options for what a case cares about.** The case shows the values its assertion depends on, and nothing else.
- **State is arranged through public services,** or through a bulk builder its owner exports when a case needs volume. Our own SQL is allowed only in a helper, for what no service can create: rows of an earlier version, damage, a lost commit, a dead process, a held lock.
- **Helpers do not assert product behavior.** Small functions such as `must` have one shared copy.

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

A query that must read more rows than it returns, such as a sum, bounds them by what does not grow with use, or says beside itself why it cannot. The [list of stories](../../packages/domain/stories/test/integration/story-list-plan.integration.ts) is the example, and [reading a plan](../../docs/guides/database.md) says what the figures mean.

## Time and waiting

- **A case takes under 1 second** and fails at 10. A case that restarts a process or a container, or must sit out a limit of the product itself, may take 30, and says why. A file takes under 15 seconds.
- **Never wait for time.** Wait for the event, or for a condition with a deadline, through the one shared helper. Move the injected clock, let Temporal's test server skip time, or inject short intervals, instead of sleeping through a deadline. Where the database's own clock decides, a named helper ages the row.
- **To show that something never arrives,** wait for a later item that does, and show that the same query finds that one.
- **A race is arranged, not hoped for:** hold the first transaction at a known point, start the second, see in the database that it waits, then release. Many calls at once are enough only where a constraint fixes the result whatever the order.
- **Deadlines and intervals of a process are settings,** so its tests set short ones instead of sitting them out.
- **A statement not built yet is one line,** `test.todo('ID …')`, in the unit spec of its owner. No body, no invented call.
- **A test never targets a real shared environment.** One that would act on it if the guard under test failed is unsafe: inject the target, with no default that reaches a real one, and give scripts a PATH that holds only the fakes. Production code has no switch for tests.
- **No retries, no skipped, focused or empty cases.** A case that fails sometimes is a defect, provoked and fixed the same day.

## Seeing what is covered

Two questions, two tools. Neither is a target for its own sake.

- **Which promises are proven?** Every requirement statement that needs a real dependency names its case, by the ID in the title. The [statement check](../project/PROJECT.md#commands) lists statements without one.
- **Which code was never run against the real thing?** The integration run writes its own V8 coverage report, `coverage-integration/`, apart from the unit report that the floors judge. Read it for `*.repository.ts`, `*.client.ts`, `*.workflow.ts` and `*.activities.ts`: an uncovered query there is unproven, since no unit test can prove it. Coverage of rules files in this report means nothing.

## Review

High findings: a case that no real dependency could fail; a variant already proven by a unit test; a second helper for a dependency; a shared database or a role changed by a test; a wait for time; a skip for a missing service; an assertion that cannot fail.

## Sources

- **Isolation:** [PostgreSQL template databases](https://www.postgresql.org/docs/18/manage-ag-templatedbs.html), [IntegreSQL](https://github.com/allaboutapps/integresql) (the same technique as a service; we need only the technique), [a comparison of reset methods](https://dev.to/fullstackschool/how-to-reset-the-database-between-tests-with-testcontainers-2pm0), [settings without durability](https://www.postgresql.org/docs/18/non-durability.html).
- **Practice:** [Node.js testing best practices](https://github.com/goldbergyoni/nodejs-testing-best-practices) (the five outcomes, own records, Compose for services), [The Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html) and [narrow integration tests](https://martinfowler.com/bliki/IntegrationTest.html), [contract tests](https://martinfowler.com/bliki/ContractTest.html), [Software Engineering at Google](https://abseil.io/resources/swe-book/html/ch11.html) (hermetic tests), [GitLab testing levels](https://docs.gitlab.com/development/testing_guide/testing_levels/).
- **Temporal:** [TypeScript testing suite](https://docs.temporal.io/develop/typescript/best-practices/testing-suite). **Coverage:** [what it is good for](https://martinfowler.com/bliki/TestCoverage.html).

They disagree on two points. Testcontainers starts containers from inside the tests, others start them once outside; we start them once, because one server with clones is faster and the end-to-end suite uses the same set. Some roll back a transaction after each case; we clone, for the reason above. The time limits are ours.
