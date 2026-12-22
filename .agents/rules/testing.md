# Testing | three kinds of test, never mixed

**Owns:** what each kind of test is, which one a case must be, and how dependencies are replaced. **Does not own:** what to verify and when ([verification](verification.md)) or the order of work ([test-driven development](test-driven-development.md)).

## The three kinds

| Kind            | Proves                                              | Touches                                                                                                                           | Command            | File                                  |
| --------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------- |
| **Unit**        | our logic                                           | nothing outside the process: every dependency is stubbed                                                                          | `test:unit`        | `*.test.*`                            |
| **Integration** | that our code and one real dependency work together | that real dependency (PostgreSQL, Redis, Temporal, object storage, a process, a socket, files, a browser rendering one component) | `test:integration` | `*.integration.*`                     |
| **End-to-end**  | that a person's journey works                       | the whole running application, through its own interface                                                                          | `test:e2e`         | `*.e2e.*`, or `*.spec.*` under `e2e/` |

- **No other kind, name or command runs tests.** A command, a CI job and a file each hold exactly one kind. Words such as native, durable, local, fast or host describe a dependency or a speed, not a kind.
- **A check of the repository's own files is not a test.** One that reads documents, manifests or names and exercises no code is a static check: `*.check.*`, run by `pnpm docs:check`.
- **Run them** with `pnpm test:unit` or `pnpm test:integration`, for every unit or, with `--filter=<package>`, for one ([guide](../../docs/guides/testing.md)). [test-kinds.check.mjs](../../scripts/repo-tools/test-kinds.check.mjs) lists every permitted test script and CI command and refuses any other.
- **What a case proves decides its kind,** never its folder, its speed or what it happens to use today.
- **A unit test case ends within 500 ms.** It only computes, so most take a few. A slow one is a defect in the test or the design. Nothing raises or skips the limit, and a unit test that opens a connection, starts a process or makes a temporary folder is refused, even when the code catches the error ([config](../../packages/foundation/config/REQUIREMENTS.md#required-behavior)).

## Which kind a case must be

Ask what would have to be wrong for the case to fail.

1. **A decision, calculation, validation, mapping, wording, or the order of steps:** unit test. That the code sits next to a query is no reason for a database; it is a reason to separate them (below).
2. **SQL or the server's own behavior:** integration test. Constraints, triggers, grants, migrations, locks, races, isolation, atomic rollback, search, ordering, paging, erasure leaving nothing behind, and whether a query loads and writes the right rows.
3. **Both:** two cases. The decision's variants are unit tests; one or two integration cases prove that the command loads the right facts, including each authorization filter, and writes the result.
4. **A journey across screens and services:** end-to-end. Never use one to prove a rule a unit test can prove.

A case that uses a real dependency to prove logic is **misfiled**. Reshape it into a unit test; moving it to integration is not the fix. Never prove the same variant at two levels. Reshaping loses no assertion: every statement keeps its proof, and a race, lock or money reconciliation case stays on the real database.

## Separate deciding from fetching

A command loads facts, decides, then writes. The decision is a pure function in a [`*.rules.ts`](service-structure.md#the-kinds-of-file) file, from facts to a result: no transaction, client, clock or random source inside it.

```ts
// Unit-tested with plain values; no stub needed.
export function decideChoice(facts: {
  made: Choice | undefined;
  current: Passage | undefined;
  asked: { passage: number; option: number };
}): ChoiceDecision;

// Integration: one accepted and one refused case prove the rows it loads and writes.
async choose(tx: Tx, input: ChooseInput) {
  const decision = decideChoice(await this.choices.loadFacts(tx, input));
  // write what was decided, through the repository
}
```

- Load under the same transaction and locks as before: separating a decision never moves a read outside the lock that protects it.
- When one decision needs facts that are costly or allowed only after an earlier one, make it two decisions, not one function with queries between.
- Time and identifiers come in as values or through an injected clock. Production logic does not call `Date.now()` or read `process.env`.
- A service's steps are tested by passing fakes through its constructor. A repository gets no `interface` just for that, and its queries are proven on a real database.

## Stubs

Use the first that fits:

1. **No stub:** a pure decision takes values.
2. **A fake exported by the owning package** as `@offscreen/<unit>/testing`, for a dependency on another unit or an external service (object storage, Stripe, a model provider, Redis, Usage). It behaves like the real one for what its contract promises, is configured per case (answers, failures, delays without real waiting) and records what it was asked.
3. **The scripted database** (`@offscreen/db/testing`), only for orchestration that is itself the logic: order of statements, rollback, a lost commit, translation of a database error. It proves nothing about whether a query is right.

What every stub obeys:

- **One stub per dependency, owned by the unit that owns the contract.** Copying one or writing a second is a finding; extend the shared one.
- **It fails on what the case did not expect:** an unknown call or statement is an error, never an empty answer, and an answer nobody asked for fails the case.
- **It cannot make the case pass by itself.** Do not stub the logic under test, and do not replace functions inside another package's built modules.
- **A fake is held to its contract:** the same contract cases run against the fake as unit tests and against the real dependency as integration tests.

## Review

These are High findings: a misfiled case; a command, job or file that mixes kinds; a second stub for a dependency that has one; a stub that answers what it was not told to; a new command whose decision can only be reached through a database.
