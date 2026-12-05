# WVW-05 | Source map

Observed at `main` `5a11570e9`.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/ai/agents/package.json` | ESM; exports `./turn`, `./composition`; deps `ai 7.0.183`, `yaml 2.9.1`, `zod 4.6.7` | Custodian adds `@mastra/core: catalog:` |
| `src/tools/local-tool.ts:20–70` | `LocalToolDescriptor` (strict-object rule at :27), `InvocationContext{effectKey, signal}`, `InvocationResult{outcome, disposition}`, defaults 1024/4096 bytes | `prevalidateRaw`, `parseJsonText` and `settleInvocation` extracted; `LocalOperation` gains an optional `context`; `InvocationResult` gains an optional `custody` |
| `src/composition/assemble.ts:97–115` | Descriptor digest from `z.toJSONSchema(inputSchema)` | Unchanged |
| `src/composition/discovery.ts:10` | `maxDescriptorBytes: 16 * 1024` | Unchanged here; measured only. Removed in WVW-06 (S-1) |
| `src/context/message-window.ts:29–34, :62–70` | `CONTEXT_CAPS`; `resolveCaps` lowers only | Constants raised |
| `test/unit/model-context.test.mjs:176–196` | Literal 1024/4096 assertions | Derived from caps |
| `test/unit/turn-closure.test.mjs:54` | Forbids `ai`, `zod`, `yaml`, `@temporalio/` | Add `@mastra/` |
| `test/fixtures/scripted-ports.mjs` | `createScriptedPorts({generate, invoke})` | Reused by WVW-08 and WVW-09 tests |
| Mastra 1.82.0 `workspace-*.js` `wrapWithReadTracker` | Records a read by calling `stat()` after `read_file`; passes `__expectedMtime`; throws `FileReadRequiredError` | Persistent tracker supplied by WVW-07 |
| Specimen observation `observed/e1-tool-definitions.json` | 11 descriptors, 11,734 bytes (largest `list_files` 2,181) | Measured with real descriptors in T04 |
