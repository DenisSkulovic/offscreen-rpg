# DEV-07E-01 | Test files outside `projectService` tsconfig graphs

Inspection only. For each scoped package, every `test/**/*.ts` and `*.test.ts` file was checked against all `tsconfig*.json` files in that package directory (glob include match). No `allowDefaultProject` and no tsconfig redesign.

## @offscreen/models (`packages/ai/models`)

- **Main:** `tsconfig.json` → `src/**/*.ts` only
- **Named test tsconfigs:** `tsconfig.step-invoker-test.json`, `tsconfig.agent-turn-test.json`, `tsconfig.agent-durable-test.json`, `tsconfig.proposal-test.json`, `tsconfig.openrouter-test.json`
- **18** test TypeScript files; **11** not included by any package tsconfig:

| File                                                                  |
| --------------------------------------------------------------------- |
| `packages/ai/models/test/fixtures/skill-workspace.ts`                 |
| `packages/ai/models/test/integration/agent-turn/fixtures.ts`          |
| `packages/ai/models/test/integration/completion-sse.ts`               |
| `packages/ai/models/test/integration/durable/activities.ts`           |
| `packages/ai/models/test/integration/durable/agent-turn.workflow.ts`  |
| `packages/ai/models/test/integration/durable/fixture-server.ts`       |
| `packages/ai/models/test/integration/durable/node-import.workflow.ts` |
| `packages/ai/models/test/integration/durable/reordered.workflow.ts`   |
| `packages/ai/models/test/integration/durable/worker.ts`               |
| `packages/ai/models/test/integration/live-receipt.test.ts`            |
| `packages/ai/models/test/integration/openrouter-generation.test.ts`   |

## @offscreen/usage (`packages/commerce/usage`)

- **Main:** `tsconfig.json` → `src/**/*.ts`
- **Named test tsconfig:** `tsconfig.test.json` covers all **26** test files under `test/`.

## @offscreen/story-play (`packages/domain/story-play`)

- **Main:** `tsconfig.json` → `src/**/*.ts`
- **Named test tsconfig:** `tsconfig.test.json` covers all **80** test files under `test/`.

## @offscreen/api / @offscreen/worker

No `test/` TypeScript trees under these app roots in the current layout.
