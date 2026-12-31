# TypeScript | one way to write a file, a function, an outcome and an error

**Owns:** how server-side TypeScript is written inside a file: the order of a file, types, functions, the verbs of their names, outcomes, errors, logging, time, comments and compiler safety. **Does not own:** which kinds of file and services exist ([service structure](../../rules/service-structure.md)), SQL ([SQL](../postgres/sql.md)), Nest, Temporal and SDK mechanics ([stack server](../nest/stack-server.md)), web components and hooks ([stack web](../web/stack-web.md)), or tests ([testing](../../rules/testing.md)).

**Why it is this exact.** Two files of the same kind must differ only in what they do, never in how they are written ([engineering precision](../../rules/engineering-precision.md)). Where this file gives one form, the other forms are not a matter of taste: they are departures. [Compiler safety](#compiler-safety), naming, imports and types hold for web code too.

Every sentence is a project default (**D**) unless marked **B** ([tiers](../../rules/code-quality.md#convention-tiers)). Where the file is silent, follow the [Google TypeScript Style Guide](https://google.github.io/styleguide/tsguide.html).

**Lint holds** the order of a file and of a class, `readonly` members, named functions and their return types, `async` and `return await`, explicit conditions, the words not used, `find` without `null`, `switch` without a gap, the place of error classes, the plain ways to answer a failure with nothing, fixed log messages, `console`, hidden clocks and `process.env`. **Review keeps** the promise behind each verb, the shape of outcomes, what a comment is worth and whether an error is handled rightly.

## The order of a file

1. Imports.
2. Exported types: the inputs and results of what the file exports.
3. Local types.
4. Constants.
5. The class, or the exported functions.
6. Private helper functions, in the order they are called.

- **The class comes in this order:** fields, constructor, public methods, private methods in the order they are called.
- **One class per file,** except in `*.errors.ts`.
- **A file has no header comment.** What a file is for stands in its name and [kind](../../rules/service-structure.md#the-kinds-of-file), and in the comment on its first export.
- **A type lives with the function it belongs to.** The input or result of one function or method is declared in that file, above it. A type that no single function owns and several files use goes into `*.types.ts`.

## Names

- **Files and folders** are `kebab-case`, except names a framework demands (`page.tsx`).
- **Identifiers:** `PascalCase` for types, classes and React components; `camelCase` for functions, variables and members; `SCREAMING_SNAKE` for constants of a module that never change, and for environment variables. No `I` or `T` prefix. Acronyms are words: `userId`, `ApiClient`.
- **A copied key keeps its spelling:** a database column, a JSON field or a provider's field. A key we invent is `camelCase`.
- **A boolean reads as a question:** `isPublished`, `hasEnoughBalance`. **A quantity carries its unit:** `timeoutMs`, `amountCents`.
- **A schema and its type share a name:** `storySchema` and `type Story = z.infer<typeof storySchema>`.

### The first word of a function

The first word is a promise to the caller. The words below mean only this:

| Verb                        | Promise                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------ |
| `find`                      | One thing, or `undefined`. Never `null`, never an array                                                |
| `read`                      | One thing or view that must be there; throws when it is not                                            |
| `list`                      | None, one or many, as an array or a page                                                               |
| `count`                     | A number                                                                                               |
| `insert`                    | Repository: adds rows                                                                                  |
| `create`                    | Service: makes a new thing of the domain. Client: makes it at the other system. Module: wires services |
| `update`, `set`             | Changes several fields; replaces one value                                                             |
| `mark`                      | Moves a row to the state it names: `markRunning`                                                       |
| `save`                      | Inserts or replaces                                                                                    |
| `delete`, `remove`, `erase` | Repository: deletes rows. Service: takes a thing out of use. Service: destroys content for good        |
| `lock`                      | Takes a lock in the caller's transaction, and returns the row                                          |
| `require`                   | Returns the thing, or throws the refusal                                                               |
| `check`                     | Returns a refusal, or `undefined`                                                                      |
| `assert`                    | Throws when an invariant is broken; returns nothing                                                    |
| `decide`                    | Rules only: from facts to one of several outcomes                                                      |
| `is`, `has`, `can`, `may`   | Returns a boolean and changes nothing                                                                  |
| `to`, `build`               | Converts one shape into another; puts one together from several facts                                  |

- **Not used:** `get`, `fetch`, `load`, `retrieve`, `lookup` and `query`, except where a library demands the name. Each says no more than one of the verbs above and leaves the missing case open.
- **Verbs of the domain are free:** `reserve`, `publish`, `settle`.

## Types

- **An object shape is an `interface`,** and every member is `readonly`. An array is `readonly Item[]`. `type` is for unions, tuples and types derived from others.
- **No `enum` and no `namespace`:** a union of string literals, or an `as const` object with its derived type.
- **Model states so that a wrong combination cannot be written:** a union of variants, never a set of booleans or optional fields that exclude each other.
- **A missing value is `undefined`.** `null` appears only where a column or a JSON field is `null`, never both for one field. An optional property is `name?: Type`; `| undefined` is added only where a caller passes on a value that may be missing.
- **Time** is a `Date` in code and an ISO-8601 UTC string in JSON. **Money** is integer minor units or a decimal string, never arithmetic on a `number`.

## Functions

- **A named function is a `function` declaration.** Arrow functions are for callbacks.
- **Exported functions and public methods write their return type.** Local types are inferred.
- **A function that returns a promise is `async`,** and returns another promise with `return await`, so that its stack trace and its `try` hold. One that must answer the same promise on each call is an arrow property: `async` makes a new promise every time, also when `--fix` adds it.
- **`tx` or `db` is the first parameter** and never optional. After it come at most two more. Two values of the same primitive type go into one input interface, because the compiler cannot see them swapped.
- **A cancellation signal** is the field `signal` of the input, or else the last parameter, named `signal`.
- **Guard clauses first, then the normal path.** No nested ternary and no `else` after a `return`.
- **A condition is a boolean or an object that may be missing.** A string or a number is compared explicitly: `title === ''`, `count > 0`.

## Outcomes

- **(B) An expected outcome is returned, not thrown.** Refused, not found, conflict and limit reached are expected.
- **It is a union whose discriminant is `kind`,** and success is one of its variants, never a bare value beside the refusals.
- **Every `kind` and `code` value is `snake_case`.**
- **A refusal with several reasons** is `{ kind: 'refused', code: … }`, with `code` a union of literals.
- **A `switch` over a union has a case for every member and no `default`,** so that a new member stops the build.

`status` and `state` name a record's column, not a result. A value that is stored, published or sent to a model keeps its spelling until its contract is changed on purpose.

## Errors

- **(B) What is thrown is an `Error`,** with `{ cause }` when it wraps another. A caught value is `unknown`.
- **An error a caller tells apart is a class** named `<Subject>Error` in `*.errors.ts`, with `override readonly name` and, when callers read it, `readonly code`. A plain `new Error('…')` is only for a broken invariant that nothing catches by type.
- **What a caller needs from an error is a field of it,** such as the names of refused settings. No code reads a fact back out of a message: the text may change, and it may hold a value that must not travel.
- **A package error that reaches HTTP** carries a `code` of the API's refusal table, so the API maps codes and never lists classes.
- **(B) No error is swallowed** into `null`, `undefined` or `[]`. It is logged once, where it is handled, and not again on its way up.

## Logging

- **A class that logs receives its logger** through the constructor: `private readonly logger: Pick<Logger, 'warn'>`. `console` is only for a program's entry before a logger exists, and for a command-line tool's own output.
- **A log call is an object of fields and one fixed message** in lowercase words: `logger.warn({ attemptId }, 'settlement refused')`. No value is built into the message. An error goes into `err`, and only when it is [safe to record](../nest/stack-server.md#observability).

## Time and waiting

- **Rules take `now`.** A service that decides by time receives `Clock`, a `() => Date`, through its constructor. Money and locks use the database's clock.
- **A duration** is measured with `performance.now()`.
- **A deadline** is `AbortSignal.timeout(ms)`, joined to the caller's signal with `AbortSignal.any`. A pause is `setTimeout` from `node:timers/promises` with that signal.

## Imports and exports

- **`import type` on its own line** for what is only a type. No `type` inside braces.
- **Named exports only,** except a default export a framework demands. No `export *` from an entry point.
- **Another package by its name,** never by a relative path ([P5](../../../docs/architecture/solution-strategy.md#p5-public-surfaces-are-deliberate)). **The own package by the file that holds the thing,** never by the package's own `index.ts`.
- **Only a program calls `process.exit`** and starts with a shebang; a library does neither. **Only a program's entry reads `process.env`.**

## Comments

- **Every exported class has a `/** */` comment** that says what it is for. A function or method has one only when its name and types leave something out: a guarantee, a side effect, a condition.
- **Inside a body, `//` says why:** an order that matters, a trap, why the simpler way is wrong. In a long operation, one short line per phase.
- **A requirement ID stands at the end of the sentence it explains,** in parentheses: `(SP-50, SP-80)`. No issue ID, no history, no `TODO`: a pending thing is a work item.
- **No comment repeats the name, the type or the code.** No `/* */`, no `@param` that repeats a parameter.

## Compiler safety

- **(B) The compiler is a correctness boundary.** Do not weaken `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` or `noImplicitOverride`. Do not use `@ts-ignore`, `any`, `!`, an unchecked `as` or `eslint-disable` to silence a design problem. A double assertion (`x as unknown as T`, also through `any` or `never`) and `x as never` are lint errors: they tell the compiler nothing it can check. Narrow with a guard or a schema, or give the dependency the narrow type the code uses; a test fake then satisfies it by its shape.
- **(B) Disabling a rule of the correctness boundary is itself an error:** `@typescript-eslint/no-explicit-any`, `no-non-null-assertion`, `no-unsafe-*`, `ban-ts-comment`, `no-deprecated` and `n/no-unsupported-features/*`. A necessary exception to a project default covers the smallest site and says why.
- **(B) A value from outside is `unknown` until a schema has read it:** provider and model JSON, tool requests, HTTP bodies, stored JSON. Read it at the boundary and pass typed values inward. A type assertion is not validation.
- **(B) Authority stays visible.** Permissions, tenant and story scope, locks, idempotency, retries and spending limits are seen where they are enforced, not hidden behind a helper's name.

## The model

A service and the rules it asks. Every other service and rules file looks like these two.

```ts
import type { Db } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';

import type { NoteRepository } from './note.repository.js';
import { decideRename } from './note.rules.js';
import type { RenameDecision, RenameInput } from './note.rules.js';

/** Changes a note, for the participant who owns it (NT-1). */
export class NoteService {
  constructor(
    private readonly db: Db,
    private readonly notes: Pick<NoteRepository, 'lockNote' | 'setTitle'>,
    private readonly logger: Pick<Logger, 'info'>,
  ) {}

  async renameNote(input: RenameInput): Promise<RenameDecision> {
    const decision = await this.db.transaction(async (tx) => {
      const note = await this.notes.lockNote(tx, input.noteId);
      const decided = decideRename(note, input);
      if (decided.kind === 'renamed') {
        await this.notes.setTitle(tx, decided);
      }
      return decided;
    });
    this.logger.info(
      { noteId: input.noteId, outcome: decision.kind },
      'note rename decided',
    );
    return decision;
  }
}
```

```ts
import type { Note } from './note.types.js';

export interface RenameInput {
  readonly noteId: string;
  readonly actorId: string;
  readonly title: string;
}

export type RenameDecision =
  | {
      readonly kind: 'renamed';
      readonly noteId: string;
      readonly title: string;
    }
  | { readonly kind: 'refused'; readonly code: 'not_found' | 'title_empty' };

export function decideRename(
  note: Note | undefined,
  { actorId, title }: RenameInput,
): RenameDecision {
  if (note?.ownerId !== actorId) {
    return { kind: 'refused', code: 'not_found' };
  }
  if (title === '') {
    return { kind: 'refused', code: 'title_empty' };
  }
  return { kind: 'renamed', noteId: note.id, title };
}
```
