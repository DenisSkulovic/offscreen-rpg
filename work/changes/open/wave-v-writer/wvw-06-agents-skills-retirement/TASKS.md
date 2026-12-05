# WVW-06 | Tasks (PLANNED; OD-1, S-1 and OD-3 approved in R2)

**Writes:** `packages/ai/agents/{src,test,README.md}`, and `packages/ai/models/test/**`. The custodian alone edits the `package.json` dependency blocks and the lockfile.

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
  - edit `src/turn/run-turn.ts` (`:127–132`, `:199–216`), `src/composition/{manifest,assemble,index}.ts`, `test/unit/**`.
- **Algorithm:**
  - Exposure is the definition's authorized tool names.
  - Remove the selector, the groups, the discovery state and their digest fields.
  - Batch preflight, the unknown-tool refusal and schema validation are unchanged.
- **Test:** agents `build`, `typecheck`, `test`. The discovery tests are deleted, and the remaining turn tests pass unchanged.
- **Negative:** an unauthorized tool name is still refused before dispatch.
- **Stop:** a non-discovery behaviour depends on group state.

## T04 | Terminal submission tool (OD-3) | PLANNER-READY

- **DEPTH:** high: termination and effects.
- **Requires:** T03.
- **May write:** `src/turn/{run-turn,limits,outcome}.ts`, `src/composition/manifest.ts` (terminal field), `test/unit/turn-core.test.mjs`.
- **Read:** group README OD-3 contract; `run-turn.ts:123–194`.
- **Algorithm:** as in the OD-3 contract:
  - the `{tool}` terminal;
  - the singleton batch rule (`submission-not-alone`, recoverable, no effect);
  - `ok` finishes with no further step;
  - `recoverable` continues;
  - `unknown` stops with its `recoveryRef`;
  - the final-only step exposes only the submission tool, inside the submission reserve;
  - a text-only answer consumes the final step.
- **Test** (scripted ports):
  - accepted submission → finish, with no further `generateStep` call;
  - refused, then corrected;
  - mixed batch refused;
  - unknown → held;
  - refusal in the final step within, and beyond, the reserve.
- **Negative:** no generation after a successful submission; no second submission.
- **Stop:** the contract cannot be met without changing an accepted outcome class.
