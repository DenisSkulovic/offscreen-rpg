# `@offscreen/models`: one bounded model generation step

Requirements: [CONTRACT.md](CONTRACT.md).

One generation step through OpenRouter's chat completions API, by way of the AI SDK (`ai` 7.0.183) and its OpenRouter adapter (`@openrouter/ai-sdk-provider` 3.1.0). The step goes through a closed transport, sends at most once and only with the caller's permit, has its stream bounded, has its result validated, and gets the cost its reply states; an estimate is corrected later from the supplier's own record of the call (`charges.readCharge`). The step's lifecycle (reserve, authorize, settle, recover) belongs to Story Play and Usage. The agent turn belongs to Agents.

## Source map

```text
packages/ai/models/
  src/execution/
    index.ts                          # the one public entry, @offscreen/models/execution
    models.module.ts                  # createModelServices: the services of one route
    transport/
      guarded-transport.service.ts    # the fetch of one exchange: pin, permit-first send, bounds, effect id
      openrouter.client.ts            # OpenRouter: the send and the generation read
      scripted-provider.client.ts     # a script in OpenRouter's place
      transport.rules.ts              # which configuration and request are refused
    step/
      step-invocation.service.ts      # prepareWire and invoke: one send, proven-unsent, outcome with evidence
      native-step.service.ts          # the one native call: stream, preview, effect id, cleanup
      provider-model.client.ts        # the AI SDK stream over the pinned adapter
      classify.rules.ts               # validation of a native result: answer, proposals, or why not
      continuation.rules.ts           # which continuation state a response may carry
      step-outcome.rules.ts           # the precedence that makes an uncertain exposure unknown
      native.mapper.ts                # usage, cost, tool-call and content mapping from the AI SDK step
      native-result.mapper.ts         # the completed SDK step, or its failure, as a native result
      quote.rules.ts, routing.rules.ts # quoteMicrousd, openRouterRouting and the strict-routing refusal
      stream-guard.state.ts           # stream caps: events, text, metadata, raw bytes; single cancel
      preview-handoff.state.ts        # bounded, non-blocking preview of text deltas
      step-cutoff.state.ts            # caller abort, deadline and the cleanup bound
      step-stream.state.ts, exchange.state.ts
    charge/
      charge.rules.ts                 # chargeOf: the cost of a possibly sent step, stated at once
      charge-record.service.ts        # readCharge: one bounded read of an earlier call's record
      charge-record.rules.ts          # what a record says of a call; exact cost text
      usd-decimal.rules.ts            # USD decimal text validation
  test/unit/                          # offline specification and implementation tests
  test/fixtures/provider.ts           # an OpenRouter stand-in behind global fetch; anything else throws
```

`@offscreen/models/execution` is the only export. Workflow code never imports this Node package. The Worker creates the services of each route with `createModelServices` ([apps/worker/src/roles/story-play.ts](../../../apps/worker/src/roles/story-play.ts)), and Story Play's writer calls them.

## How it works

`createModelServices` checks the routing is strict (MOD-9) and pins the model, the routing and `usage.include`. `prepareWire` runs the adapter against a capturing transport to get the exact request bytes, with no permit and no span. `invoke` runs the same request over the real transport. The transport gives the exact bytes to the caller's synchronous permit port before any I/O. It reports the effect id from the response header, or else from the first stream id, and caps the response. The stream guard enforces the stream caps and cancels the source once. A deadline timer, the caller's abort and a cleanup bound stop the step. The native result is validated in `classify.rules.ts`. Any uncertainty after a send (cleanup unconfirmed, the call threw, hung or came back malformed) makes it `unknown` (`step-outcome.rules.ts`, MOD-18). The outcome's `evidence` holds the effect ids seen and the reply's token counts and cost, whatever the output's validity; the step module graph holds no reserve, authorize or settle port (MOD-35, MOD-36).

The AI SDK itself throws when a step that offered no tools gets a tool call, so the stream's usage is lost and the outcome is `unknown`, not a refusal (MOD-13 with MOD-18).

## Development

```sh
pnpm --filter @offscreen/models build
pnpm --filter @offscreen/models typecheck   # source, then the tests (tsconfig.test.json)
pnpm test:unit --filter=@offscreen/models        # build, then node --test over test/unit (about 3 s)
```

Every test is offline. `test/fixtures/provider.ts` replaces `globalThis.fetch` with a router: `POST /chat/completions` answers from the test's handler, `GET /generation` answers from its record handler, and any other request throws. The tests use a dummy key and the base URL `https://openrouter.invalid/api/v1`. Specification tests are titled with the MOD IDs they prove (`transport.test.mjs`, `wire.test.ts`, `invoke.test.ts`, `prepared-step.test.ts`). `native-result.test.mjs` drives the step with scripted native results, for what the provider stand-in cannot produce. `stream-guard` and `preview-handoff` are implementation tests.

## Known gaps

- **MOD-26 `(not built)`.** The AI SDK adapter hands the stream's cost over as a parsed number, so the cost in a step's evidence is `String(number)`, not the supplier's own text. `readCharge` reads the exact text.
- **Live provider not proven.** The header effect id, the generation record's shape and the verified provider name (`openai` → `OpenAI`) come from earlier evidence and the adapter's behaviour at the pinned versions, not from a live call in this package's tests.
