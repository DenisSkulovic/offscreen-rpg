# WVW-06 | Tasks (PLANNED; OD-1, S-1 and OD-3 approved in R2)

**Writes:** `packages/ai/agents/{src,test,README.md}`, and `packages/ai/models/test/**` (T02 skills migration; T03 discovery scenario removal only). The custodian alone edits the `package.json` dependency blocks and the lockfile.

## T01 | Remove the runtime from Agents | PLANNER-READY

- **Requires:** WVW-05 joined.
- **May write:**
  - delete `src/skills/**` and `src/turn/control-tools.ts`;
  - edit `src/turn/{index,run-turn}.ts` and `src/composition/index.ts`;
  - edit `test/unit/{turn-core,composition}.test.mjs`;
  - delete `test/unit/skills.test.mjs`.
- **Read:** `run-turn.ts:12, :48, :280–295`; `composition/index.ts:20–45`; `turn-core.test.mjs` skill cases.
- **Algorithm:**
  - Delete the rule and the import.
  - Replace the singleton test with a test asserting that `skill` calls batch like any read tool.
  - Remove the exports.
  - `assemble.ts` keeps accepting `skills: ManifestSkill[]` contributions.
- **Test:** agents `build`, `typecheck`, `test`.
- **Negative:** no dangling import (typecheck); turn-closure still passes.
- **Stop:** a consumer outside `ai/models` imports a removed symbol.

## T02 | Migrate the Models specimen tests | PLANNER-READY

- **Requires:** T01, and the custodian devDependency commit.
- **May write:** `packages/ai/models/test/integration/agent-turn.test.ts`, `test/integration/durable/activities.ts`, `test/fixtures/skills/**` (moved from agents).
- **Read:** the lines named in CHANGE; WVW-05 `skillToolBindings`.
- **Algorithm:**
  - Replace the source and activation construction with Mastra publication into an `InMemoryBlobStore`, then a composite source, then a `Workspace({skills, skillSource})`, then `skillToolBindings`.
  - Rename the scripted calls to `skill` and `skill_read`.
  - Keep each scenario's assertions.
- **Test:** `pnpm --filter @offscreen/models test`, `test:agent-turn`. `test:agent-durable` needs `TEMPORAL_CLI` and is a native rerun (acceptance lead).
- **Negative:** no scenario is removed.
- **Stop:** an assertion cannot keep its meaning. Report it to the owner.

## T03 | Remove tool discovery (S-1) | PLANNER-READY

- **DEPTH:** high: turn admission.
- **Requires:** T01.
- **May write:**
  - delete `src/composition/discovery.ts`;
  - edit `src/turn/run-turn.ts` (`:127–132`, `:199–216`), `src/composition/{manifest,assemble,index}.ts`, `src/turn/index.ts`, `test/unit/**`;
  - in Models, `test/integration/agent-turn.test.ts` (delete the scenario "3 discovery stress (10 groups x 10 tools)" at `:172–207`) and `test/integration/agent-turn/fixtures.ts` (delete the CAP discovery group-set helper at `:711` and its callers that exist only for discovery).
- **Algorithm:**
  - Exposure is the definition's authorized tool names.
  - Remove the selector, the groups, the discovery state and their manifest fields and digests (`manifest.ts:138` key list, `:162`, `:203`).
  - Batch preflight, the unknown-tool refusal and schema validation are unchanged.
- **Test:** agents `build`, `typecheck`, `test`; models `test` and `test:agent-turn`.
  - The discovery tests and the Models discovery stress scenario are deleted.
  - **Every other Models scenario stays,** with its assertions unchanged.
- **Negative:** an unauthorized tool name is still refused before dispatch; no remaining reference to `select_tool_group_v1` outside history (repo grep).
- **Stop:** a non-discovery scenario or behaviour depends on group state.

## T04 | Terminal submission tool (OD-3) | PLANNER-READY

- **DEPTH:** high: termination, limits and effects.
- **Requires:** T03.
- **May write:** `src/composition/{assemble,manifest}.ts` (terminal type and validation), `src/turn/{ports,run-turn,limits,outcome}.ts`, `test/unit/{turn-core,composition}.test.mjs`.
- **Read:** group README OD-3; `run-turn.ts:83–194`; `assemble.ts:31, :197`; `manifest.ts:34, :142, :221`; `ports.ts:8`; `outcome.ts:28–29`.

**Algorithm.**

1. **Type propagation.** `terminal: 'text' | 'object' | {tool: string}` in:
   - `assemble.ts`, where the tool must be one of the definition's own write tools;
   - `manifest.ts`: the type, the parse at `:142`, and the digest;
   - `ports.ts` `StepRequest`;
   - `outcome.ts`, which gains `submitted?: JSONValue` (the tool's projected output) beside `answer` and `object`.
2. **Limits** (`limits.ts`):
   - a tool terminal requires `submissionAttempts` (an integer from 1 to 3, writer policy 2);
   - admission refuses `maxToolAttempts < submissionAttempts + 1` and `maxSteps < submissionAttempts + 1`.
3. **Ordinary phase.** Steps may use at most `maxToolAttempts - submissionAttempts` tool attempts, and at most `maxCumulativeOutputTokens - finalOutputTokens` output tokens. A submission in the ordinary phase is allowed and consumes one of the ordinary attempts.
4. **Final phase.** The turn enters the final phase when:
   - the ordinary attempts are exhausted;
   - or `stepNumber > maxSteps - submissionAttempts`;
   - or the deadline reserve is reached;
   - or a text-only answer arrives.

   In the final phase:
   - each step exposes only the submission tool and consumes one reserved attempt;
   - the steps share `finalOutputTokens`;
   - at most `submissionAttempts` final steps run;
   - a recoverable refusal continues only while reserved attempts remain;
   - when they are exhausted, the turn ends with the existing `step-limit` outcome, and no submission is applied.
5. **Singleton.** When a batch contains the submission tool and any other call:
   - no call executes;
   - the batch's attempts are reserved and counted as usual;
   - each call receives a well-formed tool result `{kind: 'recoverable', code: 'submission-not-alone'}`, keyed by its own `toolCallId`, so the message history stays valid for the next step;
   - the turn continues.
6. **Outcome of the submission call:**
   - `ok` → `recorder.finish({submitted: output})` immediately: no further `generateStep`, and no later call in that batch, because it is a singleton;
   - `recoverable` → continue (rule 4);
   - `unknown` → the existing fault path with its `recoveryRef`;
   - `denied` / `failed` → the existing classes.
7. **Unchanged:** `text` and `object` terminals keep their current behaviour and tests.

**Test** (scripted ports):

- accepted in the ordinary phase: finish, and `generateStep` is never called again;
- refused and then corrected in the ordinary phase;
- ordinary attempts exhausted: the final phase exposes only the submission tool;
- refused in the final phase and corrected on the second reserved step;
- refused on every reserved step: `step-limit`, with nothing applied;
- a mixed batch: every call gets a `submission-not-alone` result, nothing executes, and the next step's messages are valid;
- unknown: held, with its `recoveryRef`;
- a definition whose terminal names a read tool or an unknown tool is refused at assembly;
- the admission bounds.

**Negative:** no generation after a successful submission; no second submission; `text` and `object` terminal tests are unchanged.

**Stop:** the contract cannot be met without changing an accepted outcome class.
