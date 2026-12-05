# WVW-06 | Tasks (PLANNER-BLOCKED until OD-1)

**Writes:** `packages/ai/agents/{src,test,README.md}`, and `packages/ai/models/test/**`. The custodian alone edits the `package.json` dependency blocks and the lockfile.

## T01 | Remove the runtime from Agents | PLANNER-READY after OD-1

- **Requires:** WVW-05 joined; OD-1 decided.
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

## T02 | Migrate the Models specimen tests | PLANNER-READY after OD-1 (a)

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
