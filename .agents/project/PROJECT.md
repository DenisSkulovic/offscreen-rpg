# The project page

**Owns:** everything about this project that the general rules leave open: its names, places, commands, tracker and stacks, and which optional parts of the process it uses. **Does not own:** any rule that would hold in another project.

## Name and purpose

**Storyhand** (repository and package scope: `offscreen-rpg`, `@offscreen`): people write and play stories together with an AI, the Storyteller. It is not public yet. Some parts are built before their first use, on purpose: a part without a user here may be early, not dead.

## Places

| What                                                         | Where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requirements of the product, the system and each component   | [docs/product](../../docs/product/README.md), [docs/system](../../docs/system/README.md); start at the [documents](../../docs/README.md). What applications must emit: [telemetry](../../docs/system/observability-and-operability.md#telemetry). Components: `REQUIREMENTS.md` in each unit of `packages/`, `apps/`, `infra/` and `tools/` ([list](../../packages/README.md)). Product logic lives in `packages/`, apps are thin; [which units are generic](architecture.md). [Design system](../../packages/web/design-system/README.md), [time limit of a unit test](../../packages/foundation/config/REQUIREMENTS.md#unit-test-limit) |
| Architecture, its principles, decisions                      | [atlas](../../docs/architecture/README.md), [solution strategy](../../docs/architecture/solution-strategy.md), [records](../../docs/decisions/README.md). To explain the repository to a newcomer, walk the [engineering tour](../../ENGINEERING.md) and the [README](../../README.md). Examples to copy: [A controller that reads](../../apps/api/src/modules/story-play/story-reading.controller.ts), [one with commands](../../apps/api/src/modules/story-play/story-play.controller.ts), [the plan of a query](../../packages/domain/stories/test/integration/story-list-plan.integration.ts)                                         |
| Where a document or a finding belongs, and how long it lives | [Repository structure](../../REPOSITORY-STRUCTURE.md), with [where requirements live](../../REPOSITORY-STRUCTURE.md#where-requirements-live) and [durable engineering knowledge](../../REPOSITORY-STRUCTURE.md#durable-engineering-knowledge); proven operations: [capability catalog](../../infra/verification/CAPABILITIES.md)                                                                                                                                                                                                                                                                                                          |
| Local environment                                            | [Set up a fresh clone](../../docs/guides/fresh-clone-bootstrap.md), never by an improvised sequence; [requirements](../../docs/system/engineering-environment.md#local-environments), [other guides](../../docs/guides/README.md)                                                                                                                                                                                                                                                                                                                                                                                                         |

## Commands

| Meant by the rules                                                  | Here                                                                                                                                                                                                    |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Install, build                                                      | `pnpm install --frozen-lockfile`, `pnpm build`                                                                                                                                                          |
| Structure gate; its cleanup                                         | `pnpm check:structure`; the same with `--prune` ([what it blocks](structure-gate.md)); script `scripts/repo-tools/check-structure.mjs`                                                                  |
| Document check; statement check                                     | `pnpm docs:check`; `pnpm check:trace`                                                                                                                                                                   |
| Dependency rules; format; lint of one file                          | `pnpm lint:deps`; `pnpm exec prettier --check <paths>`; `pnpm lint:file --fix <file>`                                                                                                                   |
| Unit tests of the units, of the root; integration, end-to-end tests | `pnpm test:unit`, `pnpm test:unit:root`; `pnpm test:integration`, `pnpm test:e2e` ([for one unit, and what each needs](test-commands.md), [guide](../../docs/guides/testing.md))                        |
| Before the first push                                               | the structure gate, `TURBO_SCM_BASE=origin/main pnpm test:unit --affected`, `pnpm test:unit:root`                                                                                                       |
| Quick checks of a push; jobs of CI                                  | [what runs locally](../../docs/system/engineering-environment.md#what-runs-locally), [what CI runs](../../docs/system/engineering-environment.md#what-ci-runs)                                          |
| Size report; delivery report; snapshot                              | `pnpm repo:footprint --base <ref>`; `pnpm repo:delivery --since <time>`; `pnpm repo:snapshot` writes `out/offscreen-snapshot.zip`; [handoff engine](../../scripts/repo-tools/README.md#chatgpt-handoff) |

## Tracker

[Issues](https://github.com/DenisSkulovic/offscreen-rpg/issues), [milestones](https://github.com/DenisSkulovic/offscreen-rpg/milestones), and the private [board](https://github.com/users/DenisSkulovic/projects/1): number `1`, owner `DenisSkulovic`, project `Storyhand`. Reviews of work sessions: [issue 541](https://github.com/DenisSkulovic/offscreen-rpg/issues/541). Lock folder for merges: `offscreen-joins`. Area labels: `story` (writing and playing), `library` (documents and collections), `platform` (accounts, money, agents, telemetry, running the system), `tooling`.

## Sensitive areas

Beside those every project has: `apps/api/openapi.json`, workflow and event types, and paid model calls ([spending](spending.md)).

## Stacks

TypeScript, NestJS, Next.js, PostgreSQL with Drizzle, Redis and Temporal. Their rules are in the next table.

## What to load

| Task                                                                                                        | Read, beside what `AGENTS.md` names                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any TypeScript; server code                                                                                 | [TypeScript](../stacks/typescript/typescript.md), [package shape](../stacks/typescript/package-shape.md), [lint](../stacks/typescript/lint.md), [Vitest](../stacks/typescript/vitest.md); [server](../stacks/nest/stack-server.md), [Nest app](../stacks/nest/nest-app.md), [kinds of file](../stacks/typescript/file-kinds.md)                                                                                                                         |
| Tables and SQL, before you design, change or explain one                                                    | [data](../stacks/postgres/stack-data.md), [SQL](../stacks/postgres/sql.md), [query plans](../stacks/postgres/query-plans.md). See a table: `pnpm -s dev:data query '<sql or \d table>'`, read-only ([guide](../../docs/guides/database.md), [owners](../../docs/architecture/information.md))                                                                                                                                                           |
| `apps/web`, `packages/web/`                                                                                 | [TypeScript](../stacks/typescript/typescript.md), [lint](../stacks/typescript/lint.md), [Vitest](../stacks/typescript/vitest.md), [app, packages and tests](../stacks/web/next-app.md), [web](../stacks/web/stack-web.md), [web data](../stacks/web/web-data.md) for requests and streams, [web interface](../stacks/web/web-interface.md) for markup, forms and wording; what a screen shows: [experience](../skills/story-experience-design/SKILL.md) |
| A cache; a workflow, job or schedule                                                                        | [caching](../stacks/redis/caching.md), also before you refuse one; [background work](../stacks/temporal/background-work.md), [its host](../stacks/temporal/worker-host.md)                                                                                                                                                                                                                                                                              |
| A route of the API, before you design, change, call or explain one                                          | `apps/api/openapi.json`, asked with `jq`, never opened whole ([guide](../../docs/guides/api.md))                                                                                                                                                                                                                                                                                                                                                        |
| The running system; a live or paid model call                                                               | [Which source answers what](running-system.md), [observe it](../../docs/guides/development-observability.md); [spending](spending.md)                                                                                                                                                                                                                                                                                                                   |
| Work in Cursor; in ChatGPT                                                                                  | [Model policy](../../.cursor/MODEL-POLICY.md), [construction](../../.cursor/rules/execution-depth.mdc), [local infrastructure](../../.cursor/rules/project-local-infra.mdc) before you operate it; [ChatGPT](../../CHATGPT.md)                                                                                                                                                                                                                          |
| Shared story contracts; the Storyteller: its tasks, retrieval, prompts and evaluation, also as a specialist | [domain design](domain-design.md); [tuning](../skills/storyteller-tuning/SKILL.md)                                                                                                                                                                                                                                                                                                                                                                      |

## Optional parts

| Part             | Used |
| ---------------- | ---- |
| Board            | yes  |
| Goals and values | yes  |
| Milestones       | yes  |
| Work sessions    | yes  |
| Epics            | yes  |

## Replaced rules

None.

## Product words

`Storyhand`, `Storyteller`, `Storytellers`, `story`, `stories`, `passage`, `passages`, `offscreen`, `DenisSkulovic`

## Core version

Core is maintained in this repository.
