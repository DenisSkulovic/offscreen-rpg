# Agents

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** Accepted architecture and cross-package policy: [Agents technical contract](../../../docs/technical/platform/agent-core.md). This README is the source map, realization and known gaps; it is not a second requirement owner.

`@offscreen/agents` runs one admitted agent task over injected ports and returns a closed outcome. It has no root export. Inspected at `main` `19de59dea` (2026-12-09); the code-line counts and the A02 entries below reflect the A02 change on base `444f66b69`.

| Subpath | Safe in | Public surface |
| --- | --- | --- |
| `./turn` | Temporal Workflow and Node | `runTurn`; port and outcome types; `assembleModelContext`, `CONTEXT_CAPS`; the execution definition types and `validateExecutionDefinition`; `resolveTurnLimits`, `fixtureTurnLimits` |
| `./composition` | Node only | `composeAgent`, `describeTool`; `bindLocalTool`, `createLocalToolInvoker`, `settleInvocation`, `LocalToolRefusal`; `workspaceToolBindings`, `skillToolBindings`, `WORKSPACE_TOOLS_CONFIG`, `MASTRA_TOOL_VERSION`, `AUTHORITY_DENIED_MARKER` |

Dependencies: `ai` (types only in `./turn`), `zod`, `@mastra/core` 1.82.0 (composition only).

## Source map

| Mechanism | Start at | Code lines* |
| --- | --- | --- |
| Turn loop: admission, phases, batch preflight, serial tool execution, terminal acceptance | `src/turn/run-turn.ts` `runTurn` | 487 |
| Outcome codes, sticky stop, effect lists | `src/turn/outcome.ts` `createOutcomeRecorder`, `TURN_CODE_STATE` | 170 |
| Admitted limits | `src/turn/limits.ts` `resolveTurnLimits` | 117 |
| Port and seam types | `src/turn/ports.ts` | 54 |
| Model context: one trusted user wrapper, complete active-task call/result groups, aggregate bounds, continuation marker | `src/context/message-window.ts`, `assemble-model-context.ts` | 594 |
| Execution definition (tool descriptors, terminal, ceilings) and its validation | `src/composition/definition.ts` `validateExecutionDefinition` | 165 |
| Composition: descriptor identity, collisions, narrowing, process-local bindings | `src/composition/compose.ts` `composeAgent`, `describeTool` | 111 |
| Local tool binding and effect classification | `src/tools/local-tool.ts` `bindLocalTool`, `settleInvocation` | 428 |
| Mastra Workspace file and skill bindings | `src/tools/workspace-tools.ts` `workspaceToolBindings`, `skillToolBindings` | 522 |
| Export lists | `src/turn/index.ts`, `src/composition/index.ts` | 82 |

\* Lines holding at least one TypeScript token, counted with the TypeScript scanner (comments and blank lines excluded): 2,730 code lines, 2,947 physical lines, after the A01 change on `c359f5b92` (2,980 and 3,213 before it).

**Effect keys.** `runTurn` names the effect of call `n` as `<turnId>:e<n>` and step `n` as `<turnId>:s<n>`. Story Play persists both and parses the ordinal back from the key, so the format is a contract ([requirements](REQUIREMENTS.md#required-behavior)).

**Mastra bindings.** `workspaceToolBindings` binds `read_file`, `write_file`, `edit_file`, `list_files`, `delete` and `grep`; `skillToolBindings` binds `skill` and `skill_read`. Every Workspace must be built with `WORKSPACE_TOOLS_CONFIG`. A per-call filesystem proxy notes entry into any mutating method. With no owner fact, a call that entered none is a known no-effect, and one that entered a mutation is `unknown`. The same proxy remembers a denied or busy read that Mastra swallowed. `intentSha256` is the SHA-256 of canonical `{tool, toolVersion, raw}`. Mastra error classes map to refusals only when the effect is known to be none; an authority refusal is recognized by its name and `AUTHORITY_DENIED_MARKER`.

## Consumers

| Consumer | Kind | Uses |
| --- | --- | --- |
| [Story Play](../../domain/story-play/README.md) writer | Production source | `runTurn` inside `attemptWorkflow` (`src/workflows/attempt.workflow.ts`, `src/writing/run.ts`); `composeAgent`, `bindLocalTool`, `settleInvocation`, the Mastra bindings and `LocalToolRefusal` in `src/writing/`; `assembleModelContext`, `CONTEXT_CAPS` in `src/writing/policy.ts`. Tool terminal `submit_proposal` only; it drops the Mastra `grep` for its own. From the turn outcome it reads only `code` and `notInvoked`; its file-tool wrappers read `InvocationResult.custody`. |
| Models | Test specimens | `test/integration/agent-turn*`, `test/integration/durable/`: text and object terminals, `composeAgent`, `fixtureTurnLimits`, durable Workflow specimen |
| Agent delegation design | Design specimen | `work/designs/open/agent-delegation/specimens/` (not run by the package gate) |

No API, Web or Worker source imports Agents directly; the Worker reaches it through Story Play.

## Realization and known gaps

- **Integrated, not operationally accepted.** Story Play runs `runTurn` as Workflow code in source on `main`, covered by Story Play's own suites. This package's tests are provider-free and in-process. Funded execution and operational acceptance are not established here; see Story Play and [STATUS](../../../STATUS.md).
- **Cumulative token limits are not enforced.** `runTurn` (`src/turn/run-turn.ts`, the `remaining` field of each `StepRequest`) passes `maxCumulativeInputTokens` and `maxCumulativeOutputTokens − finalOutputTokens` unchanged on every step and never subtracts observed usage, so retransmitted input and earlier output are not counted against the admitted allowance. Story Play uses only the per-step output figure and the deadline. This violates the [cumulative bounds](REQUIREMENTS.md#bounds); the accounting owner is undecided.
- **Third-party custody is partly recorded.** The Mastra bindings return `InvocationResult.custody`; Story Play's wrappers (`writing/tools/file-reads.ts` `settledFileRead`, `file-writes.ts` `recordedFileWrite`) and the per-call workspace (`writing/compose.ts`) pass `intentSha256` and `toolVersion` into `story_play_tool_effect` (`writing/tool-effects/records.ts` `recordEffect`) and `working_receipt`. Against the [custody requirement](REQUIREMENTS.md#required-behavior):
  - **Pinned version:** persisted as `tool_version` on every effect row.
  - **Intent identity:** persisted as `input_digest` (and `working_receipt.intent_sha256`) for settled reads, refused writes and applied mutations. It is not recorded by the binding for an `unknown` outcome, and `not_invoked` rows (`activities/create-activities.ts` `recordNotInvoked`) use a different digest, `sha256(toolName + "\n" + JSON(input))`, in the same column.
  - **Raw input identity:** not persisted as a digest. The raw input itself is in the stored step result (`writing/steps/generate-step.ts`, `storeResult` of the accepted proposals), so the digest is derivable while that body is not erased.
  - **Effective validated input:** missing. `effective_input_digest` receives the intent digest because no caller supplies `effectiveInputSha256`; the effective input is not stored and cannot be derived from immutable records without re-running the pinned schema.
- **Outcome classification.** The `denied` status groups `invalid-admission`, `invalid-proposal` and `duplicate-conflict` with `effect-denied`; only `effect-denied` is an authority refusal. A context refusal after tools ran, including refused provider continuation state, maps to `invalid-proposal` unless it is a size refusal, so context incompatibility is not distinguished from a bad proposal. `cleanup-unconfirmed` is unreachable: `quarantine()` is only called together with `unresolvedEffect()`, which `finish` checks first; the settled-lifecycle rule for completion is carried by the unresolved-effect check.
- **A01 and A02 are realized.** The owner ratified both on 2026-12-09. A02: the model context is the authorized initial context in one trusted user wrapper (`mission`, `input`, `environment`, `approvedProcedures`) followed by every accepted message of the active task; generic previous-task history (`CompletedTurn`, the `completedTurns`, `historyOmitted` and `scopeRef` admission fields, the history caps and refusal codes, and the wrapper's `previousTurnsOmitted` flag) is removed, and an oversized active context is refused with `context-limit`, never truncated. A01: an agent's execution definition is its authorized tool descriptors (name, contract version, kind, descriptor digest and bytes), its terminal and its ceilings, carried in `TurnDefinition` with the instructions and context caps; `composeAgent` builds it with the process-local bindings. Attachments, contributions, skill references, the manifest and `resolveBindings` are removed. Composition integrity is the consumer's: Story Play binds the actual descriptors into each admission's composition digest and checks it before binding a Run, before a retry opens a new operation and at every writer lookup (see its README).
- **Unused exports.** Nothing outside the package imports `createLocalToolInvoker`, `validateExecutionDefinition`, `resolveTurnLimits`, `createOutcomeRecorder`, `TURN_CODE_STATE`, `WRAP_UP_INSTRUCTION`, `DEFINITION_CAPS`, `TOOL_NAME_PATTERN`, `buildToolResultMessage` or `AUTHORITY_DENIED_MARKER`; only tests call `LocalToolBinding.invokeText`.
- **History compatibility.** Serialized turn data and port order are recorded in Story Play's Workflow history; Story Play pins its Worker deployment and records drain obligations in its README.

## Build and test

`pnpm --filter @offscreen/agents build`, `typecheck` and `test` (`node --test test/unit/*.test.mjs`). Tests import compiled `dist/`; run `pnpm build:clean` after deleting sources. Fixtures in `test/fixtures/` are not exported.

| Test file | Covers |
| --- | --- |
| `turn-core.test.mjs` | Turn loop over scripted ports: limits, phases, terminals, sticky stops, cancellation, `notInvoked` |
| `turn-closure.test.mjs` | The compiled `./turn` closure has no Node built-ins, no runtime `ai`, Zod, YAML, Temporal or Mastra import, and no composition or tool module |
| `model-context.test.mjs` | Context validation, group completeness, continuation marker, prior-turn window |
| `composition.test.mjs` | Composition order, collisions, narrowing, descriptor identity, definition validation |
| `local-tool.test.mjs` | Input refusal, effect-fact sink, classification, cancellation, projection |
| `workspace-tools.test.mjs` | Mastra bindings: config pinning, unknown keys, write tracking, swallowed reads, custody |
