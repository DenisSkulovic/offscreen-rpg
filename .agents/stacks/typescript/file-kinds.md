# Kinds of file | server-side TypeScript

**Owns:** the kinds of file of server-side code, named by suffix, with the form of each and what it must not do. **Does not own:** the services and folders that hold them ([service structure](../../rules/service-structure.md)), or the code inside a file ([TypeScript](typescript.md)).

## The kinds of file

Every source file is one kind, and its suffix is a promise: the file does that and nothing else. `Class` alone or `Class implementing …` in the column Shape means a class with an injected constructor.

| File                            | Its one job                                                               | Shape                                      | Must not                                                            |
| ------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------- |
| `*.service.ts`                  | One listed responsibility, its operations as readable steps               | Class                                      | Write SQL, call a provider SDK, hold a long decision inline         |
| `*.repository.ts`               | Reads and writes this package's tables                                    | Class                                      | Decide a business outcome, open a transaction, call a service       |
| `*.client.ts`                   | Talks to one external system (model provider, payment, object storage)    | Class                                      | Know our business rules                                             |
| `*.server.ts`                   | Answers network requests where no framework does                          | Class                                      | Decide what it answers; be used in `apps/api`                       |
| `*.middleware.ts`               | One thing done to every request before Nest routes it, only in `apps/api` | Class implementing `NestMiddleware`        | Decide a business outcome; do what a guard, a pipe or a filter does |
| `*.codec.ts`                    | Encodes and decodes Temporal payloads                                     | Class implementing `PayloadCodec`          | Do another conversion: that is a mapper; hold business logic        |
| `*.tool.ts`                     | One agent tool: its description, input and service call                   | Class                                      | Hold the logic the tool triggers                                    |
| `*.rules.ts`                    | Decides, calculates or validates from plain values                        | Pure functions of one topic                | Do I/O, read the clock, generate identifiers                        |
| `*.mapper.ts`                   | Converts one shape to another                                             | Pure functions of one topic                | Decide or fetch                                                     |
| `*.schema.ts`                   | Runtime schemas and the types inferred from them                          | Declarations                               | Hold logic                                                          |
| `*.table.ts`                    | One table, or the column types and checks tables share                    | Declarations                               | Hold logic                                                          |
| `*.types.ts`                    | Types and constants shared by several files of one feature                | Declarations                               | Collect unrelated types                                             |
| `*.errors.ts`                   | The errors a feature throws                                               | `Error` classes                            | Hold logic                                                          |
| `*.workflow.ts`                 | A Temporal workflow: order, timers, retries                               | Functions Temporal requires                | Do I/O or hold business logic                                       |
| `*.activities.ts`               | Temporal activities; each calls one service method                        | One `create…Activities(services)` function | Hold business logic; send heartbeats                                |
| `*.state.ts`                    | State of one operation: a cancellation, a tally, a stream                 | Small class, created per operation         | Call a repository or a provider; outlive its operation              |
| `*.entry.ts`                    | Where a separate thread or process starts                                 | Statements that call a service             | Hold logic                                                          |
| `*.module.ts`                   | Creates the package's services and connects them                          | One `create…` function                     | Hold logic                                                          |
| `index.ts`, `public/*.index.ts` | The package's public surface                                              | Named exports                              | Hold logic                                                          |

- **Notes on some kinds:** a service works in the transaction it opens or is given. An activity passes on the cancellation signal and execution identity, and `apps/worker` sends the heartbeats. A server, such as the Worker's health checks, asks what it was given for each answer; in `apps/api` Nest answers. A middleware that needs nothing is a plain function. A table file is named as its table is.
- **No other kind exists.** When something fits none of them, first ask which two kinds it mixes and split it. A truly new kind goes to the owner; do not invent a suffix or leave the file without one.
- **The [statement check](../../project/PROJECT.md#commands) refuses** a file without a kind, a function beside the class of a class file, a class file without a class, a function in a schema or types file, and an import a repository, rules or mapper file must not have ([what the statement check reads](../../project/PROJECT.md#stacks)). A helper that needs no field is a private method, a rule or a mapper function; a function that returns a schema is a rule.
- **A kind appears only when there is something in it.** A two-line decision stays in a private method, and one service normally has one repository, one rules file and one schema file. No empty mapper, no repository with nothing to read.
