# Agents

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** Cross-package policy: [security boundaries](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution). This README is the public surface, consumers, realization and known gaps; it is not a second requirement owner.

`@offscreen/agents` runs one admitted agent task over injected ports and returns a closed outcome, and keeps the record of its tool calls. It has no root export.

| Subpath         | Safe in                    | Public surface                                                                                                                                                                                                                                                                                                       |
| --------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `./turn`        | Temporal Workflow and Node | `createTurnService` (`TurnService.takeTurn`) and its definition, admission, limit, port and outcome types; `assembleModelContext`, `CONTEXT_CAPS` and the context types; the execution definition types                                                                                                              |
| `./composition` | Node only                  | `composeAgent` and its input, result and binding types; `bindLocalTool`, `createToolServices` (`workspaceTools`, `invocationSettlement`), `LocalToolRefusal` and the invocation types; `withStatedBound`; `cutPage`, `maxPageBytes`, `pagingNote`, `offsetArgument`; `WORKSPACE_TOOLS_CONFIG`, `MASTRA_TOOL_VERSION` |
| `./db` | Node only | `agentTurn`, `agentToolCall`, `TOOL_CALL_STATES` |
| `./persistence` | Node only | `createTurnRecords`, `createToolCallRuns` and the types of their operations |

Tool invocation takes structured JSON input only: the generation port delivers parsed `JSONValue` arguments, and there is no raw-text entry point.

Dependencies: `ai` (types only in `./turn`), `zod`, `@mastra/core` 1.82.0 (composition only), and for the record `drizzle-orm`, `@offscreen/db` and `@offscreen/text-versioning`.

## Source map

The files and the services are specified in [REQUIREMENTS.md](REQUIREMENTS.md#files).

**Effect keys.** A turn names the effect of call `n` as `<turnId>:e<n>` and step `n` as `<turnId>:s<n>` (AGT-44). Story Play persists both and parses the ordinal back from the key.

**Token accounting.** Each step observation reports its token usage. The turn sums it and offers each step only the remainder. A count a step does not report is charged as everything the step was offered (AGT-36 to AGT-38, AGT-116).

**Mastra bindings.** `bindFileTools` binds `read_file`, `write_file`, `edit_file`, `list_files`, `delete`, `grep` and `move_file` (Agents' own tool on the filesystem's `moveFile`, since Mastra has none); `bindSkillTools` binds `skill` and `skill_read`. Every Workspace must be built with `WORKSPACE_TOOLS_CONFIG`. A per-call filesystem proxy notes entry into any mutating method. With no owner fact, a call that entered none is a known no-effect, and one that entered a mutation is `unknown`. Mastra's own refusal classes map to recoverable codes. Any other error goes through the host's `refusalOf` mapping, given at binding. The proxy also remembers a host refusal that a read swallowed, and the call then returns it (AGT-63 to AGT-65, AGT-63 to AGT-154). Agents names no host error class (AGT-71).

## Consumers

| Consumer                                               | Kind                        | Uses                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------ | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Story Play](../../domain/story-play/README.md) writer | Production source and tests | In `src/writing/`: `createTurnService` and `composeAgent` in `turn/storyteller-turn.service.ts` (the Worker's wiring, `src/story-play-worker.module.ts`, hands in `createTurnService`); `createToolServices` in `turn/workspace/file.tool.ts`; `bindLocalTool` in the tools of `publication/` and `src/library/`; `withStatedBound` for the tools that take text; `cutPage`, `maxPageBytes`, `pagingNote` and `offsetArgument` in the tools that read a text in pages; `LocalToolRefusal` in `publication/submit.tool.ts`, `turn/workspace/workspace.rules.ts` (the host's `refusalOf`) and `src/tools/tool-refusal.rules.ts`; `assembleModelContext` and `CONTEXT_CAPS` for the next step's input in `publication/next-input.rules.ts`. Tool terminal `submit` only. From the turn outcome it reads `code`; each step reports its token usage. `./persistence` opens the turn in admission, records the calls of its turn and supplies the lock of its story; `./db` gives the parents of its foreign keys and read-only reads of the calls. |

[Model Execution](../model-execution/README.md) imports types only from `./turn`: the form of a step's request and answer. [`tools/db-migrations`](../../../tools/db-migrations/README.md) takes the tables from `./db`. No API, Web or Worker source imports Agents directly; they reach it through Story Play.

## Realization and known gaps

- **Integrated through Story Play.** Story Play runs the turn as Temporal Workflow code, with each model call and tool call an Activity, covered by Story Play's own suites. This package's tests are provider-free and in-process. Funded execution is not established here; see Story Play and the [README](../../../README.md#status).
- **Custody is persisted by the consumer.** The Mastra bindings return custody (AGT-62); Story Play's effect records keep the intent digest and tool version, not the raw input digest or the effective input. What of it is needed is an [open question](REQUIREMENTS.md#open-questions).
- **Work under way.** A running turn is continued by replaying its Workflow code, so a change of the step request, the order of port calls or the outcome can send it astray (AGT-72). The Worker pins a run to its build. Nothing compares the tools of a task with those admitted; that is a [known defect](../../domain/story-play/REQUIREMENTS.md#defects-to-fix).

## Build and test

`pnpm --filter @offscreen/agents build`, `typecheck` and `test:unit`. A unit specification sits beside the file it tests (`src/**/<name>.spec.ts`); shared builders are in `test/fixtures/` and are not exported. `test/public/` tests the built package: its export names, the version it exports, that composing twice over fresh module instances gives the identical definition, and what each entry loads (AGT-69, AGT-179).

Every test titled with statement IDs is a specification test of those statements; tests without IDs are implementation tests.

AGT-45, AGT-70 to AGT-72 and AGT-79 are verified by inspection.
