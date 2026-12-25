# Backend TypeScript, line by line, and what lint can hold

Study of 2026-12-25 at `d005de2ce6`. "FACT" was read in a linked source or counted in our code; "JUDGMENT" is mine. Counts cover 836 non-test server files (66,268 lines): `apps/api`, `apps/worker`, `packages/{foundation,platform,commerce,ai,domain}`, `tools/`; `testing/` folders excluded. Grep-based counts are approximate; lint counts are exact for that file set. Type-aware lint ran in the primary checkout at `3d68490bfb` (same source and lint config, packages built); nothing was written.

## Verdict

The large shape is already uniform: named services, `tx` first (530 of 539 methods), no `enum`, no issue IDs, no TODO, strict typed lint. The small shape is not. The same question has up to nine answers: how an outcome is returned (discriminant `kind`, `status`, `ok`, `refused`; codes in snake_case and kebab-case), how a package logs (Pino, a `(message) => void`, or `console`), what an error class looks like, what `find` and `read` promise, how configuration is read. Most of the rest (imports, return types, `async`, function form, readonly) can be held by lint with rules already installed. No new plugin is needed. The conversion is about 2,200 lint hits (about 1,400 auto-fixable or purely mechanical) plus four hand-made harmonizations: outcomes, logging, verbs, configuration.

## 1. Findings, by value

### 1. Outcomes have four shapes

- FACT: literal discriminant fields declared: `kind` 188, `status` 115, `ok` 37, `state` 25, `type` 13, `outcome` 6, `result` 1 (some are record data, not discriminants).
- FACT: Usage returns `{status:'denied', reason}` (`commerce/usage/src/transaction/refusal.rules.ts:25`), Agents `{ok:false, code}` (`ai/agents/src/context/context.types.ts:20`), Stories `{kind:'not-available'}` (`domain/stories/src/story/story.types.ts:36`), Story Play a bare value or `{refused}` told apart by `'refused' in value` (`story-play.types.ts:23`, `apps/api/src/modules/story-play/refusal.mapper.ts:5`), Storyteller `{status}` (`profiles/profile.types.ts:20`), Admin `{ok, value}|{ok, code}` (`access/admin-result.types.ts:14`).
- FACT: code values: kebab 172, snake 103. HTTP codes (`apps/api/src/http/problems/refusal.rules.ts`) and Story Play refusals are snake.
- FACT: the TypeScript handbook uses `kind` with a `never` check ([narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)). Google prefers exceptions to ad-hoc error returns ([guide](https://google.github.io/styleguide/tsguide.html)); our rules already return expected outcomes as values. That is a deliberate departure, and it stays.
- JUDGMENT: one union shape, discriminant `kind`, values in `snake_case` (the published and stored codes cannot move, so the others come to them). Success is a variant too, never a bare value. `ok` cannot name a third case; `status` and `state` already mean a record's column. A `neverthrow`-style library adds a second idiom for nothing.

### 2. Three ways to log

- FACT: hosts use the Pino `Logger`; the Worker role takes `RoleLog` (a message only, `apps/worker/src/roles/story-notices.client.ts:30`); packages call `console.*` (61 calls, 20 files, e.g. `ai/model-execution/src/calls/budget/call-budget.service.ts:192`, `commerce/billing/src/membership/membership.service.ts:95`). 23 calls build the message from data.
- FACT: Pino takes `(mergingObject, message)` and serializes `err` ([API](https://github.com/pinojs/pino/blob/main/docs/api.md)). OpenTelemetry: record a failure once, set `error.type` on span and metric alike ([recording errors](https://opentelemetry.io/docs/specs/semconv/general/recording-errors/)). Node best practices 2.7: a logger, not `console` ([list](https://github.com/goldbergyoni/nodebestpractices)).
- JUDGMENT: `console` lines carry no service, level, trace ID or redaction, against the runtime-evidence rule. Every class that logs receives `Pick<Logger, …>`; the form is `logger.warn({ attemptId }, 'settlement refused')`. Drop `RoleLog`.

### 3. Error classes

- FACT: 41 classes. Name set in the constructor 31, not set 9, class field 1 (`foundation/observability/.../telemetry-config.errors.ts:3`). Suffix `Error` 19, `Refused` 4, `Refusal` 2, none 18. The discriminating field is `code` 12, `reason` 9, a whole `outcome|refusal|answer` 6, none 16.
- FACT: the API turns a thrown value into Problem Details five ways: `RefusalError`, a `code` read structurally, `instanceof` (`AuthorityDenied`, `CodecBusyError`), `status === 'commitUnknown'`, body-parser fields (`problem.rules.ts`). `code` is our RFC 9457 extension ([RFC §3.2](https://www.rfc-editor.org/rfc/rfc9457.txt)).
- FACT: 177 `new Error` throws; `TypeError` 23. Causes: `preserve-caught-error` is already on.
- JUDGMENT: `<Subject>Error`, `readonly name`, `readonly code` (never `reason`), in `*.errors.ts`. Plain `Error` only for a broken invariant nobody catches by type. A package error that reaches HTTP carries a `code` of the refusal table; `instanceof` lists go. In the Worker: an expected outcome is returned by the Activity; a throw means "retry"; a permanent failure is `ApplicationFailure` with `nonRetryable` ([Temporal](https://docs.temporal.io/develop/typescript/failure-detection)). Ours already does this.

### 4. Verbs do not keep one promise

- FACT: function and method names by first word: read 234, find 151, to 132, is 118, list 89, create 84, decide 46, record 45, require 42, check 42, insert 41, open 34, set 34, lock 32, refuse 23, has 23, mark 21, save 21, build 18, prepare 15, assert 14, get 12, resolve 12, delete 10, compose 8, remove 6, load 3, fetch 2.
- FACT: by kind: `find` repository 101, service 37; `read` service 129, rules 47, repository 23, client 22; `list` repository 40, service 34; `decide` rules 46 only; `to` mapper 68, rules 54; `is` rules 81; `insert` repository 38 of 41; `create` module 55 of 84.
- FACT: annotated `find*` answers: `|undefined` 61, `|null` 11, arrays 13, a plain value 11.
- FACT: the get (must exist) against find (may be absent) split is the common convention, mostly stated for Java ([example](https://tuhrig.de/find-vs-get)); no TypeScript guide fixes it.
- JUDGMENT: keep the words we have; `read` is our "must be there" (234 uses; `get` would be a mass rename for nothing). Table in §3.

### 5. Small form that lint can hold

- FACT: imports: `import type` lines 1,314, inline `{ type X }` specifiers 463 hits in 212 files. Exported functions and public methods without a return type: 263. Promise-returning functions not `async`: 347. `return promise` without `await`: 165. `const f = () =>` where a declaration fits: 329. Mutable interface properties: 299. `type X = Readonly<{…}>` slipping past `consistent-type-definitions`: 52.
- FACT: Google: interfaces for object shapes, declarations for named functions, `readonly` for what is never reassigned ([guide](https://google.github.io/styleguide/tsguide.html)). typescript-eslint: `return-await` is best set to `in-try-catch` or `always`, ours is the weakest setting ([rule](https://typescript-eslint.io/rules/return-await/)); [`promise-function-async`](https://typescript-eslint.io/rules/promise-function-async/) makes a function able only to reject, never also to throw.
- JUDGMENT: take all. `always` over `in-try-catch`: one form, no context to judge.

### 6. Function inputs

- FACT: 935 functions take two parameters, 572 three, 112 four; 117 have two `string` parameters next to each other, which a caller can swap silently. `tx` is not first in 9, and in 7 of those it is optional (`commerce/billing/src/checkout/checkout.repository.ts:18`).
- FACT: Temporal recommends one object argument for Activities ([activities](https://docs.temporal.io/develop/typescript/activities/basics)); all ours with input do. Google suggests destructuring an object when call sites are unclear.
- JUDGMENT: `tx` (or `db`) first; then at most two more; two values of one primitive type go in one input object. Held by review, the four-parameter limit by the existing gate.

### 7. Configuration, time, deadlines

- FACT: nine `read…Config`/`readKeyRing` readers: some use Zod, billing, Redis and object storage check by hand; refusals are `Error` (several), `ConfigurationError` (Worker), `InvalidTelemetryConfigError`.
- FACT: clock: `clock: () => Date` 12, `() => number` 2, `now:` 3, direct `Date.now()` in 18 places (e.g. `checkout.service.ts:128`), the database clock in Usage. Instants typed `string` 35, `Date` 12, though code quality says `Date` in code.
- FACT: `AbortSignal.timeout`/`any` 11, `new AbortController` 7, hand-made `new Promise(setTimeout)` 7. Node's awaitable timers are in `node:timers/promises`.
- JUDGMENT: Zod schema in `*-config.rules.ts`, one `ConfigurationError` naming variables only. `Clock = () => Date` injected where time decides an outcome; rules take `now`; money and locks use the database clock; `performance.now()` for durations. The `string` instants need their own decision (they mirror the column mode, SQL study's matter).

### 8. Controllers, Activities, Workflows

- FACT: the three `*.activities.ts` and the Workflow file follow one shape. Outliers: illustration Activities send no heartbeat (their calls are short); two files repeat the same heartbeat loop (`attempt.activities.ts:35`, `recovery.activities.ts:23`).
- FACT: controllers map refusals four ways: `served()` (story-play), a private `valueOrRefusal` (admin), a private `switch` (billing), inline `if` chains (collections, catalogue). Handlers with a return type 15, without 25. `CatalogueController` passes `database.db` into services and reads rows in the handler (`catalogue.controller.ts:52-65`).
- JUDGMENT: a handler is: parse by pipe, call one operation, `switch` on `kind`, return. With outcomes on `kind`, each controller keeps one `answer()` method per outcome union. No database handle in a controller.

### 9. Comments

- FACT: 3,016 `/** */`, 612 `//`, 87 `/* */`. No `@param`, `@returns`, TODO or issue ID. Exported classes documented 276, bare 53. 929 comments in 178 files cite requirement IDs; all 468 distinct IDs exist in our documents. `check:trace` reads test titles only.
- FACT: Google: document top-level exports, `/** */` for users, `//` for implementation, never restate the name or type ([guide](https://google.github.io/styleguide/tsguide.html)).
- JUDGMENT: keep requirement IDs, in one form, at the end of a sentence: `(SP-50, SP-80)`. They are the only link from a line to its reason. Have `check:trace` refuse an unknown one. Issue IDs and history stay banned.

### 10. Telemetry names (small)

- FACT: metrics follow semantic conventions or `offscreen.<area>.<thing>` ([naming](https://opentelemetry.io/docs/specs/semconv/general/naming/)). Outliers: tracer `'offscreen-agent-metadata'` (`agent-tracer.client.ts:26`); span names in three styles (`'story.start'`, `'reconcile costs'`, `` `chat ${item}` ``).
- JUDGMENT: scope names `offscreen.<area>`; span names `{verb} {object}`, lowercase, as GenAI spans are; attributes `offscreen.<area>.<name>`.

## 2. Divergence table

| Question          | Variants (count, example)                                          | Single answer                                                                                  | Why                                                                      |
| ----------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Discriminant      | `kind` 188, `status` 115, `ok` 37, `refused` (story-play)          | `kind`                                                                                         | Most used; `status`/`state` are data                                     |
| Code spelling     | kebab 172, snake 103                                               | snake_case                                                                                     | Wire and stored codes are snake                                          |
| Success           | variant; bare value (story-play); `{ok,value}` (admin)             | a `kind` variant                                                                               | `switch` checks it                                                       |
| Error field       | `code`, `reason`, `outcome`, none                                  | `code` (plus typed data)                                                                       | Matches Problem Details                                                  |
| Logging           | Pino; `RoleLog`; `console` 61                                      | injected `Pick<Logger,…>`                                                                      | Evidence, redaction                                                      |
| Absent value      | `undefined` 61; `null` 11 (billing, model-execution)               | `undefined`; `null` only where column or JSON is                                               | Existing rule                                                            |
| Optional property | `?: T` 250, `?: T \| undefined` 115                                | `?: T`; add `\| undefined` only where a caller forwards a maybe-missing value                  | `exactOptionalPropertyTypes` gives them two meanings                     |
| Object type       | `interface` 466; `Readonly<{}>` alias 52                           | `interface` with `readonly` members                                                            | One form                                                                 |
| Named function    | declaration; arrow const 329 (213 in rules)                        | declaration                                                                                    | Google                                                                   |
| Return type       | 1,543 written, 268 inferred (exported)                             | written                                                                                        | Contract is visible                                                      |
| Clock             | `()=>Date`, `()=>number`, `now`, `Date.now()` 18                   | injected `Clock`                                                                               | Testable, one type                                                       |
| Config reader     | Zod; by hand; three error types                                    | Zod + `ConfigurationError`                                                                     | One refusal                                                              |
| Signal            | `signal: AbortSignal \| undefined` last (fal); inside input object | field `signal` of the input, else last parameter named `signal`                                | Findable                                                                 |
| Sleep             | `node:timers/promises`; `new Promise(setTimeout)` 7                | `node:timers/promises`                                                                         | Abortable                                                                |
| Wiring name       | `create…Services`, `…Service`, `…Parts`, `createStoryPlay`         | `create<Package>Services`                                                                      | Predictable                                                              |
| Stop a resource   | `close` 15, `stop` 7, `dispose` 5, `shutdown` 5, `destroy` 2       | `close()`, awaitable, safe twice; `destroy`/`shutdown` only where a library or Nest demands it | One word                                                                 |
| Branded IDs       | none                                                               | none                                                                                           | A brand needs casts at every boundary; input objects cover the swap risk |

## 3. Proposed rule text

**Outcomes and errors**

1. An expected outcome is returned as a union whose discriminant is `kind`. Success is one of its variants.
2. Every literal `kind` and `code` value is `snake_case`.
3. A refusal with several reasons is `{ kind: 'refused'; code: <Union> }`.
4. A `switch` on a union has a case for every member and no `default`.
5. An error class is named `<Subject>Error`, sits in `*.errors.ts`, declares `override readonly name` and, when a caller reads it, `readonly code`.
6. `throw new Error(…)` is only for a broken invariant that nothing catches by type.
7. A package error that reaches HTTP carries a `code` from the refusal table.
8. An Activity returns expected outcomes; it throws to be retried; it throws a non-retryable `ApplicationFailure` to stop.

**Functions and types** 9. `tx` or `db` is the first parameter and is never optional. 10. After it come at most two parameters. Two values of the same primitive type go in one input interface. 11. An object shape is an `interface`; every member is `readonly`; arrays are `readonly T[]`. 12. A named function is a `function` declaration. Exported functions and public methods write their return type. 13. A function that returns a promise is `async`, and returns with `return await`. 14. A missing value is `undefined`; `null` only where a column or JSON field is `null`.

**Verbs** (the first word of a function or method name)

| Verb                          | Promise                                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------------------------- |
| `find`                        | one thing or `undefined`; never `null`, never an array                                         |
| `read`                        | one thing or a view that must be there; throws if not; an absence a caller handles is a `find` |
| `list`                        | zero or more (array or page)                                                                   |
| `count`                       | a number                                                                                       |
| `insert`                      | repository: adds rows                                                                          |
| `create`                      | service: a new domain thing; client: at the outside system; module: wiring                     |
| `update` / `set`              | changes fields / replaces one setting                                                          |
| `mark`                        | moves a row to a named state                                                                   |
| `save`                        | insert or replace                                                                              |
| `delete` / `remove` / `erase` | repository rows / service takes a thing away / destroys content                                |
| `lock`                        | takes a lock in the caller's transaction                                                       |
| `require`                     | returns the thing or throws a refusal                                                          |
| `check`                       | returns a refusal or `undefined`                                                               |
| `assert`                      | throws on a broken invariant; returns nothing                                                  |
| `decide`                      | rules only: facts to one of several outcomes                                                   |
| `is` `has` `can` `may`        | returns a boolean, changes nothing                                                             |
| `to` / `build`                | converts one shape / assembles from several facts                                              |

`get`, `fetch`, `load`, `retrieve`, `lookup`, `query` are not used (a library's required name excepted). Other domain verbs (`reserve`, `publish`, `settle`) are free.

**Logging, time, comments** 15. A class that logs receives `Pick<Logger, …>`. `console` only in a process entry, before a logger exists. 16. A log call is `level({ fields }, 'fixed lowercase words')`; an error goes in `err`, when it is safe to record. 17. Rules take `now`. A class that decides by time receives `Clock`. A deadline is `AbortSignal.timeout`, joined to the caller's with `AbortSignal.any`. 18. Every exported class has a `/** */` comment saying what it is for. A function or method has one only when name and types leave something unsaid. `//` inside bodies. No `/* */`, no `@param` that repeats a type, no history, no issue ID. 19. A requirement ID stands in parentheses at the end of a sentence.

### Canonical service

```ts
import type { Db } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import type { NoteRepository } from './note.repository.js';
import { decideRename } from './note.rules.js';
import type { RenameNoteInput, RenameNoteResult } from './note.types.js';

/** Changes a note its owner may change (NT-1). */
export class NoteService {
  constructor(
    private readonly db: Db,
    private readonly notes: Pick<NoteRepository, 'lock' | 'setTitle'>,
    private readonly logger: Pick<Logger, 'info'>,
  ) {}

  async rename(input: RenameNoteInput): Promise<RenameNoteResult> {
    const result = await this.db.transaction(async (tx) => {
      const note = await this.notes.lock(tx, input.noteId);
      const decision = decideRename(note, input);
      if (decision.kind === 'renamed') {
        await this.notes.setTitle(tx, decision);
      }
      return decision;
    });
    this.logger.info(
      { noteId: input.noteId, kind: result.kind },
      'note rename decided',
    );
    return result;
  }
}
```

### Canonical rules file (`note.rules.ts`)

```ts
import type { Note, RenameNoteInput, RenameNoteResult } from './note.types.js';

export function decideRename(
  note: Note | undefined,
  input: RenameNoteInput,
): RenameNoteResult {
  if (note?.ownerId !== input.actorId) {
    return { kind: 'refused', code: 'not_found' };
  }
  return { kind: 'renamed', noteId: note.id, title: input.title };
}
```

### Canonical client

```ts
import { readRenderResponse } from './render.rules.js';
import type { RenderInput, RenderOutcome } from './render.types.js';

const DEADLINE_MS = 30_000;

/** The rendering provider's HTTP API (NT-2). */
export class RenderClient {
  constructor(
    private readonly baseUrl: string,
    private readonly send: typeof fetch,
  ) {}

  async render({ body, signal }: RenderInput): Promise<RenderOutcome> {
    const deadline = AbortSignal.timeout(DEADLINE_MS);
    const response = await this.send(`${this.baseUrl}/render`, {
      method: 'POST',
      body,
      signal: AbortSignal.any([signal, deadline]),
    });
    return await readRenderResponse(response);
  }
}
```

### Canonical controller

```ts
/** Commands on the caller's own notes (API-1). */
@ApiTags('Notes')
@Controller('notes')
@RequireOwnerTag()
export class NotesController {
  constructor(@Inject(NOTES) private readonly notes: NoteService) {}

  @Put(':noteId/title')
  @DescribeRoute({
    summary: 'Renames a note',
    answer: noteSchema,
    refuses: ['not_found'],
  })
  async rename(
    @Req() request: AuthenticatedRequest,
    @Param('noteId', { schema: uuidParam, pipes: [VALIDATE] }) noteId: string,
    @Body({ schema: renameSchema, pipes: [VALIDATE] }) body: RenameBody,
  ): Promise<AnswerOf<typeof noteSchema>> {
    const input = { actorId: request.user.id, noteId, title: body.title };
    return this.answer(await this.notes.rename(input));
  }

  private answer(result: RenameNoteResult): AnswerOf<typeof noteSchema> {
    switch (result.kind) {
      case 'renamed':
        return { id: result.noteId, title: result.title };
      case 'refused':
        throw new RefusalError(result.code);
    }
  }
}
```

### Canonical activities file

```ts
import { Context } from '@temporalio/activity';
import type { RenderService } from '../render/render.service.js';
import type { RenderResult } from '../render/render.types.js';

export interface RenderActivities {
  renderRun(input: { readonly jobId: string }): Promise<RenderResult>;
}

export function createRenderActivities(
  renders: Pick<RenderService, 'run'>,
): RenderActivities {
  return {
    async renderRun({ jobId }) {
      const signal = Context.current().cancellationSignal;
      return await renders.run({ jobId, signal });
    },
  };
}
```

A long call also heartbeats, as `attempt.activities.ts` does.

## 4. Lint

Put the new rules in one block for the server globs; the web study decides for web. Counts are hits / files in the 836 server files.

| Sentence                       | Rule and options                                                                                                                                                                                                   | On?         | Hits                   | Verdict                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- | ---------------------- | ------------------------------------------------------ |
| 11 interface members readonly  | `no-restricted-syntax`: `TSInterfaceBody > TSPropertySignature[readonly!=true]`                                                                                                                                    | no          | 299 / 42               | take                                                   |
| 11 no `Readonly<{}>` alias     | `no-restricted-syntax`: `TSTypeAliasDeclaration > TSTypeReference[typeName.name='Readonly'] > TSTypeParameterInstantiation > TSTypeLiteral`                                                                        | no          | 52 / 31                | take                                                   |
| 11 `interface`                 | `@typescript-eslint/consistent-type-definitions`                                                                                                                                                                   | yes         | 0                      | keep                                                   |
| 11 array spelling `T[]`        | `@typescript-eslint/array-type` default                                                                                                                                                                            | yes         | 0 (`array-simple`: 62) | keep                                                   |
| 11 method shapes as properties | `@typescript-eslint/method-signature-style` `property`                                                                                                                                                             | no          | 66 / 35                | take (checks parameters soundly)                       |
| 12 declarations                | `func-style ['error','declaration',{allowArrowFunctions:false}]`                                                                                                                                                   | no          | 329 / 159              | take                                                   |
| 12 return types                | `@typescript-eslint/explicit-module-boundary-types`                                                                                                                                                                | no          | 263 / 126              | take (`explicit-function-return-type`: 443, not taken) |
| 13 async                       | `@typescript-eslint/promise-function-async`                                                                                                                                                                        | no          | 347 / 125              | take, auto-fix                                         |
| 13 await                       | `@typescript-eslint/return-await ['error','always']`                                                                                                                                                               | weaker      | 165 / 56               | take, auto-fix                                         |
| imports                        | `import-x/consistent-type-specifier-style ['error','prefer-top-level']`                                                                                                                                            | no          | 463 / 212              | take, auto-fix                                         |
| imports, exports               | `consistent-type-imports` (on), `consistent-type-exports`                                                                                                                                                          | part        | 0                      | take                                                   |
| 4 exhaustive                   | `@typescript-eslint/switch-exhaustiveness-check {considerDefaultExhaustiveForUnions:false, requireDefaultForNonUnion:true}`                                                                                        | yes, weaker | 0                      | take options                                           |
| no truthiness on values        | `@typescript-eslint/strict-boolean-expressions {allowString:false, allowNumber:false, allowNullableObject:true}`                                                                                                   | no          | 91 / 55                | take                                                   |
| 5 error classes                | `unicorn/custom-error-definition`                                                                                                                                                                                  | no          | 38 / 27                | take                                                   |
| 5 only in `*.errors.ts`        | `no-restricted-syntax`: `ClassDeclaration[superClass.name=/Error$/]`, off in `*.errors.ts`                                                                                                                         | no          | 2 (approx.)            | take                                                   |
| errors                         | `unicorn/{catch-error-name,error-message,prefer-type-error,throw-new-error,prefer-optional-catch-binding}`, `preserve-caught-error` (on)                                                                           | part        | 4, 1, 3, 0, 0          | take                                                   |
| `find` never null              | `no-restricted-syntax`: `:matches(MethodDefinition[key.name=/^find/], FunctionDeclaration[id.name=/^find/]) TSTypeAnnotation.returnType TSNullKeyword`                                                             | no          | 13 / 9                 | take                                                   |
| banned verbs                   | `no-restricted-syntax`: `MethodDefinition[kind='method'][key.name=/^(get\|fetch\|load\|retrieve\|lookup\|query)([A-Z]\|$)/]` (and `FunctionDeclaration`)                                                           | no          | 21 / 17                | take                                                   |
| 15 console                     | `no-console`, off in entries                                                                                                                                                                                       | no          | 61 / 20                | take                                                   |
| 16 fixed message               | `no-restricted-syntax`: template literal with expressions as a `logger`/`console` argument                                                                                                                         | no          | 23 / 14                | take                                                   |
| sleeping                       | `no-restricted-syntax`: `NewExpression[callee.name='Promise'] CallExpression[callee.name='setTimeout']`                                                                                                            | no          | 7 / 7                  | take                                                   |
| 17 no hidden clock             | `no-restricted-properties` `Date.now`; `NewExpression[callee.name='Date'][arguments.length=0]`; rules, services, mappers                                                                                           | no          | 18 / 10, 12 / 8        | take for rules and services                            |
| env only at entries            | `no-restricted-properties` `process.env`, off in entries                                                                                                                                                           | no          | 0 outside entries      | take                                                   |
| numbers                        | `unicorn/numeric-separators-style`                                                                                                                                                                                 | no          | 47 / 22                | take, auto-fix                                         |
| free today                     | `prefer-readonly`, `explicit-member-accessibility no-public`, `default-param-last`, `object-shorthand`, `no-else-return`, `no-param-reassign`, `no-warning-comments`, `unicorn/prefer-node-protocol`; `eqeqeq` (2) | no          | 0 (2)                  | take                                                   |
| 1, 2 discriminant and spelling | a selector cannot tell a result from a row or a provider's payload (145 candidate hits)                                                                                                                            | no          | -                      | review                                                 |
| 9, 10 parameters               | `max-params` 4 (gate)                                                                                                                                                                                              | yes         | -                      | review                                                 |
| boolean names                  | `naming-convention` would hit copied keys (139 of 166 booleans lack `is`/`has`)                                                                                                                                    | no          | -                      | review                                                 |
| comments 18, 19                | `eslint-plugin-jsdoc` is not installed; not worth a new plugin                                                                                                                                                     | no          | -                      | review; ID check in `check:trace`                      |
| not taken                      | `consistent-function-scoping` (10), `no-useless-undefined` (55, fights explicit returns), `switch-case-braces` (79, taste)                                                                                         | no          |                        | -                                                      |

- All of this changes `eslint.config.mjs`, an owner-controlled file: it needs an authorized tooling issue. With no baselines, each rule is switched on in the change that clears it.
- `promise-function-async` plus `require-await` (on): a synchronous implementation of an async interface writes `async` and `return await Promise.resolve(…)`. Rare.

## 5. Size of the conversion

Hits of the taken rules with the larger counts (imports, function form, return types, async, await, readonly, aliases, method style, booleans, error classes, console, numbers). "By hand" leaves out auto-fixes and `readonly` additions.

| Unit                                     | Hits      | By hand | Files          |
| ---------------------------------------- | --------- | ------- | -------------- |
| platform/document-collections            | 278       | 66      | 58             |
| domain/story-play                        | 271       | 103     | 89             |
| apps/api                                 | 233       | 113     | 63             |
| domain/storyteller                       | 231       | 40      | 30             |
| commerce/usage                           | 164       | 59      | 35             |
| domain/admin                             | 164       | 76      | 21             |
| ai/model-execution                       | 131       | 63      | 22             |
| ai/agents                                | 113       | 52      | 29             |
| apps/worker                              | 88        | 18      | 20             |
| commerce/billing                         | 82        | 35      | 16             |
| domain/stories                           | 64        | 28      | 21             |
| ai/models                                | 55        | 36      | 22             |
| foundation/db                            | 52        | 10      | 17             |
| foundation/observability                 | 44        | 13      | 17             |
| tools/storyteller-publish, db-migrations | 77        | 43      | 15             |
| foundation/config                        | 35        | 27      | 10             |
| ai/images                                | 28        | 2       | 6              |
| all others (7 units)                     | 130       | 56      | 41             |
| **Total**                                | **2,240** | **840** | **532 of 836** |

On top, by hand, in this order:

1. **Outcomes** (`kind`, `snake_case`): Usage, Story Play, Storyteller, Agents, Admin, Billing and their callers. The largest and riskiest piece; some values are stored, returned to a model or sent to the browser. One issue per producing package, with its consumers.
2. **Logging** injection: model-execution and billing mostly; constructors and wiring change.
3. **Error classes** and HTTP mapping: about 35 classes.
4. **Verbs**: at least 47 renames or signature changes (13 `find` with `null`, 13 returning arrays, 21 banned verbs), more by review.
5. **Config readers** (9) and **clock** (about 20 sites).

Each changes unit interfaces in places, so each needs its requirement sets read first; names listed in `## Services` or `## Files` change there first.

## Not verified

- No test, build or e2e was run; no auto-fix was tried.
- Test files and `testing/` folders were not measured; rules applied to all TypeScript will hit them too. Web code was not measured.
- Which code values are persisted or published was not traced value by value.
- The `docs.nestjs.com` pages failed to load (HTTP 500); Nest statements rest on our stack rule.
- The Google guide was read for the quoted sections only.
- Retries of external SDKs, shutdown order and resource cleanup were sampled, not compared call by call.
- The canonical examples were not compiled; their names are invented.
- Verb and variant counts come from scripted syntax reading and grep; a handful of private helpers may be miscounted.
