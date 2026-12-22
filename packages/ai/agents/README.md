# Agents

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** Cross-package policy: [security boundaries](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution). This README is the source map, realization and known gaps; it is not a second requirement owner.

`@offscreen/agents` runs one admitted agent task over injected ports and returns a closed outcome. It has no root export. The source map below was inspected at `cdfa111c1` plus AGT-SIMP-04.

| Subpath | Safe in | Public surface |
| --- | --- | --- |
| `./turn` | Temporal Workflow and Node | `runTurn` and its definition, admission, limit, port and outcome types; `assembleModelContext`, `CONTEXT_CAPS` and the context types; the execution definition types |
| `./composition` | Node only | `composeAgent` and its input, result and binding types; `bindLocalTool`, `settleInvocation`, `LocalToolRefusal` and the invocation types; `workspaceToolBindings`, `skillToolBindings`, `WORKSPACE_TOOLS_CONFIG`, `MASTRA_TOOL_VERSION` |

Tool invocation takes structured JSON input only: the generation port delivers parsed `JSONValue` arguments, and there is no raw-text entry point.

Dependencies: `ai` (types only in `./turn`), `zod`, `@mastra/core` 1.82.0 (composition only).

## Source map

| Mechanism | Start at | Lines |
| --- | --- | --- |
| Turn loop: steps, answers, batches, serial tool calls | `src/turn/run-turn.ts` `runTurn` | 299 |
| Admission of definition, task, limits and initial context | `src/turn/admission.ts` `admit` | 100 |
| Step, attempt and token budget; final-step planning | `src/turn/budget.ts` `Budget` | 121 |
| Effect keys, applied/unresolved/not-invoked lists, result byte limits | `src/turn/effects.ts` `Effects` | 90 |
| Batch admission, answer meaning, failure codes, final instructions | `src/turn/step-rules.ts` | 134 |
| Corrections of a broken turn rule | `src/turn/corrections.ts` | 45 |
| Running an admitted batch through the tool port | `src/turn/run-calls.ts` | 80 |
| Admitted limits | `src/turn/limits.ts` `resolveTurnLimits` | 105 |
| Outcome codes and shape; port types | `src/turn/outcome.ts`, `src/turn/ports.ts` | 141 |
| Initial context and caps | `src/context/model-context.ts` `assembleModelContext`, `CONTEXT_CAPS` | 121 |
| Response acceptance and tool-result messages | `src/context/response.ts` `acceptResponse`, `toolResultMessage` | 230 |
| Execution definition and its validation | `src/composition/definition.ts` `validateExecutionDefinition` | 190 |
| Composition: descriptor identity, collisions, narrowing, own-name lookup | `src/composition/compose.ts` `composeAgent` | 137 |
| Invocation contract: effect sink, refusals, settlement, input checks | `src/tools/invocation.ts` `settleInvocation`, `LocalToolRefusal` | 234 |
| Local tool binding | `src/tools/local-tool.ts` `bindLocalTool` | 100 |
| Mastra Workspace file and skill bindings | `src/tools/workspace-tools.ts` `workspaceToolBindings`, `skillToolBindings` | 289 |
| Mastra tool shape check | `src/tools/mastra-tool.ts` | 23 |
| The `move_file` tool on the filesystem's `moveFile` | `src/tools/move-file-tool.ts` | 43 |
| Pinned Workspace configuration, provider tracking, Mastra refusals | `src/tools/mastra-provider.ts` `WORKSPACE_TOOLS_CONFIG`, `ProviderCalls` | 157 |
| Canonical JSON (comparison and digests) | `src/canonical-json.ts` | 18 |

Physical lines, 2,518 in all. Every module is within the structure limits, with no suppressions.

**Effect keys.** `runTurn` names the effect of call `n` as `<turnId>:e<n>` and step `n` as `<turnId>:s<n>` (AGT-44). Story Play persists both and parses the ordinal back from the key.

**Token accounting.** Each step observation reports its token usage. `runTurn` sums it and offers each step only the remainder. A count a step does not report is charged as everything the step was offered (AGT-36 to AGT-38).

**Mastra bindings.** `workspaceToolBindings` binds `read_file`, `write_file`, `edit_file`, `list_files`, `delete`, `grep` and `move_file` (Agents' own tool on the filesystem's `moveFile`, since Mastra has none); `skillToolBindings` binds `skill` and `skill_read`. Every Workspace must be built with `WORKSPACE_TOOLS_CONFIG`. A per-call filesystem proxy notes entry into any mutating method. With no owner fact, a call that entered none is a known no-effect, and one that entered a mutation is `unknown`. Mastra's own refusal classes map to recoverable codes. Any other error goes through the host's `refusalOf` mapping, given at binding. The proxy also remembers a host refusal that a read swallowed, and the call then returns it (AGT-64, AGT-65). Agents names no host error class (AGT-71).

## Consumers

| Consumer | Kind | Uses |
| --- | --- | --- |
| [Story Play](../../domain/story-play/README.md) writer | Production source and tests | `runTurn` inside `attemptWorkflow` (`src/workflows/attempt.workflow.ts`, `src/writing/run.ts`); `composeAgent`, `bindLocalTool`, `settleInvocation`, the Mastra bindings with its `refusalOf` and `LocalToolRefusal` in `src/writing/`; `assembleModelContext`, `CONTEXT_CAPS` in `src/writing/policy.ts` and `composition-digest.ts`. Tool terminal `submit_proposal` only; it drops the Mastra `grep` for its own. From the turn outcome it reads `code` and `notInvoked`; its step activity reports token usage on each observation. |

No API, Web or Worker source imports Agents directly; the Worker reaches it through Story Play.

## Realization and known gaps

- **Integrated through Story Play.** Story Play runs `runTurn` as Workflow code, covered by Story Play's own suites. This package's tests are provider-free and in-process. Funded execution is not established here; see Story Play and [STATUS](../../../STATUS.md).
- **Custody is persisted by the consumer.** The Mastra bindings return custody (AGT-62); Story Play's effect records keep the intent digest and tool version, not the raw or effective input digests. That gap is Story Play's.
- **History compatibility.** Serialized turn data and port order are recorded in Story Play's Workflow history. A change to the context caps, the step request or the outcome changes Story Play's composition digest, which refuses admissions made under the old runtime (AGT-72).

## Build and test

`pnpm --filter @offscreen/agents build`, `typecheck` and `test` (`node --test test/unit/*.test.mjs`). Tests import compiled `dist/`. Fixtures in `test/fixtures/` are not exported.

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
