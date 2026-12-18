# `@offscreen/models`: one bounded model generation step

Requirements: [CONTRACT.md](CONTRACT.md).

One generation step through OpenRouter's chat completions API, by way of the AI SDK (`ai` 7.0.183) and its OpenRouter adapter (`@openrouter/ai-sdk-provider` 3.1.0). The step goes through a closed transport, sends at most once and only with the caller's permit, has its stream bounded, has its result validated, and gets its cost from the supplier's own generation record. The step's lifecycle (reserve, authorize, settle, recover) belongs to Story Play and Usage. The agent turn belongs to Agents.

## Source map

```text
packages/ai/models/
  src/execution/
    index.ts                  # the one public entry, @offscreen/models/execution
    transport.ts              # createTransport: live or scripted; permit-first send, bounds, effect id, generation read
    step-invoker.ts           # createStepInvoker: prepareWire, invoke; the AI SDK stream over the pinned adapter
    invoke.ts                 # invoke: one send, stop and cleanup bounds, proven-unsent, outcome with evidence
    classify.ts               # validation of a native result: answer, proposals, or why not
    result.ts                 # result types and the precedence that makes an uncertain exposure unknown
    supplier-charge.ts        # the charge from the supplier's record, checked against the stream
    openrouter-generation.ts  # bounded GET of the generation record; exact cost text
    stream-guard.ts           # stream caps: events, text, metadata, raw bytes; single cancel
    native-mapping.ts         # usage, cost, tool-call and content mapping from the AI SDK step
    preview-handoff.ts        # bounded, non-blocking preview of text deltas
    usd-decimal.ts            # USD decimal text validation and comparison
    execute-generation.ts     # legacy: stepOperation, Story Play's lane until the seam move
    live-receipt.ts           # legacy: live exchange receipt, same
  test/unit/                  # offline specification and implementation tests
  test/fixtures/provider.ts   # an OpenRouter stand-in behind global fetch; anything else throws
```

`@offscreen/models/execution` is the only export. Workflow code never imports this Node package. The Worker composes the transport and the invoker ([apps/worker/src/roles/story-play.ts](../../../apps/worker/src/roles/story-play.ts)), and Story Play's writer calls them.

## How it works

`createStepInvoker` checks the routing is strict (MOD-9) and pins the model, the routing and `usage.include`. `prepareWire` runs the adapter against a capturing transport to get the exact request bytes, with no permit and no span. `invoke` runs the same request over the real transport. The transport gives the exact bytes to the caller's synchronous permit port before any I/O. It reports the effect id from the response header, or else from the first stream id, and caps the response. The stream guard enforces the stream caps and cancels the source once. A deadline timer, the caller's abort and a cleanup bound stop the step. The native result is validated in `classify.ts`. Any uncertainty after a send (usage missing, cleanup unconfirmed, the call threw or hung) makes it `unknown` (`result.ts`, MOD-18). After a possibly sent step with an effect id, `supplier-charge.ts` reads the generation record through the transport and compares it with the stream's counts and cost. The outcome's `evidence` holds that qualification, the effect ids seen and the stream's token counts, whatever the output's validity; the step module graph holds no reserve, authorize or settle port (MOD-35, MOD-36).

The AI SDK itself throws when a step that offered no tools gets a tool call, so the stream's usage is lost and the outcome is `unknown`, not a refusal (MOD-13 with MOD-18).

## Development

```sh
pnpm --filter @offscreen/models build
pnpm --filter @offscreen/models typecheck   # source, then the tests (tsconfig.test.json)
pnpm --filter @offscreen/models test        # build, then node --test over test/unit (about 3 s)
```

Every test is offline. `test/fixtures/provider.ts` replaces `globalThis.fetch` with a router: `POST /chat/completions` answers from the test's handler, `GET /generation` answers from its record handler, and any other request throws. The tests use a dummy key and the base URL `https://openrouter.invalid/api/v1`. Specification tests are titled with the MOD IDs they prove (`transport.test.mjs`, `wire.test.ts`, `invoke.test.ts`, `prepared-step.test.ts`). `stream-guard`, `preview-handoff`, `proposal-lane` and `live-receipt` are implementation tests. The last two test legacy code and go with it.

## Known gaps

- **Legacy exports.** `stepOperation`, `createPreviewHandoff`, `lookupOpenRouterGeneration`, the live-receipt functions and `usdDecimalLexemesEqual` remain exported because Story Play's generation step still uses them. That step moves to `invoke` next; USG-REQ-02, which it waited for, is on main. Removal obligation: in that change, delete these exports, `execute-generation.ts`, `live-receipt.ts`, the legacy part of `openrouter-generation.ts`, `invokeNative` and the two legacy tests.
- **MOD-25 `(not built)`.** A scripted transport has no generation record, so a scripted step's charge is `unresolved` (`lookup-unavailable`). Building it means the script receives the request (so it can answer the record GET), and about ten script users in the Worker and Story Play tests change with it.
- **MOD-26 `(not built)`.** `invoke` never derives an amount from a float. The legacy lane still passes Story Play a stream cost made with `String(float)`, and that path goes with the legacy exports.
- **Live provider not proven.** The header effect id, the generation record's shape and the verified provider name (`openai` → `OpenAI`) come from earlier evidence and the adapter's behaviour at the pinned versions, not from a live call in this package's tests.
