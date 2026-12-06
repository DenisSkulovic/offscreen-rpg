# W6-05 | Source map

Verified on `main` `9ec1a05f4` (2026-12-06). `git diff main implementation/domain-wave-v -- packages/ai/models packages/ai/agents` is empty (Wave V target `26a3e2d2f`).

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `models/package.json` | `exports` only `./package.json`. `ai` 7.0.183, `@openrouter/ai-sdk-provider` 3.1.0 and `@temporalio/*` 1.24.0 are dev dependencies; `@ai-sdk/provider` is a runtime dependency. The isolated scripts `test:openrouter`, `test:proposal`, `test:agent-turn`, `test:agent-durable` and `test:generation` use `unshare --net` and `env -i` | `./execution` export; `ai` and the provider become runtime dependencies (custodian); `test:step-invoker` (T02, T06) |
| `models/tsconfig.json` | `rootDir: src`, `outDir: dist`; tests import `dist/execution/*.js` | `dist/execution/index.js` |
| `src/execution/execute-generation.ts:99–197` | `PreviewChunk`; `GenerateInput.emitPreview` is awaited; `GenerationPorts.canDisclose?`, `onPreview?` | The handoff replaces them (T03) |
| `execute-generation.ts:349–413` `emit` | Stops on `preview-cap` (L368–370), `disclosure-denied` (L372–374) and `sink-stalled`/`sink-failed` (L411). `previewAttempted = true` before the sink (L379) | Preview turns off and `true` is returned; O(1) offer (T03) |
| `execute-generation.ts:490–505` | A pending sink after `cleanupMs` sets `cleanupUnconfirmed` (L502) | Drain is excluded, bounded at 1 s (T03) |
| `execute-generation.ts:657`, `:680` | `previewAttempted` blocks regeneration and a transient retry | Unchanged |
| `execute-generation.ts:865–960`, `:1244` `stepOperation` | `LaneNativeRequest` and `Result`; `ProposalLanePorts.invokeNative(request, {attempt, signal, budgetMs})`; bind → reserve → authorize → exactly one `invokeNative` → settle | Unchanged; exported (T02) |
| `src/execution/stream-guard.ts:55–75`, `:117` | Single `doStream`; caps on events, text, metadata and raw bytes; `recordRawBytes`; `ALLOWED_PARTS` has no tool-input parts | Tool-input parts added under the metadata cap (T05) |
| `test/integration/durable/activities.ts:286–333` | Specimen `ROUTING` (`only`, `allow_fallbacks: false`, `require_parameters`, `data_collection: 'deny'`, `zdr: true`); `invokeNative` through `generateText`, `isStepCount(1)`, `maxRetries: 0`; `nativeFailure` | Promoted into `step-invoker.ts` with `streamText`; copy retired (T05) |
| `durable/activities.ts:354–400` | `createOpenRouter` without `fetch`, against the fixture server | Uses `transport.fetchFor` (T05) |
| `test/integration/agent-turn/fixtures.ts:158–186`, `:334` | Injected-`fetch` provider pattern; a second `invokeNative` copy | Copy retired (T05) |
| `test/integration/proposal-lane/native.ts` | Pure mapping helpers, type-only `ai` import; imported by `proposal-lane.test.ts`, `agent-turn/fixtures.ts` and `durable/activities.ts` | Moved to `src/execution/native-mapping.ts` (T02) |
| `canDisclose` / `onPreview` users | Only `execute-generation.ts`, `test/unit/execute-generation.test.mjs` and `test/integration/generation-policy.test.ts` | Updated in T03 |
| `agents/src/turn/outcome.ts:20–100` | `TurnOutcome` has no `notInvoked`; `toolAttempts` means "reserved, never refunded" | `notInvoked` added (T01) |
| `agents/src/turn/run-turn.ts:214–240` | `reserveAttempts` (L217); `mixed` refuses the whole batch with no `invokeTool` (L223–225); `halted()` inside the loop (L226); a fault stops at L236–239; effect key `${turnId}:e${ordinal}` | Records uninvoked keys (T01) |
| `agents/test/unit/turn-core.test.mjs:159` | `deepEqual` on the whole outcome | Gains `notInvoked: []` |
| [inference.md](../../../../../docs/technical/platform/inference.md) L17–19, "Dispatch and recovery guarantees" | C01, H01 and H02 hold every funded binding; no automatic retry; no invented id or zero | Kept. The wire proofs stay HELD |

## Gaps (flagged, not redesigned)

1. **Wire digest source.** Usage binds `execution.bytesDigest` and `quote.wireDigest` at T1, and `consumePermit` compares the sha256 of the sent bytes with them (`usage/src/dispatch.ts:208`, `:222`). DUR does not say how the exact bytes are known before the send. T05 serializes once through a capturing `fetch` (`prepareWire`) and relies on deterministic SDK serialization. A difference is a C01 stop, never a relaxed check. Readiness should confirm this mechanism.
2. **Streaming a tool step.** LWP §8 assumes the agent step streams, and DUR §7.2 reads the effect id from the first streamed chunk. Today the guard refuses tool-input parts, and the specimen uses `generateText`. T05 switches the single production path to `streamText` and extends the guard under the existing caps. This is within the ratified outcome, but it changes the proven specimen path, so readiness should confirm it.
3. **Effect-id header name.** Whether the pinned route sends an id header is unknown from source (DUR §7.2). The header list is configuration, and the proof is HELD.
