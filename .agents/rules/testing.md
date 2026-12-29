# Testing | three kinds of test, never mixed

**Owns:** what each kind of test is, which one a case must be, where its file sits, how it is written, and how dependencies are replaced. **Does not own:** what to verify and when ([verification](verification.md)) or the order of work ([test-driven development](test-driven-development.md)).

## The three kinds

| Kind            | Proves                                              | Touches                                                                                                                           | Command            | File                                              |
| --------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------- |
| **Unit**        | our logic                                           | nothing outside the process: every dependency is stubbed                                                                          | `test:unit`        | `*.spec.*` beside the code; `*.test.*` in `test/` |
| **Integration** | that our code and one real dependency work together | that real dependency (PostgreSQL, Redis, Temporal, object storage, a process, a socket, files, a browser rendering one component) | `test:integration` | `*.integration.*`                                 |
| **End-to-end**  | that a person's journey works                       | the whole running application, through its own interface                                                                          | `test:e2e`         | `*.e2e.*`, or `*.spec.*` under `e2e/`             |

- **No other kind, name or command runs tests.** A command, a CI job and a file each hold exactly one kind. Words such as native, durable, local, fast or host describe a dependency or a speed, not a kind.
- **A check of the repository's own files is not a test.** One that reads documents, manifests or names and exercises no code is a static check: `*.check.*`, run by `pnpm docs:check`.
- **Run them** with `pnpm test:unit` or `pnpm test:integration`, for every unit or, with `--filter=<package>`, for one ([guide](../../docs/guides/testing.md)). [test-kinds.check.ts](../../scripts/repo-tools/test-kinds.check.ts) lists every permitted test script and CI command and refuses any other.
- **What a case proves decides its kind,** never its folder, its speed or what it happens to use today.
- **Test files share a process, so a file leaves nothing behind in it.** The workspace's own modules and replaced modules start anew for each file, and a server workspace also gets its timers, stubbed globals and stubbed environment back after each case. Anything else that a file changes for the whole process, it puts back itself; one that cannot, because it starts the real telemetry, stands in the workspace's `unit-own-process` project ([CFG-45, CFG-46](../../packages/foundation/config/REQUIREMENTS.md#unit-test-limit)). CI runs the files in a random order.
- **A unit test case ends within 500 ms.** It only computes, so most take a few. A slow one is a defect in the test or the design. Nothing raises or skips the limit, and a unit test that opens a connection, starts a process or makes a temporary folder is refused, even when the code catches the error ([config](../../packages/foundation/config/REQUIREMENTS.md#required-behavior)).

## Which kind a case must be

Ask what would have to be wrong for the case to fail.

1. **A decision, calculation, validation, mapping, wording, or the order of steps:** unit test. That the code sits next to a query is no reason for a database; it is a reason to separate them (below).
2. **SQL or the server's own behavior:** integration test, written to the [integration rule](integration-testing.md). Constraints, triggers, grants, migrations, locks, races, isolation, atomic rollback, search, ordering, paging, erasure leaving nothing behind, and whether a query loads and writes the right rows.
3. **Both:** two cases. The decision's variants are unit tests; one or two integration cases prove that the command loads the right facts, including each authorization filter, and writes the result.
4. **A journey across screens and services:** end-to-end, written to the [end-to-end rule](end-to-end-testing.md). Never use one to prove a rule a unit test can prove.

A case that uses a real dependency to prove logic is **misfiled**. Reshape it into a unit test; moving it to integration is not the fix. Never prove the same variant at two levels. Reshaping loses no assertion: every statement keeps its proof, and a race, lock or money reconciliation case stays on the real database.

## Where a test file sits

**A unit test sits beside the one file it tests and has its name:** `limits/limit.rules.ts` and `limits/limit.rules.spec.ts`. Whoever opens a file finds its tests next to it, and sees at once when there are none. A folder of unit tests named by theme hides both.

| Code                                                                                      | Its test                                                                                                                                                              |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `*.service.ts`, `*.rules.ts`, `*.mapper.ts`, `*.schema.ts`, `*.state.ts`, `*.tool.ts`     | Its own `*.spec.ts` beside it, always                                                                                                                                 |
| `*.repository.ts`, `*.client.ts`, `*.server.ts`                                           | Integration tests against the real dependency: a stub cannot show that a query or a provider call is right. A spec beside it is allowed for what it calculates itself |
| `*.workflow.ts`, `*.activities.ts`                                                        | Integration tests against a Temporal test server: order, retries and cancellation are Temporal's work and ours together                                               |
| `*.entry.ts`                                                                              | None of its own: the integration test that starts it                                                                                                                  |
| `*.types.ts`, `*.table.ts`, `*.errors.ts`, `*.module.ts`, `index.ts`, `public/*.index.ts` | None of their own: they declare or connect. The built package's exports are tested in `test/public/`                                                                  |
| `src/testing/` (a package's fakes)                                                        | One spec beside the fake's module, running the contract cases that the real thing also passes                                                                         |
| Scenarios across files, on a real dependency                                              | `test/integration/`, named for the behavior                                                                                                                           |

`apps/api` adds Nest's kinds:

| Code                                                                                                                                   | Its test                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `*.controller.ts`, `*.guard.ts`, `*.filter.ts`, `*.middleware.ts`                                                                      | Its own `*.spec.ts` beside it, always: created with a stubbed package service, it proves what is called, and which status and body each answer becomes |
| Routing, validation pipes, guards and filters working together                                                                         | `test/integration/`: requests to the assembled application                                                                                             |
| Every other file with logic (`host/`, `config/`, `http/`, `observation/`)                                                              | Its own `*.spec.ts` beside it                                                                                                                          |
| `*.module.ts`, `*.providers.ts`, `*.types.ts`, `index.ts`, and what starts the process: `main.ts`, `*-main.ts`, `app.ts`, `start-*.ts` | None of their own: an integration test that starts the application                                                                                     |

**The frontend** (`packages/web/*` and `apps/web`) keeps React's file names, described in [web package shape](stack-web.md#web-package-shape). Every file in its `src/` has its own spec beside it, except the last row's:

| Code                                                                                                        | Its test                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `screens/*-screen.tsx`                                                                                      | `*-screen.spec.tsx`: what a person sees and can do, with the screen's real components and hooks and only the network answered by MSW. One journey for each thing a person can do proves that the parts work together; it checks the outcome and that the right request left, not the variants its parts' specs prove |
| `components/*.tsx`                                                                                          | Its own `*.spec.tsx`: rendered with its props (and MSW when it reads its own data), each state it shows, what it asks for and reports back, and its accessible name and keyboard use. A component only one file uses, with nothing to prove alone, stays a private function in that file                             |
| `hooks/use-*.ts`                                                                                            | Its own `*.spec.ts`, with `renderHook`: each transition, a race between two answers, and cleaning up when it unmounts                                                                                                                                                                                                |
| `queries.ts`, `wire.ts`, `*-client.ts` and every other plain module                                         | Its own `*.spec.ts`: the request sent, the answer accepted and refused, the deadline, the value calculated. The network is MSW; only the spec of `web-http`'s client replaces `fetch`, because what it hands to `fetch` is what it proves                                                                            |
| `server/*.ts`                                                                                               | Its own `*.spec.ts`, starting with `// @vitest-environment node`: a browser environment drops the cookie it must forward                                                                                                                                                                                             |
| A primitive of `packages/web/design-system`                                                                 | Its story, `stories/<name>.stories.tsx`, which runs in a real browser. A spec beside it as well only for behavior we added to it                                                                                                                                                                                     |
| Focus, layout, contrast and native input that only a real browser shows                                     | A story, or `*.integration.tsx` in `test/browser/`                                                                                                                                                                                                                                                                   |
| Next's own files: `apps/web/app/**`, and `proxy.ts`, `instrumentation*.ts` and `next.config.ts` in its root | End-to-end tests: Vitest cannot render an async server component. A spec beside it is allowed for what the file itself decides, such as a redirect. More logic than that moves to `src/`                                                                                                                             |
| `index.ts` in any folder, `*.types.ts`, `*.d.ts`                                                            | None of their own: they only export or declare. The package's exports are tested in `test/public/`                                                                                                                                                                                                                   |

- **One spec, one file.** A spec imports the file it is named after and tests that file's work. A case about another file belongs in that file's spec, also when both are reached through one call.
- **Only through what the file already exports.** Never export a function, or open a private method, for a test. A private step is proven by the public method that uses it.
- **One method may need ten cases and a small file one.** Do not write a case per function, and do not write one that only repeats the code: if a file has nothing to get wrong, ask whether it should be a file.
- **A service's spec replaces its collaborators only at the package's edge** (the database, another package). Its own rules and schemas run for real, so moving a decision between them breaks no test. It does not repeat the variants their specs prove.
- **Shared builders and data** stay in `test/fixtures/`. They hold no cases.
- **A package changes over whole.** Once one spec sits in its `src/`, `pnpm check:trace` refuses a listed kind of file without its spec, a spec without its file or that does not import it, and any other `*.spec.*` or `*.test.*` file outside `test/public/` and `e2e/`. Its `test:unit` script must run the specs. Packages not changed over keep `*.test.*` files and are named by the check; new unit tests there follow the package's present layout until its turn.

## The form of a test file

**Lint holds** what a title begins with, `test` and `expect` alone, no loop, branch, skipped case or shared hook, exact matchers, a named failure, no clock, no chance, no replaced module, no type assertion, and at most 400 lines. **Review keeps** the three blocks, whether a case proves its statement, and the builders.

Two specs differ in what they prove, never in how they are built. A server-side `*.spec.ts` has these parts in this order; integration tests take the sections on assertions, time and names too.

1. Imports.
2. Values several cases share.
3. `make<Noun>(changes)` builders: a complete, valid thing, with what the case changes.
4. One `setup(given)` function, when there is something to construct. It returns an object with the subject under the name of its class and every stand-in a case may ask.
5. Cases, and nothing after the first case but more cases.

### Cases

- **`test` from `vitest`,** and no `it`, no `describe`, no hooks: one file has one subject and its name says which.
- **The title is the statement IDs, separated by spaces, then the behavior** in the present tense: who or what does what, when. No colon after the IDs, no method name, no issue name.
- **A case cites the statement it proves.** When a person, an operator or another unit relies on the behavior and no statement covers it, the statement is missing. Only an [implementation test](verification.md#tests-are-specification), of a hard algorithm inside one file, cites none.
- **Three blocks with an empty line between them:** arrange, act, assert. No comment names them. The act is one statement. A case with nothing to arrange has two blocks.
- **No `if`, `switch`, `try` or loop in a case.** Variants of one behavior are one `test.each` over objects, whose title names the field that differs. A row carries data, never a flag that changes what is asserted. `test` is never called in a loop.
- **A value that decides the outcome is written in the case.** One that does not is the builder's default.
- **Nothing a case can change is shared.** Each case calls `setup` itself.

```ts
import { expect, test } from 'vitest';

import { clampLimit, splitPage } from './page.rules.js';

test.each([
  { asked: undefined, held: 100 },
  { asked: 0, held: 1 },
  { asked: 100, held: 100 },
  { asked: 101, held: 100 },
])('DC-87 a page limit of $asked is held to $held', ({ asked, held }) => {
  expect(clampLimit(asked)).toBe(held);
});

test('DC-40 a page with a row beyond its limit continues after its last row', () => {
  const rows = ['first', 'second', 'third'];

  const split = splitPage(rows, 2);

  expect(split).toStrictEqual({
    page: ['first', 'second'],
    continueAfter: 'second',
  });
});
```

### Assertions

- **`expect` is the one assertion library.** `toBe` for a primitive or an identity, `toStrictEqual` for everything else, `toMatchObject` for a part of an error or a log record, `toContain` and `toMatch` for text. Never `toBe(true)` over a comparison: when it fails, it shows nothing.
- **Expected values are written out.** Never copied from the answer, and never calculated the way the code does it.
- **A refusal is compared whole. A thrown error is named** by its class and its code or message. A matcher for "some error" passes on a typing mistake.
- **That something does not throw** is shown by calling it.
- **Absence is proven beside presence:** a case that finds no secret in a log record also finds the record.
- **No snapshots.** A generated file of record is compared with the file.

### Time, identifiers and stand-ins

- **An instant is a constant** and reaches the code through its clock. **An identifier is a fixed string.** No real clock, no chance, no waiting.
- **`vi.spyOn` only on a global of the platform,** never on the subject or on a module of this repository. No `vi.mock`.
- **A call is asserted only when the call is the effect:** a message, a paid call, a write. Then the whole list of calls is compared.
- **No type assertion makes a stand-in fit.** The constructor's `Pick` is satisfied by an object of that shape.

### Strength

Coverage shows which lines ran, not whether anything was checked. In the review of money, permission, paging and limit rules, change one condition or bound in the code and see a case fail. Where an inverse or a second way to the answer exists (encode and decode, totals that must balance), one property test stands beside the examples, with a fixed seed.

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

These are High findings: a misfiled case; a case in another file's spec; an export made for a test; a command, job or file that mixes kinds; a second stub for a dependency that has one; a stub that answers what it was not told to; a new command whose decision can only be reached through a database.
