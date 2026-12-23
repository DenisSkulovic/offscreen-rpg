# Agents

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** Cross-package policy: [security boundaries](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution). This README is the source map, realization and known gaps; it is not a second requirement owner.

`@offscreen/agents` runs one admitted agent task over injected ports and returns a closed outcome. It has no root export. The source map below was inspected at `cdfa111c1` plus AGT-SIMP-04.

| Subpath | Safe in | Public surface |
| --- | --- | --- |
| `./turn` | Temporal Workflow and Node | `createTurnService` (`TurnService.takeTurn`) and its definition, admission, limit, port and outcome types; `assembleModelContext`, `CONTEXT_CAPS` and the context types; the execution definition types |
| `./composition` | Node only | `composeAgent` and its input, result and binding types; `bindLocalTool`, `createToolServices` (`settlement`, `workspaceTools`), `LocalToolRefusal` and the invocation types; `WORKSPACE_TOOLS_CONFIG`, `MASTRA_TOOL_VERSION` |

Tool invocation takes structured JSON input only: the generation port delivers parsed `JSONValue` arguments, and there is no raw-text entry point.

Dependencies: `ai` (types only in `./turn`), `zod`, `@mastra/core` 1.82.0 (composition only).

## Source map

| Mechanism | Start at |
| --- | --- |
| Turn loop: answers, batch acceptance, context growth | `src/turn/turn.service.ts` `TurnService` |
| Planning a step and the generation request | `src/turn/step.service.ts` `StepService` |
| Admitting and running a batch through the tool port | `src/turn/tool-batch.service.ts` `ToolBatchService` |
| Wiring of the turn | `src/turn/turn.module.ts` `createTurnService` |
| State of one turn; budget and final-step planning; effects and result byte limits | `src/turn/turn.state.ts`, `budget.state.ts`, `effects.state.ts` |
| Admission of definition, task, limits and initial context | `src/turn/admission.rules.ts`, `limits.rules.ts` |
| Batch refusal, answer meaning, failure codes, corrections of a broken turn rule | `src/turn/step.rules.ts`, `corrections.rules.ts` |
| Outcome codes and shape; port types | `src/turn/outcome.types.ts`, `ports.types.ts` |
| Initial context and caps | `src/context/model-context.rules.ts` `assembleModelContext`, `CONTEXT_CAPS` |
| Response acceptance and tool-result messages | `src/context/response.rules.ts`, `json-copy.rules.ts`, `tool-result.mapper.ts` |
| Execution definition and its validation | `src/composition/definition.types.ts`, `definition.rules.ts` |
| Composition: collisions, narrowing, descriptor identity, own-name lookup | `src/composition/composition.rules.ts` `composeAgent`, `tool-descriptor.mapper.ts`, `agent-bindings.service.ts` |
| Invocation contract: settlement, effect sink, refusals, input checks | `src/tools/invocation-settlement.service.ts`, `effect-sink.state.ts`, `settlement.rules.ts`, `input-check.rules.ts` |
| Local tool | `src/tools/local.tool.ts` `LocalTool`, created by `bindLocalTool` |
| Mastra Workspace file and skill bindings | `src/tools/workspace-tool.service.ts`, `mastra.tool.ts`, `mastra-input.rules.ts` |
| The `move_file` tool on the filesystem's `moveFile` | `src/tools/move-file.tool.ts` |
| Pinned Workspace configuration, provider tracking, Mastra refusals | `src/tools/pinned-workspace.rules.ts`, `provider-calls.state.ts`, `mastra-refusal.rules.ts` |
| Canonical JSON (comparison and digests) | `src/canonical-json.mapper.ts` |

**Effect keys.** A turn names the effect of call `n` as `<turnId>:e<n>` and step `n` as `<turnId>:s<n>` (AGT-44). Story Play persists both and parses the ordinal back from the key.

**Token accounting.** Each step observation reports its token usage. The turn sums it and offers each step only the remainder. A count a step does not report is charged as everything the step was offered (AGT-36 to AGT-38).

**Mastra bindings.** `bindFileTools` binds `read_file`, `write_file`, `edit_file`, `list_files`, `delete`, `grep` and `move_file` (Agents' own tool on the filesystem's `moveFile`, since Mastra has none); `bindSkillTools` binds `skill` and `skill_read`. Every Workspace must be built with `WORKSPACE_TOOLS_CONFIG`. A per-call filesystem proxy notes entry into any mutating method. With no owner fact, a call that entered none is a known no-effect, and one that entered a mutation is `unknown`. Mastra's own refusal classes map to recoverable codes. Any other error goes through the host's `refusalOf` mapping, given at binding. The proxy also remembers a host refusal that a read swallowed, and the call then returns it (AGT-64, AGT-65). Agents names no host error class (AGT-71).

## Consumers

| Consumer | Kind | Uses |
| --- | --- | --- |
| [Story Play](../../domain/story-play/README.md) writer | Production source and tests | `createTurnService` in `src/writing-a-passage/storyteller-turn.service.ts`; `composeAgent` in `turn-preparation.service.ts`; `bindLocalTool`, `createToolServices` and `LocalToolRefusal` with its `refusalOf` in `src/workspace/` and `src/attempt/`; `assembleModelContext` and `CONTEXT_CAPS` for the next step's input. Tool terminal `submit` only. From the turn outcome it reads `code`; each step reports its token usage. |

No API, Web or Worker source imports Agents directly; the Worker reaches it through Story Play.

## Realization and known gaps

- **Integrated through Story Play.** Story Play runs the turn as Workflow code, covered by Story Play's own suites. This package's tests are provider-free and in-process. Funded execution is not established here; see Story Play and [STATUS](../../../STATUS.md).
- **Custody is persisted by the consumer.** The Mastra bindings return custody (AGT-62); Story Play's effect records keep the intent digest and tool version, not the raw or effective input digests. That gap is Story Play's.
- **History compatibility.** Serialized turn data and port order are recorded in Story Play's Workflow history. A change to the context caps, the step request or the outcome changes Story Play's composition digest, which refuses admissions made under the old runtime (AGT-72).

## Build and test

`pnpm --filter @offscreen/agents build`, `typecheck` and `test:unit`. Tests import compiled `dist/`. Fixtures in `test/fixtures/` are not exported.

Every test titled with statement IDs is a specification test of those statements; tests without IDs are implementation tests.

| Test file | Statements |
| --- | --- |
| `turn.test.mjs` | AGT-1 to AGT-20, AGT-26 to AGT-38, AGT-44, AGT-46, AGT-67, AGT-68 |
| `model-context.test.mjs` | AGT-21 to AGT-25, AGT-74 |
| `composition.test.mjs` | AGT-39 to AGT-43, AGT-75 |
| `local-tool.test.mjs` | AGT-47 to AGT-57, AGT-76 |
| `workspace-tools.test.mjs` | AGT-58 to AGT-66 |
| `turn-closure.test.mjs` | AGT-69 |

AGT-45 and AGT-70 to AGT-72 are verified by inspection; AGT-73 by analysis over the limit statements' tests.
