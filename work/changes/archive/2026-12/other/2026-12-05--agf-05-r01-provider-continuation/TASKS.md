# AGF-05-R01 | Tasks

| Task | Paths | Proof |
| --- | --- | --- |
| T01 context allowance | `packages/ai/agents/src/context/message-window.ts`, `packages/ai/agents/test/**` context tests | agents suite, new accept/refuse cases |
| T02 lane refusal | `packages/ai/models/src/execution/execute-generation.ts`, `test/unit/proposal-lane.test.mjs` | models unit, `test:proposal` |
| T03 joint witness | `packages/ai/models/test/integration/agent-turn.test.ts`, `agent-turn/fixtures.ts` | `test:agent-turn`: unmodified continuation, second outbound body, negatives |
| T04 docs | `docs/technical/platform/agent-core.md` (CTX deferred list), Models CONTRACT | `git diff --check` |
