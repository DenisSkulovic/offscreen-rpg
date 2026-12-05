# WVW-08 | Source map

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/ai/agents/src/turn/run-turn.ts` | `runTurn(ports, …)`; effect key `${turnId}:e${ordinal}` at :212; object terminal | Consumed unchanged |
| `packages/ai/agents/test/fixtures/scripted-ports.mjs` | `createScriptedPorts({generate, invoke})` | Pattern for the Story Play test fixtures |
| `packages/ai/models/package.json` | Exports only `./package.json`; no production `generateStep` | Unchanged; production lane is step 5 |
| `packages/commerce/usage/src/operations.ts:903` | `inspectOperation` opens its own transaction | Not called (PD-2); seam held |
| Mastra `@mastra/core/processors` | `formatSkillsCatalog` | Used in instructions |
| WVW-01 | `prepareManagedEdition`, `commitManagedEdition(tx)`, `editionFilesystem` (planned) | Consumed |
| WVW-03 | `skillSourceFor`, `readProfileRevision` (planned) | Consumed |
| WVW-07 | Working provider, tools, `captureSelected`, fence, observation tracker (planned) | Consumed |
