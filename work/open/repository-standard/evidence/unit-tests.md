# Unit tests of the server side

**Verdict.** The base is good and above common practice: 599 server spec files, one for each file with logic, 92 to 98% branch coverage in the units measured, whole unit suites in 2 to 20 s, requirement IDs on almost every title, no `vi.mock` outside two specs of the stubs, no snapshots. What is not settled is the inside of a spec. [Testing](../../../../.agents/rules/testing.md) says what a unit test is and where it sits, and nothing about how it is built, so each question below has two to five answers. Four things to change: (1) write the format of a spec, line by line, into testing; (2) use one assertion library in the whole repository (`expect`; **owner decides**, it rewrites 8,619 calls); (3) let lint refuse what it can, with `@vitest/eslint-plugin` and a few bans; (4) measure the strength of assertions with mutation testing, on demand, because coverage is already high and still hides real gaps.

"FACT" was read in a linked source or in our code, or measured. "JUDGMENT" is mine. Vitest here is **5.1.2**, not 4.

## 1. Findings, by value

### 1. High coverage hides weak assertions

- FACT: Stryker 10.2.0 on a copy of three rules files with their specs, 4 s: `quote.rules` 100%, `page.rules` 94% (the one survivor cannot change behavior), `line-diff.rules` 72% (68 killed, 22 timed out, 32 survived, 3 never run). Among the survivors: `a.length > DIFF_MAX_LINES` becomes `>=`, and the whole `b.length` half becomes `false`. So the spec (`packages/domain/story-play/src/watching/inspection/line-diff.rules.spec.ts`) passes when a too-long **later** text is compared, and when the limit is off by one. No statement in Story Play's requirements names the 2,000-line limit.
- FACT: with one added property (as many unchanged lines as the longest common subsequence) and one boundary case: 84%, 22 s. Most of what survives cannot change behavior.
- FACT: `packages/domain/story-play/src/attempts/attempt.service.spec.ts:166-169` expects `{ ...running, capMicrousd: answer.attempt.capMicrousd }`. The expected value is copied from the answer, so any cap passes.
- FACT: `packages/foundation/db/src/migrations/migration.service.spec.ts:339,354,372` replaces `applyMigrations` of the service under test. Testing says: do not stub the logic under test.
- FACT: 82 `assert.rejects`/`assert.throws` calls name no error (43 files). `packages/commerce/billing/src/checkout/checkout.service.spec.ts:590,605` passes on any rejection. The scripted database's end-of-case check limits the harm there; `assert.throws(() => parseManifest({ extra: true }))` has no such guard and passes on a `TypeError`.
- JUDGMENT: the rules "expected values are written out" and "every error is named" close most of this. Mutation testing finds the rest.

### 2. Two assertion libraries in one repository

- FACT: `apps/web` and `packages/web/` use `expect` in 252 spec files and `node:assert` in none. 598 of the 599 server spec files import `node:assert`, and none uses `expect`; the server integration tests use `node:assert` too (114 imports).
- FACT: `expect` is Vitest's [own API](https://vitest.dev/api/expect), and the lint rules of [`@vitest/eslint-plugin`](https://github.com/vitest-dev/eslint-plugin-vitest) that judge assertions (`valid-expect`, `require-to-throw-message`, `prefer-strict-equal`, `no-conditional-expect`) read only `expect`. `expect.assert`, which narrows like `assert.ok`, ran in 5.1.2.
- JUDGMENT: `node:assert/strict` is sound, and the change finds few defects by itself. It is still "two units answer the same question differently". Take `expect`: the frontend has it, the tools expect it, and the server can be converted by a codemod. Convert server integration tests in the same change, or the divergence only moves. If the owner says no, everything else here stands, and the rule must say "`node:assert/strict` on the server, `expect` in the web".

### 3. The inside of a spec has no format

- FACT: see the divergence table. No rule file states an order of parts, a name for the function that builds the subject, or a form for a table of cases.
- FACT: outside practice agrees on the shape: one behavior per test, named by the behavior; tests through the public API; no logic in a test; some repetition is better than hidden setup; helpers take only what the case cares about ([Google, ch. 12](https://abseil.io/resources/swe-book/html/ch12.html)); arrange, act, assert ([Node testing practices 1.2](https://github.com/goldbergyoni/javascript-testing-best-practices)); tests are isolated, deterministic, fast, readable, and follow behavior, not structure ([Test desiderata](https://testdesiderata.com/)). The essential value must be visible in the case ([the "mystery guest"](https://thoughtbot.com/blog/mystery-guest)).
- JUDGMENT: section 3 writes this down as short checkable sentences.

### 4. Doubles: the rule is right, the copies are not

- FACT: preference for real code, then fakes, then stubs, with call checks only for effects that leave the unit, matches [Google ch. 13](https://abseil.io/resources/swe-book/html/ch13.html) and [Khorikov](https://enterprisecraftsmanship.com/posts/when-to-mock/); [Fowler](https://martinfowler.com/articles/mocksArentStubs.html) names the two schools, and we are the classical one. Direct construction instead of Nest's test module is a form [Nest documented](https://docs.nestjs.com/v5/fundamentals/unit-testing) (its current page leads with `Test.createTestingModule`); no spec of ours uses the module. Keep it: it is faster and simpler.
- FACT: copies: `stub()` twice (`apps/api/test/fixtures/stub.ts`, `apps/worker/test/fixtures/stub.ts`, already different), `must()` in 11 units, `id(n)` in 6 places, a one-turn-of-the-event-loop helper written inline in 27 spec files.
- FACT: `as object as Partial<Response>` (`apps/api/src/modules/billing/billing-webhook.controller.spec.ts:62`, `.../story-play/event-stream.state.spec.ts:19`) passes the double-assertion ban, whose selector lists `unknown`, `any` and `never` only.
- FACT: `apps/api/src/host/local-admin/checkout-files.client.spec.ts:6` imports from `dist/`, so a unit spec needs a build and tests built code.
- FACT: `vi.spyOn` 138 calls in 59 files. The most frequent targets are platform globals (`performance.now` 12, `console` 7, `Date.now` 4).

### 5. Traceability: 557 untraced tests are mostly not server specs

- FACT: `TRACE_VERBOSE=1 node scripts/repo-tools/check-trace.ts`: `infra/` 335, `apps/web` 92, `tools/db-migrations` 50, `packages/foundation/config` 31, `work` 8, `packages/web/` 6, **server packages 34, `tools/storyteller-publish` 1**, `apps/api` and `apps/worker` 0.
- FACT: `tools/db-migrations` has no requirement set, so its tests cannot cite one. `infra/` is installers and integration checks.
- FACT: the checker reads `it`/`test` titles and `.each` tables, not `.for` tables.
- JUDGMENT: [verification](../../../../.agents/rules/verification.md#tests-are-specification) allows an "implementation test" with no ID. For a unit spec, take that away: an edge worth pinning belongs to a statement; if none owns it, the statement is missing. Then make the count block for server units. The rest is a matter for infra and web.

### 6. Property-based testing: a few places

- FACT: [fast-check](https://fast-check.dev/docs/introduction/why-property-based/) is meant to complement examples, not replace them, and a fixed `seed` makes a run repeatable. Version 5.0.1 ran under Vitest 5.1.2.
- JUDGMENT, pays: an inverse or a reference answer exists and the input space is large. `text-versioning` (decode of encode, a delta chain rebuilds the text), Usage's money and settlement arithmetic (totals conserve, never negative), USD decimal parsing, cursor encode and decode, paging (every row once, in order), `lineDiff`, `body.rules` cutting by code points, `path.rules`.
- JUDGMENT, does not pay: services, controllers, mappers, wording, state machines with a few named states. Never property-test through a scripted database.
- Do not add it everywhere. One property beside the examples, `seed` fixed, `numRuns` default, within the 500 ms limit.

### 7. Mutation testing: works, on demand

- FACT: Stryker supports Vitest 5 from 10.1.0 ([changelog](https://github.com/stryker-mutator/stryker-js/blob/master/CHANGELOG.md)); older runners matched no test under Vitest 5 and reported every mutant as survived. It always runs one thread for each worker and per-test coverage ([runner](https://stryker-mutator.io/docs/stryker-js/vitest-runner/)).
- FACT: server `*.rules.ts` and their specs are 13,034 lines. The trial made about 1.2 mutants for each line of rules.
- JUDGMENT: no gate and no score. Run it on the `*.rules.ts` files a change touches, in the built-result review, and on money, permission and paging rules once. A whole-repository run is an estimate of tens of minutes; it was not tried, and neither was Stryker inside the pnpm workspace. Cost: two dev dependencies and one config.

### 8. Coverage

Keep what exists: a floor, and reading uncovered lines in review. Google's guidance is against one mandated number as a goal ([blog](https://testing.googleblog.com/2020/08/code-coverage-best-practices.html), seen only in part). Many of our uncovered branches are `?? ''` fallbacks no input reaches.

## 2. What is missing or worthless: ten rules files, ten services

Read from coverage (run in the primary checkout, output held outside it) and the source. An uncovered branch may be covered by an integration case; that was not checked.

| File                        | Gap                                                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `line-diff.rules`           | **Real.** Too-long later text and the exact limit (finding 1); no statement for the limit                  |
| `rate-limit.rules`          | **Real.** A request with no user id is counted in one shared `account:` bucket; no case                    |
| `request-outcome.rules`     | An unlisted route and an unknown method are not run here                                                   |
| `proposal-problem.rules`    | The wording for an unknown body reason and for a bad title path is not run                                 |
| `checkout.rules`            | `url ?? ''` answers a redirect to an empty address; no case. Decide: refuse it or drop the fallback        |
| `settlement.rules`          | The "attempt is not an estimate" guard is not run                                                          |
| `classify.rules`            | Two fallbacks not run                                                                                      |
| `path.rules`                | The `not-string` answer is not run (types forbid it: delete or test)                                       |
| `page.rules`, `quote.rules` | None. These are the model                                                                                  |
| `story-reading.service`     | **Real.** A permitted reader asking for a passage that does not exist (line 156) is not run                |
| `attempt.service`           | **Real.** The cap is never checked (finding 1); a missing attempt in two commands (lines 246, 471) not run |
| `settlement.service`        | **Real.** `attempt_missing` after the lock (line 207) not run                                              |
| `checkout.service`          | Lost commit passes on any error; resuming through Stripe (lines 160, 180) partly not run                   |
| `model-call.service`        | An erased scope at insert and a text store that returns no id are not run                                  |
| `document-text.service`     | The "text is missing" errors are not run                                                                   |
| `search.service`            | A refused ranking and a missing body are not run                                                           |
| `migration.service`         | Stubs its own method (finding 1)                                                                           |
| `spending-control.service`  | An account that cannot be adjusted (line 239) not run                                                      |
| `story-access.service`      | Three methods only forward and are not run; service structure rule 9 forbids forwarding services           |

## 3. Divergence

| Question                    | Variants (files)                                                                                                        | The single answer                                  | Why                                             |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------- |
| `test` or `it`              | `test` 477; `it` 122 (all of story-play, model-execution)                                                               | `test`                                             | Majority; a title is a sentence without "it"    |
| `describe`                  | none 574; `describe` 25 (story-play 12, billing 7)                                                                      | none                                               | One file is one subject; the file name says it  |
| Title after the IDs         | `ID text` most; `ID: text` 343 titles (models, worker); `ID, ID` 31                                                     | `ID ID text`                                       | Majority                                        |
| Order inside the file       | header comment 194 of 547, of those "Specification" 167; helpers between cases                                          | header, imports, values, builders, `setup`, tests  | One reading order                               |
| Function that makes subject | `setup`, `serviceOver`, `serviceOf`, `made`, `host`, `grep`, module-level `new`                                         | `setup(given)`, returns an object                  | One name to look for                            |
| Data builders               | literals; `xRow()`; `rowOf(table, …)`; `make…`/`create…`                                                                | `make<Noun>(changes)`                              | Defaults plus what the case cares about         |
| Where shared helpers live   | `test/fixtures/` (keep); the same helper copied between units                                                           | unit's `test/fixtures/`; across units, one export  | Testing already forbids a second copy           |
| Doubles                     | `stub<T>()` (api, worker), typed literal, `Reflect.set` 82 uses, `vi.spyOn` 138, `vi.fn` 2                              | section 4 order                                    |                                                 |
| Equality                    | `assert.equal`, `deepEqual`, `partialDeepStrictEqual` 15, `assert.ok(a === b)` 175, `assert.ok(a.includes(b))` 126      | `toBe`, `toStrictEqual`; `toMatchObject` on errors | A failing `ok` shows nothing                    |
| Errors                      | bare 82; regex 51; predicate helpers copied (`code`, `refusal`)                                                         | name class and code, or whole value                | Finding 1                                       |
| "Does not throw"            | `doesNotThrow`/`doesNotReject` 41; just call it                                                                         | just call it                                       | A throw already fails                           |
| Table of cases              | `for` inside a case (common); `test` inside `for` 27 (18 files); `test.each` 5                                          | `test.each` with object rows                       | Each row is reported; the trace check reads it  |
| Arrange, act, assert        | run together; `serviceOver(x).service.f()` inside the assertion                                                         | three blocks, one blank line between               | The act is visible                              |
| Time                        | injected `NOW`; `Date.now()` / `new Date()` 22 (11 files); `vi.useFakeTimers` (25 files) with cleanup written each time | a fixed instant, injected                          | Deterministic                                   |
| Ids                         | fixed strings; `id(n)`; `randomUUID` 7 (6 files)                                                                        | fixed strings                                      | Deterministic                                   |
| File length                 | median 78 lines; 31 over 400; largest 1,332                                                                             | 400, split the source when the spec cannot fit     | See the lint table: owner of thresholds decides |

## 4. Proposed rule text

For [testing](../../../../.agents/rules/testing.md), a new section "The form of a unit spec".

### The parts, in this order

1. A header of one to four lines: `// Specification: <what> (<IDs>).` Then what is replaced, and where the rest is proven.
2. Imports.
3. Values shared by several cases, `const`; plain data in capitals.
4. `make<Noun>(changes)` builders.
5. One `setup(given)` function, when there is something to construct.
6. Cases. Nothing else follows the first case except more cases and their tables.

### Cases

- Every case is `test` from `vitest`. No `it`, no `describe`, no hooks.
- A title is the statement IDs, separated by spaces, then the behavior in present tense: who or what, does what, when. No colon after the IDs. No method name, no issue name.
- Every case of a unit with a requirement set cites at least one ID.
- One case proves one behavior. Several assertions about one outcome belong together.
- A case is three blocks, in this order, with one blank line between: arrange, act, assert. No comments that name them. Act is one statement. A case with nothing to arrange has two blocks.
- No `if`, `switch`, `try` or loop in a case.
- A value that decides the outcome is written in the case. A value that does not is a builder's default.
- Variants of one behavior are one `test.each` over objects, its title naming the field that differs. A row carries data, never a flag that changes what is asserted. Never call `test` inside a loop.
- `setup` returns an object with the subject under the name of its class and every double the case may ask. Each case calls it; nothing is shared that a case can change.

### Assertions

- A value: `toBe` for a primitive or identity, `toStrictEqual` for everything else.
- Expected values are written out. Never copy them from the answer, and never compute them the way the code does.
- A refusal returned as a value: the whole value. A thrown error: `toThrow`/`rejects.toStrictEqual` with its class and code or message. Never an error matcher with no argument.
- A part of an error or a log record: `toMatchObject`. Text: `toContain`, `toMatch`.
- Absence is proven beside presence: a case that asserts "no secret in the log" also asserts the line that was written.
- No snapshots. A generated file of record (`openapi.json`) is compared with the file, and written only by a command.

### Doubles

- Use the first that fits: the real object; the owning package's fake; the scripted database, for orchestration; `stub<T>()` for a wide type of which the case uses a few members; an object literal typed by the `Pick` the constructor takes.
- `vi.spyOn` only for a global of the platform (`Date.now`, `process`, `console`). Never on the subject or on a module of this repository. No `vi.mock`. `vi.fn` only to stand for a callback.
- Check that a call was made only when the call is the effect: something leaves the unit (a message, a paid call, a write). Then assert the whole list of calls. Never check calls of a read.
- A double that is not an existing fake refuses what the case did not expect.
- No assertion of type: not `as`, not `as object as`. `satisfies` is allowed.
- One copy of a helper. Across units it is exported: `must`, `stub` and `nextTurn` from `@offscreen/config/testing` (a new export, so a requirements change of Config).

### Time, ids, chance

- An instant is a constant and reaches the code through its clock. A timer is `vi.useFakeTimers`, restored by the shared setup.
- An id is a fixed string. No `random…`, no `Date.now()`, no real waiting.

### Canonical spec of a rules file

The three below are slightly shortened from specs that ran under Vitest 5.1.2 on a copy of the units outside the checkout (13 cases passed).

```ts
// Specification: how a page of a listing is bounded and continued (DC-40 DC-87).
import { expect, test } from 'vitest';
import { clampLimit, splitPage } from './page.rules.js';

test.each([
  { asked: undefined, held: 100 },
  { asked: 0, held: 1 },
  { asked: 1, held: 1 },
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

### Canonical spec of a service

```ts
// Specification: what a feature check answers (ENT-2 ENT-17). The service runs over its real
// repository and a scripted database. The rows it reads are proven in test/integration.
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { FeatureRepository } from './feature.repository.js';
import { FeatureService } from './feature.service.js';

const ASKED = { userId: 'user-1', feature: 'live_writing' };
const READ_STATE = /^select .* from "entitlement_feature"/;

/** The account's stored state of the feature, as the database returns it. */
function makeStateRow(changes: { held?: boolean } = {}) {
  return {
    user_id: ASKED.userId,
    feature: ASKED.feature,
    held: true,
    version: 1,
    updated_at: '2026-12-01T00:00:00Z',
    ...changes,
  };
}

function setup(script: readonly ExpectedStatement[] = []) {
  const { db, statements } = scriptedDatabase(script);
  const service = new FeatureService(new FeatureRepository());
  return { service, db, statements };
}

test.each([
  { when: 'the last change revoked it', rows: [makeStateRow({ held: false })] },
  { when: 'it was never changed', rows: [] },
])('ENT-2 a feature is not held when $when', async ({ rows }) => {
  const { service, db } = setup([{ statement: READ_STATE, answer: rows }]);

  const check = await service.checkFeature(db, ASKED);

  expect(check).toStrictEqual({ status: 'denied', reason: 'feature_not_held' });
});

test('ENT-17 an empty user is refused before anything is read', async () => {
  const { service, db, statements } = setup();

  const check = await service.checkFeature(db, { ...ASKED, userId: '' });

  expect(check).toStrictEqual({ status: 'denied', reason: 'invalid_input' });
  expect(statements).toStrictEqual([]);
});
```

### Canonical spec of a controller

```ts
// Specification: what the catalogue's profile list asks of Storyteller and answers (API-1 API-20).
import type { Database } from '@offscreen/db';
import type { StorytellerServices } from '@offscreen/storyteller';
import { expect, test } from 'vitest';
import { operations } from '../../../test/fixtures/controller-replies.js';
import { stub } from '../../../test/fixtures/stub.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { CatalogueController } from './catalogue.controller.js';

const USER = 'user-1';
const request = stub<AuthenticatedRequest>({
  user: { id: USER, name: 'Ada', email: 'ada@example.com', ownerTag: 't' },
});

function setup() {
  const list = operations();
  const pins = operations();
  const db = stub<Database['db']>({});
  const controller = new CatalogueController(
    stub<Database>({ db }),
    null,
    stub<StorytellerServices>({
      reading: stub<StorytellerServices['reading']>({
        listSelectable: list.later('listSelectable'),
      }),
      pins: stub<StorytellerServices['pins']>({
        findDefault: pins.later('findDefault'),
      }),
    }),
  );
  return { controller, db, list, pins };
}

test("API-1 the profiles are listed as the session's user", async () => {
  const { controller, db, list, pins } = setup();
  list.reply.value = { items: [] };
  pins.reply.value = { status: 'unavailable' };

  const answer = await controller.profiles(request, { selectable: 'true' });

  expect(answer).toStrictEqual({ default: null, items: [] });
  expect(list.calls).toStrictEqual([['listSelectable', db, USER, {}]]);
});

test('API-20 a cursor Storyteller refuses is answered as an invalid request', async () => {
  const { controller, list } = setup();
  list.reply.value = { status: 'invalid_cursor' };

  const listing = controller.profiles(request, {
    selectable: 'true',
    cursor: 'spent',
  });

  await expect(listing).rejects.toStrictEqual(
    new RefusalError('invalid_request'),
  );
});
```

`toStrictEqual` on the error compares its `code` too (a wrong code failed the case in the trial).

### The other kinds

| Kind                      | What differs from the above                                                         |
| ------------------------- | ----------------------------------------------------------------------------------- |
| mapper, codec             | As rules. Input literal, the whole output with `toStrictEqual`                      |
| schema                    | `test.each` of accepted and of refused values; each limit at the bound and one past |
| state                     | A new object per case; the act may be several calls, in order                       |
| tool, activities          | As a service; arguments as the runtime passes them                                  |
| guard, middleware, filter | As a controller; the request and response come from the unit's exchange fixture     |
| client (spec beside it)   | Only what it calculates; no socket. The rest is an integration test                 |

## 5. Lint

Measured with a configuration held outside the repository over `src/**/*.spec.ts`, `scripts/**/*.spec.ts` and `test/public/*.test.ts` of every server unit (599 files), syntax only. "Plugin" is [`@vitest/eslint-plugin`](https://github.com/vitest-dev/eslint-plugin-vitest) 1.6.29, not installed today. **Nothing below is on today**, except as said. All apply to `**/*.spec.ts` only.

| Sentence                              | Rule and options                                                                                                                           | Violations (files) | Verdict                                                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ | -------------------------------------------------------------------------------------------------- |
| Only `test`; no `it`                  | `no-restricted-imports` `paths: [{name:'vitest', importNames:['it','describe','beforeEach','beforeAll','afterEach','afterAll','assert']}]` | 122 (122)          | Take; codemod                                                                                      |
| No `describe`                         | the same                                                                                                                                   | 24 (24)            | Take                                                                                               |
| No hooks                              | the same                                                                                                                                   | 12 (10)            | Take                                                                                               |
| No colon after IDs                    | `vitest/valid-title` `{mustNotMatch:{test:['^(?:[A-Z]{2,5}-\\d+,? )*[A-Z]{2,5}-\\d+[:,]', '…']}}`                                          | 343 (44)           | Take; codemod                                                                                      |
| Every case cites an ID                | `check:trace`, untraced made blocking for server units with a set                                                                          | 34, and tools 51   | Take (a check, not lint)                                                                           |
| No `node:assert`                      | `no-restricted-imports` of `node:assert`, `node:assert/strict`                                                                             | 8,619 calls        | With the owner's yes                                                                               |
| Only strict, full equality            | `vitest/prefer-strict-equal`; `vitest/valid-expect`                                                                                        | after conversion   | Take                                                                                               |
| Every error is named                  | `vitest/require-to-throw-message`                                                                                                          | 82 today (43)      | Take after conversion; until then `no-restricted-syntax` on one-argument `assert.rejects`/`throws` |
| No condition in a case                | `vitest/no-conditional-in-test`, `vitest/no-conditional-expect`                                                                            | 2 (2)              | Take                                                                                               |
| No `test` inside a loop               | `no-restricted-syntax` `ForOfStatement > BlockStatement > ExpressionStatement > CallExpression[callee.name='test']`                        | 27 (18)            | Take                                                                                               |
| Never a second title                  | `vitest/no-identical-title`                                                                                                                | 0                  | Take                                                                                               |
| No focused, skipped, commented case   | `vitest/no-focused-tests`, `no-disabled-tests`, `no-commented-out-tests`                                                                   | 0                  | Take. Focus is already refused by `allowOnly: false`                                               |
| Every case asserts                    | `vitest/expect-expect` `{assertFunctionNames:['expect*','expect.**']}`                                                                     | 32 (19)            | Take; a helper that asserts is named `expect…`                                                     |
| No `vi.mock`                          | `no-restricted-syntax` on `vi.mock`, `vi.doMock`                                                                                           | 2 (2)              | Take; the two specs of the stubs state why on the line                                             |
| No clock or chance                    | `no-restricted-syntax` on `new Date()`, `Date.now()`, `Math.random`; imports of `randomUUID`, `randomBytes`                                | 22 (11); 7 (6)     | Take                                                                                               |
| No import of built code               | `no-restricted-imports` `patterns:['**/dist/**']`                                                                                          | 4 (4)              | Take for specs; `test/public` imports by package name                                              |
| No assertion of type                  | add `TSObjectKeyword` to `NO_DOUBLE_ASSERTION` (on today, finds 0)                                                                         | 2 (2)              | Take. All `as` except `as const`: 20 (13)                                                          |
| No manual timer restore               | the shared setup restores timers; ban `vi.useRealTimers`                                                                                   | 35 (26)            | Take; a Config requirement                                                                         |
| A spec is at most 400 lines           | `max-lines` `{max:400}`                                                                                                                    | 31 (31)            | **Owner** (thresholds)                                                                             |
| Spies only on globals                 | `vi.spyOn` 138 (59)                                                                                                                        | n/a                | Review: the target needs reading                                                                   |
| `toStrictEqual` beats `ok(a === b)`   | today: `assert.ok` with a comparison 175, with `includes`/`every`/`some` 126                                                               | 301                | Fixed by the codemod; then review                                                                  |
| Arrange, act, assert; builders; names | none                                                                                                                                       | not counted        | Review                                                                                             |

## 6. Size of the conversion

Cases are not rewritten; most of it is mechanical. "Weak" counts `ok` comparisons and membership, errors not named and `doesNot…`: these need a person.

| Unit                                           | Specs | `assert` calls | Colon titles | `it` files | Weak |
| ---------------------------------------------- | ----- | -------------- | ------------ | ---------- | ---- |
| story-play                                     | 90    | 1,090          | 0            | 90         | 49   |
| document-collections                           | 64    | 918            | 0            | 0          | 59   |
| apps/api                                       | 63    | 723            | 0            | 0          | 17   |
| agents                                         | 29    | 689            | 0            | 0          | 37   |
| model-execution                                | 21    | 623            | 0            | 21         | 19   |
| usage                                          | 38    | 557            | 3            | 1          | 25   |
| admin                                          | 24    | 555            | 0            | 0          | 24   |
| models                                         | 23    | 494            | 178          | 0          | 17   |
| storyteller                                    | 34    | 486            | 0            | 0          | 25   |
| apps/worker                                    | 17    | 396            | 145          | 0          | 14   |
| stories                                        | 23    | 278            | 1            | 0          | 9    |
| billing                                        | 19    | 265            | 0            | 0          | 14   |
| images, db                                     | 26    | 445            | 0            | 0          | 22   |
| text-versioning, observability, object-storage | 31    | 520            | 0            | 0          | 32   |
| authn, content-packages, temporal-payloads     | 28    | 348            | 0            | 0          | 17   |
| tools, cache, entitlements, pricing            | 16    | 232            | 0            | 1          | 17   |

Order: rule and Config export first; then the codemod (assertions, `it`, `describe`, titles) one unit per change, with its tests green before and after; then the hand work (weak assertions, `setup` and builders, blank lines); then turn each lint rule on as its count reaches zero. The gaps of section 2 are separate, test-first issues.

A codemod does not prove that a converted assertion is as strong as before: `deepEqual` to `toStrictEqual` differs in small ways. Break one expected value per unit and see it fail, and compare case counts.

## Not verified

- Stryker inside the pnpm workspace, on a whole unit or the whole repository; its time there is an estimate.
- Type checking of `expect.assert` narrowing, and of the three canonical specs (run, not compiled with `tsc` or linted).
- Whether integration cases cover the branches in section 2. Services were judged from coverage and reading, not by mutation.
- Coverage was measured in the primary checkout at `3d68490bfb`, which has the built packages; the study checkout differs from it in documents only as far as its log shows.
- Loop and title counts are pattern matches over the text. "`for` inside a case" was not counted exactly.
- Khorikov's book, _xUnit Test Patterns_ and the full Google coverage post were not read at source; their points come from the pages linked or from summaries.
