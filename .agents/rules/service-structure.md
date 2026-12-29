# Service structure | named services, injected dependencies, one kind per file

**Owns:** the one structure all server-side logic has: the lists of a package's services and files, the kinds of file, what each may do, how a service is written and wired, how things are named, and what an agent does with code that does not comply. **Does not own:** which package or app a responsibility belongs to ([architecture boundaries](architecture-boundaries.md)), how the code inside a file is written ([TypeScript](typescript.md)), queries and tables ([stack data](stack-data.md)), Nest and Temporal mechanics ([stack server](stack-server.md)), or test kinds and stubs ([testing](testing.md)).

**This is not negotiable.** It is a binding owner decision for every package and for `apps/worker` logic: new code, changed code, any client, any role, any size of change. "The code next to it does it differently", "it is only a small function" and "a function is simpler here" are not reasons. A violation in new or changed code is a **High** finding. Only the owner grants an exception, for a named file.

**Why.** An engineer who opens a package must see from its file names what it does, open one service, and read an operation as a sequence of steps. All logic is one of a few ordinary kinds of work, so each kind has one place and one shape.

**Where it applies.** All logic in the server-side packages and in the Worker. React components and hooks in `packages/web/` follow [stack web](stack-web.md); controllers, guards and modules in `apps/api` follow [Nest's own structure](stack-server.md#nestjs-appsapi). Repository scripts and tests are not services. [The file list](#the-file-list) applies wider: to every package and app, web packages included.

## The service list

**A package's services are decided before they are written, and its requirement set names every one.** A requirement says what the package must accomplish; the service list is its parts list. Without it, code splits until nobody can say what a part is for.

The `## Services` section of `REQUIREMENTS.md` holds one row per service:

| Column          | Holds                                                                              |
| --------------- | ---------------------------------------------------------------------------------- |
| Service         | The class name in a code span; `(not built)` after it until it exists              |
| Responsible for | Its one responsibility in a sentence a newcomer understands                        |
| Statements      | The statement IDs it carries out, as `XX-1, XX-4 to XX-6`; no ID is in two rows    |
| May call        | The services it may be given through its constructor, or `none`; never in a circle |
| Not its job     | The nearest thing a reader might expect of it                                      |

- **As few services as the responsibilities allow.** Each beyond the first has a reason a reader can check: a different consumer, a different transaction, or a size no reader could hold. "The constructor had too many parameters" is not one. **A package with more than eight says in the section's first lines why it is still one package.**
- **A service with five or six constructor dependencies says why,** in one line below the table: what each extra one is for and why nothing else should own it.
- **A service is a responsibility, not an operation.** `AttemptService` reserves, authorizes and releases. A class with one public method that another service calls is a private method, a rule or a query of its caller, unless it is a real boundary such as a transaction runner.
- **The owner approves the list and every change to it,** before the code. Adding, splitting, merging or renaming a service starts with an edit to this section. `pnpm check:trace` refuses a service file no row names.
- **Every statement of required behavior has one owning service,** or the section says it holds for the package as a whole.

## The file list

**A package's inside is specified, not left to whoever builds it.** A microwave's specification does not stop at the buttons: it names every component, what it is for, what it connects to and what it must not do. Otherwise all microwaves would behave alike and each would be a different tangle inside. Two engineers given the same requirement set must arrive at the same files. When a set does not say which files exist and why, the set has failed, whatever the code looks like.

The `## Files` section of `REQUIREMENTS.md` follows `## Services` and holds two tables. Paths are relative to the unit's `src/`.

| Folder table    | Holds                                                                                                                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Folder          | The path in a code span, ending in `/`; `./` is `src/` itself                                                                                                                                                             |
| Holds           | The one thing the folder is about                                                                                                                                                                                         |
| May import from | The folders of this package its files may import, types included, as code spans; or `none`, or `every folder`. Never in a circle, except that entry folders (such as `public/`) and `testing/` may use the wiring in `./` |

| File table    | Holds                                                                                                                                                                                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| File          | The path in a code span; `(not built)` after it until it exists                                                                                                                                                                                    |
| Its job       | What the file is responsible for: the class, decisions, records or shapes it holds, and the statements it carries out where that helps                                                                                                             |
| Must not hold | The nearest thing somebody would be tempted to put there, and the file where it belongs. Naming only the general limit of its [kind](#the-kinds-of-file) is not enough, except for an entry, a schema or a types file, where nothing nearer exists |

- **Every source file has one row:** rules, mappers, types, tables, entries and `testing/` included. Test files have none; a unit spec [sits beside its file](testing.md#where-a-test-file-sits) and needs no row.
- **The list is written before the code.** Adding, removing, renaming, moving or repurposing a file starts with an edit here, in the requirement commit. The owner approves services and folders; files inside an approved folder are proposed by the developer and judged in review.
- **A row must justify its file.** If its job cannot be told apart from its neighbour's, the two are one file. If the job needs "and" between unrelated things, it is two. "Shared types" or "helpers for X" is not a job.
- **It specifies parts, not lines.** Private functions, local names and the steps of a method stay out, so a change inside a file needs no edit here.
- **It is the package's only map.** The README links it and keeps no second list of files.
- `pnpm check:trace` refuses a file no row names, a row without its file, an empty cell and an import the folder table does not allow. It cannot judge whether a job is well cut or a file keeps to it; the reviewer does.
- **A set without the section is unfinished,** and the check names it. Its package gets the section when it is next reshaped, before that work starts; until then, new files there are listed with the change that adds them in its work item.

## The kinds of file

Every source file is one kind, and its suffix says which. The suffix is a promise: the file does that and nothing else.

| File                            | Its one job                                                                                                     | Shape                                                                                                                           | Must not                                                                                     |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `*.service.ts`                  | One listed responsibility: its operations as readable steps, in its transaction                                 | Class, injected constructor                                                                                                     | Write SQL, call a provider SDK, hold a long decision inline                                  |
| `*.repository.ts`               | Reads and writes this package's tables                                                                          | Class, injected constructor                                                                                                     | Decide a business outcome, open a transaction, call a service                                |
| `*.client.ts`                   | Talks to one external system (model provider, payment, object storage)                                          | Class, injected constructor                                                                                                     | Know our business rules                                                                      |
| `*.server.ts`                   | Answers requests from the network where no framework does, such as the Worker's health checks                   | Class, injected constructor                                                                                                     | Decide what it answers: it asks what it was given; be used in `apps/api`, where Nest answers |
| `*.middleware.ts`               | One thing done to every request before Nest routes it, only in `apps/api`                                       | Class that implements Nest's `NestMiddleware`, injected constructor; a plain function when it needs nothing, as Nest recommends | Decide a business outcome; do what a guard, a pipe or a filter does                          |
| `*.codec.ts`                    | Encodes and decodes Temporal payloads                                                                           | Class that implements Temporal's `PayloadCodec`, injected constructor                                                           | Be used for any other conversion: that is a mapper; hold business logic                      |
| `*.tool.ts`                     | One tool an agent can call: its description, its input, and the service call behind it                          | Class, injected constructor                                                                                                     | Hold the logic the tool triggers                                                             |
| `*.rules.ts`                    | Decides, calculates or validates from plain values                                                              | Pure functions of one topic                                                                                                     | Do I/O, read the clock, or generate identifiers                                              |
| `*.mapper.ts`                   | Converts one shape to another                                                                                   | Pure functions of one topic                                                                                                     | Decide or fetch                                                                              |
| `*.schema.ts`                   | Runtime schemas and the types inferred from them                                                                | Declarations                                                                                                                    | Hold logic                                                                                   |
| `*.table.ts`                    | One table, named as the file is; or the column types and checks that tables share                               | Declarations                                                                                                                    | Hold logic                                                                                   |
| `*.types.ts`                    | Types and constants shared by several files of one feature                                                      | Declarations                                                                                                                    | Collect unrelated types                                                                      |
| `*.errors.ts`                   | The errors a feature throws                                                                                     | `Error` classes                                                                                                                 | Hold logic                                                                                   |
| `*.workflow.ts`                 | A Temporal workflow: order, timers, retries                                                                     | Functions Temporal requires                                                                                                     | Do I/O or hold business logic                                                                |
| `*.activities.ts`               | Temporal activities: each calls one service method and passes on the cancellation signal and execution identity | One `create…Activities(services)` function                                                                                      | Hold business logic; send heartbeats, which `apps/worker` does                               |
| `*.state.ts`                    | State that lives for one operation: a cancellation, a tally, a stream in progress                               | Small class, created per operation                                                                                              | Call a repository or a provider; outlive its operation                                       |
| `*.entry.ts`                    | Where a separate thread or process starts                                                                       | Statements that call a service                                                                                                  | Hold logic                                                                                   |
| `*.module.ts`                   | Creates the package's services and connects them                                                                | One `create…` function                                                                                                          | Hold logic                                                                                   |
| `index.ts`, `public/*.index.ts` | The package's public surface; a re-exporting entry with no folder of its own is `public/<entry>.index.ts`       | Named exports                                                                                                                   | Hold logic                                                                                   |

- **No other kind exists.** When something fits none of them, first ask which two kinds it mixes and split it. If it is truly a new kind, raise it with the owner; do not invent a suffix or leave the file without one.
- **`pnpm check:trace` refuses** a file without a kind, a function beside the class of a class file, a class file without a class, a function in a schema or types file, and an import a repository, rules or mapper file must not have ([what it reads](../../docs/system/engineering-environment.md)). A helper that needs no field is a private method, a rule or a mapper function; a function that returns a schema is a rule.
- **Folders are nouns, files are kinds.** **A folder is a subject, not an operation:** `profiles/`, never `creating-a-profile/` and `changing-a-profile/`. Services about one subject share its folder, with their repositories, rules and schemas beside them; [where that folder sits](#where-a-folder-sits) follows from who uses it. A folder without a service holds one shared mechanism (`money/`, `meters/`) or the entries (`public/`), never leftovers. **A folder whose only file re-exports is not allowed:** that entry is `public/<entry>.index.ts`. An entry with code of its own beside or in it, such as `testing/`, `schemas/` or `db/tables/`, keeps its folder. The one exception is `server/` in a web package, which keeps server code out of the browser. Folders never import each other in a circle; where joining two subjects would make one, they stay apart, each named after its own subject. The few fixed folders are listed in [architecture boundaries](architecture-boundaries.md#packages--standard-internal-shape). No `services/`, `repositories/`, `helpers/` or `shared/` folder.
- **A kind appears only when there is something in it.** A two-line decision stays in a private method, and one service normally has one repository, one rules file and one schema file. Do not create an empty mapper or a repository with nothing to read.

### Where a folder sits

The tree under `src/` shows how the services belong together. A reader who opens the package sees its few subjects, not every part in one flat row.

- **The service that leads the whole package: directly in `src/`,** beside the module file, as the service that leads a group sits in the group's folder.
- **Used by one parent only: inside the parent's folder.** When a single service, or a single group, uses a subject, its folder is a subfolder there: `writing/turn/model-step/` is used by the turn and nothing else.
- **Used by several: in their closest common folder.** What two services of one group share sits in that group (`steps/admission/`); what several groups share sits directly in `src/` (`spending/`).
- **Subjects that belong to a larger one are grouped,** even when neither uses the other: `watching/` holds `progress/` and `inspection/`. The group's folder may hold the service that leads it (`writing/`) or only subfolders.
- **A group is a subject a newcomer recognizes,** such as `writing/` or `steps/`. Never `shared/`, `common/`, `core/` or a layer. When no subject covers two folders, they are not a group.
- **Do not nest for its own sake.** A package with a handful of folders needs no groups, and a folder that would hold one subfolder and nothing else is left out.
- **Each nested folder has its own row** in the folder table, with its own "May import from". An inner folder may be imported from outside its parent only when its row and the importer's row say so; when that becomes usual, the service has several users and moves up.
- **The tree is approved with the service list.** Moving a service to another folder is a change to both sections, made before the code moves.

## How a service is written

```ts
/** One provider call before its cost is known: reserved, authorized once, or released. */
export class AttemptService {
  constructor(
    private readonly attempts: AttemptRepository,
    private readonly operations: OperationRepository,
    private readonly accounts: AccountService,
  ) {}

  async reserve(tx: Tx, call: ProviderCall): Promise<Reservation> {
    const operation = await this.operations.lockOperation(tx, call.operationId);
    const earlier = await this.attempts.findByKey(tx, call.attemptKey);
    return (
      toReplayedReservation(earlier, call) ??
      (await this.reserveNew(tx, operation, call))
    );
  }

  async authorize(/* … */) {}

  async release(/* … */) {}

  private async reserveNew(/* … */) {
    /* the next level of detail, again as steps */
  }
}
```

1. **One responsibility from the [service list](#the-service-list),** with the operations that belong to it. A service named for a whole package (`StoryPlayService`) says nothing and is split.
2. **The public method is the table of contents.** It reads as named steps at one level of detail. Each step is a private method of the same service, a method of an injected one, or a rule. No raw query, provider call or multi-branch decision sits among the steps.
3. **Public methods first, then private ones in the order they are called,** so the file reads top to bottom.
4. **Everything a service needs comes through its constructor,** as `private readonly`, by the name of its role. It imports no other service to construct it and reaches for no global. **Four is the limit to design for; a service may have up to six.** The linter refuses a seventh, and a fifth in every other function and in the constructor of any other kind of file. A fifth or sixth is a finding about the design until the opposite is shown: look for dependencies that always travel together and the responsibility that should own them, move the work to the service that has the data, and change the package whose interface forces the extra dependency. Keep it only when every dependency is plainly the service's own job and getting under four would invent a service without a job; the reason then stands below the service table. Never pack dependencies into one object or behind a class that only passes calls on.
5. **No bags.** No `config`, `deps`, `context` or `options` object that carries services, a transaction or a clock from function to function. That is dependency injection done by hand and hidden. Services are injected. Plain values that belong together form one typed input (`ReserveInput`), and a transaction with the lock proof that goes with it may travel as one value; neither ever carries a service.
6. **No state of a request in a field.** One instance serves many callers at once. The actor, the transaction and the input are parameters, never fields. A field is a dependency, fixed configuration or a limit the whole process shares. State that lives for one operation is an object of a `*.state.ts` class created for that operation.
7. **The outermost service owns the transaction.** It opens it and passes `tx` as the first parameter to the repositories and services that take part. A service that joins one takes `tx` and never opens, commits or retries it. Locks and their order stay visible in the steps. Splitting a file never moves a read outside the lock that protects it.
8. **Reuse without a new service.** Logic two services need is a rule, a repository method, or a method of the listed service whose responsibility it is, injected where the list allows it. A new service for it needs a new row first. Never copied, and never exported from the middle of another service's file.
9. **No service that only forwards,** no base class, no inheritance between services, no static-only class, no decorator. A concrete class is injected directly; an `interface` exists only for a real boundary (a dependency another package or environment supplies). Where a unit test passes a fake, the parameter names the methods used, `Pick<StoryRepository, 'create' | 'findForPlayer'>`, because a class with private fields accepts no other object; never cast a fake.

**Decisions are rules.** A decision with more than one outcome lives in `*.rules.ts` as a pure function from facts to a result, and the service acts on it ([separate deciding from fetching](testing.md#separate-deciding-from-fetching)). These are functions because they have no dependencies to inject; they are grouped by topic in a named file, never scattered one per file. A rule takes values: never `tx`, a service or a callback. A function that returns an object of closures is a class in disguise and is written as one.

**Wiring.** Each package has one `create<Package>Services` function in its `<package>.module.ts` that returns `<Package>Services` and constructs its services with `new`, in dependency order, from what the application supplies (database, clock, other packages' services). Where the API and the Worker supply different things, each has its own `create…` function there, and one more creates the parts both use. The `create<Package>Services` function is the one entrance to the package's services: it returns only those that another package or an app calls, and the others stay inside. Packages use no container and import nothing from Nest, because the Worker uses them too. `apps/api` binds the result to Nest providers; `apps/worker` hands it to its activities.

## Names

The [tired-engineer test](code-quality.md#the-tired-engineer-test) applies. In addition:

- **A class is a noun with its kind:** `StoryRepository`, `AttemptService`. **A method is a verb phrase** whose first word keeps its [promise](typescript.md#the-first-word-of-a-function): `openFirstStep`, `findStoryForPlayer`. **A decision reads as one:** `decideRetry`, `canPublish`.
- **Banned as names of functions, methods and files,** because alone they say nothing (`runAttempt` is fine, `run` is not): `body`, `run`, `handle`, `process`, `execute`, `who`, `it`, `shared`, `common`, `misc`, `stuff`, `util(s)`, `helper(s)`. A Temporal or SDK contract that demands such a name is the exception.
- **No `somethingOf`.** `allocationOf(config, mode)` hides whether it reads, computes or converts. Write `readAllocation`, `calculateAllocation` or `toAllocation`.
- **The same thing has the same name everywhere,** and two different things never share one.

## What this replaces

| Loose functions                                                                          | Service structure                                                       |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `start.ts` → `start-prompt.ts` → `start-shared.ts` → `admit.ts` → `run.ts` → `shared.ts` | One listed service with its steps, and the services it injects          |
| `export async function start(config, actor, raw)` with `config` handed on ten times      | `new AttemptService(attempts, operations, accounts)`, once, in a module |
| `async function body(funded, input)`                                                     | `private async openFirstStep(tx, player, story, input)`                 |
| `shared.ts` with types, errors, a mapper and configuration                               | `*.types.ts`, `*.errors.ts`, `*.mapper.ts`, each beside its feature     |
| An `update(table)` in the middle of an orchestration                                     | `this.attempts.markRunning(tx, attemptId, startedAt)`                   |

## Code that does not comply

The rules in this repository, this one above all, **stand above every pattern observed in the code.** Code drifts; it is evidence of what was built, never of how to build. An agent that imitates the file next door spreads the drift.

1. **Notice it.** Before you write in a file or package, compare it with this rule. Do not infer "the convention here" from the code.
2. **Never copy it.** New operations in a package that does not comply yet are written as services from the first line, with a module to create them, even when every neighbour is a loose function. How often a pattern occurs gives it no standing.
3. **Reshape what you change.** A change to an operation's steps, queries, decisions or parameters moves that operation to this structure, in a [refactoring of its own](pull-requests.md#one-pull-request-one-change) that lands just before it, or with it when the move is small, with behavior unchanged except for what was asked. Only a changed value, message or type may stay in place.
4. **Raise the rest.** Name every other violation you met, with its path, the rule it breaks and what should replace it: in your handoff if you are a developer or reviewer, to the owner if you speak with them. Whoever coordinates records it in the open work item that owns that package's conversion, else where [a finding](github-issues.md#what-gets-an-issue) goes. Silence about a violation you saw is itself a finding.
5. **When a rule and the code disagree about behavior,** the requirements decide, not the code and not this rule. When a rule itself looks wrong, say so and argue; until the owner changes it, follow it.

## Review

A reviewer opens the package cold, without the author's explanation, and answers: from the file list and the file names alone, what does it do, and does each file do only what its row says? Which file holds the operation? Can the operation be retold from the public method? Each "no" is a finding.

These are **High**: a service or file that is not on its list, a row its class or file does not keep to, or a row so vague that it would fit another file; a new or changed operation that is not a service; a file without a kind, or doing another kind's job; a bag of dependencies handed through calls; request state in a field; a violation copied from existing code; a violation seen and not raised.
