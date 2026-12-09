# Agents

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** Accepted architecture and cross-package policy: [Agents technical contract](../../../docs/technical/platform/agent-core.md). This README is the source map, realization and known gaps; it is not a second requirement owner.

`@offscreen/agents` runs one admitted agent task over injected ports and returns a closed outcome. It has no root export. Inspected at `main` `19de59dea` (2026-12-09).

| Subpath | Safe in | Public surface |
| --- | --- | --- |
| `./turn` | Temporal Workflow and Node | `runTurn`; port and outcome types; `assembleModelContext`, `CONTEXT_CAPS`; manifest types and `validateManifest`; `resolveTurnLimits`, `fixtureTurnLimits` |
| `./composition` | Node only | `assembleAgent`, `resolveBindings`; `bindLocalTool`, `createLocalToolInvoker`, `settleInvocation`, `LocalToolRefusal`; `workspaceToolBindings`, `skillToolBindings`, `WORKSPACE_TOOLS_CONFIG`, `MASTRA_TOOL_VERSION`, `AUTHORITY_DENIED_MARKER` |

Dependencies: `ai` (types only in `./turn`), `zod`, `@mastra/core` 1.82.0 (composition only).

## Source map

| Mechanism | Start at | Production lines* |
| --- | --- | --- |
| Turn loop: admission, phases, batch preflight, serial tool execution, terminal acceptance | `src/turn/run-turn.ts` `runTurn` | 456 |
| Outcome codes, sticky stop, effect lists | `src/turn/outcome.ts` `createOutcomeRecorder`, `TURN_CODE_STATE` | 170 |
| Admitted limits | `src/turn/limits.ts` `resolveTurnLimits` | 116 |
| Port and seam types | `src/turn/ports.ts` | 54 |
| Model context: validation, complete call/result groups, continuation marker, prior-turn window | `src/context/message-window.ts`, `assemble-model-context.ts` | 723 |
| Manifest and its validation | `src/composition/manifest.ts` `validateManifest` | 251 |
| Assembly, narrowing, binding reconstruction | `src/composition/assemble.ts` `assembleAgent`, `bindings.ts` `resolveBindings` | 242 |
| Local tool binding and effect classification | `src/tools/local-tool.ts` `bindLocalTool`, `settleInvocation` | 420 |
| Mastra Workspace file and skill bindings | `src/tools/workspace-tools.ts` `workspaceToolBindings`, `skillToolBindings` | 479 |
| Export lists | `src/turn/index.ts`, `src/composition/index.ts` | 92 |

\* Non-blank, non-comment lines; 3,361 physical lines in all.

**Effect keys.** `runTurn` names the effect of call `n` as `<turnId>:e<n>` and step `n` as `<turnId>:s<n>`. Story Play persists both and parses the ordinal back from the key, so the format is a contract ([requirements](REQUIREMENTS.md#required-behavior)).

**Mastra bindings.** `workspaceToolBindings` binds `read_file`, `write_file`, `edit_file`, `list_files`, `delete` and `grep`; `skillToolBindings` binds `skill` and `skill_read`. Every Workspace must be built with `WORKSPACE_TOOLS_CONFIG`. A per-call filesystem proxy notes entry into any mutating method. With no owner fact, a call that entered none is a known no-effect, and one that entered a mutation is `unknown`. The same proxy remembers a denied or busy read that Mastra swallowed. `intentSha256` is the SHA-256 of canonical `{tool, toolVersion, raw}`. Mastra error classes map to refusals only when the effect is known to be none; an authority refusal is recognized by its name and `AUTHORITY_DENIED_MARKER`.

## Consumers

| Consumer | Kind | Uses |
| --- | --- | --- |
| [Story Play](../../domain/story-play/README.md) writer | Production source | `runTurn` inside `attemptWorkflow` (`src/workflows/attempt.workflow.ts`, `src/writing/run.ts`); `assembleAgent`, `bindLocalTool`, `settleInvocation`, the Mastra bindings and `LocalToolRefusal` in `src/writing/`; `assembleModelContext`, `CONTEXT_CAPS` in `src/writing/policy.ts`. Tool terminal `submit_proposal` only; it drops the Mastra `grep` for its own. Reads `outcome.code` and `outcome.notInvoked` only. |
| Models | Test specimens | `test/integration/agent-turn*`, `test/integration/durable/`: text and object terminals, `resolveBindings`, `fixtureTurnLimits`, durable Workflow specimen |
| Agent delegation design | Design specimen | `work/designs/open/agent-delegation/specimens/` (not run by the package gate) |

No API, Web or Worker source imports Agents directly; the Worker reaches it through Story Play.

## Realization and known gaps

- **Integrated, not operationally accepted.** Story Play runs `runTurn` as Workflow code in source on `main`, covered by Story Play's own suites. This package's tests are provider-free and in-process. Funded execution and operational acceptance are not established here; see Story Play and [STATUS](../../../STATUS.md).
- **Unused exports.** Nothing outside the package imports `createLocalToolInvoker`, `validateManifest`, `resolveTurnLimits`, `createOutcomeRecorder`, `TURN_CODE_STATE`, `WRAP_UP_INSTRUCTION`, `MANIFEST_CAPS`, `MANIFEST_FORMAT`, `TOOL_NAME_PATTERN`, `buildToolResultMessage` or `AUTHORITY_DENIED_MARKER`. `LocalToolBinding.invokeText`, `InvocationResult.custody` and `InvocationResult.disposition` have no production reader.
- **Token settings are not cumulative.** `runTurn` passes `maxCumulativeInputTokens` and `maxCumulativeOutputTokens − finalOutputTokens` unchanged on every step ([requirements](REQUIREMENTS.md#bounds)).
- **`cleanup-unconfirmed` is unreachable.** `quarantine()` is only called together with `unresolvedEffect()`, which `finish` checks first.
- **Context refusals after tool execution** map to `invalid-proposal` (status `denied`) unless they are size refusals; this includes refused provider continuation state.
- **History compatibility.** The turn types and port order are recorded in Story Play's Workflow history; Story Play pins its Worker deployment and drains before an incompatible change.

## Build and test

`pnpm --filter @offscreen/agents build`, `typecheck` and `test` (`node --test test/unit/*.test.mjs`). Tests import compiled `dist/`; run `pnpm build:clean` after deleting sources. Fixtures in `test/fixtures/` are not exported.

| Test file | Covers |
| --- | --- |
| `turn-core.test.mjs` | Turn loop over scripted ports: limits, phases, terminals, sticky stops, cancellation, `notInvoked` |
| `turn-closure.test.mjs` | The compiled `./turn` closure has no Node built-ins, no runtime `ai`, Zod, YAML, Temporal or Mastra import, and no composition or tool module |
| `model-context.test.mjs` | Context validation, group completeness, continuation marker, prior-turn window |
| `composition.test.mjs` | Assembly, narrowing, collisions, manifest validation, `resolveBindings` |
| `local-tool.test.mjs` | Input refusal, effect-fact sink, classification, cancellation, projection |
| `workspace-tools.test.mjs` | Mastra bindings: config pinning, unknown keys, write tracking, swallowed reads, custody |
