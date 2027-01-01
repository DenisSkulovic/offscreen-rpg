# @offscreen/models

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

One generation step through OpenRouter's chat completions API, by way of the AI SDK (`ai` 7.0.183) and its OpenRouter adapter (`@openrouter/ai-sdk-provider` 3.1.0). The step's lifecycle (reserve, authorize, settle, recover) belongs to Model Execution and Usage. The agent turn belongs to Agents.

## Using it

```ts
import { createModelServices } from '@offscreen/models/execution';

const { steps, charges, quote, route } = createModelServices({
  settings, // as `modelSettingsSchema` of `@offscreen/models/schemas` reads them
  transport: { kind: 'live', apiKey },
});
const wire = await steps.prepareWire(request); // the exact bytes
const held = quote(wire); // the micro-USD to reserve for them, booked under `route`
const outcome = await steps.invoke(request, { deadlineAt, consume });
```

The Worker creates the services of each configured model ([story-play.module.ts](../../../apps/worker/src/roles/story-play.module.ts)), and Model Execution calls them. Workflow code never imports this Node package.

A quote bounds the input by the wire's byte length because a token is never shorter than a byte (MOD-63, MOD-158).

## Scripted replies

`createScriptedReply` frames invented tool calls as the supplier's stream (MOD-211): the answer of a scripted transport's `script`.

## Recording and replay

`createModelServices` hands each whole answer to `record`, when one is given, as plain data (MOD-200 to MOD-204). A replay of those answers is a script for the scripted transport, with the recorded settings and `supplier: 'scripted'`:

```ts
const replay = new AnswerReplayState(answers);
createModelServices({ settings, transport: { kind: 'scripted', script: replay.script } });
// afterwards: replay.misses, replay.unused
```

## Development

```sh
pnpm --filter @offscreen/models build
pnpm --filter @offscreen/models typecheck   # source and tests
pnpm test:unit --filter=@offscreen/models        # specs beside the files, then test/public
```

Every test is offline. `test/fixtures/provider.ts` replaces `globalThis.fetch` with a router: `POST /chat/completions` answers from the test's handler, `GET /generation` answers from its record handler, and any other request throws. The tests use a dummy key and the base URL `https://openrouter.invalid/api/v1`. Each file's tests sit beside it (`<name>.spec.ts`), titled with the MOD IDs they prove; `test/public/` checks the built package's exports and factory.

## Known gaps

- **Some runs cannot be replayed.** A key is the exact request. A tool call that the supplier sent without an id gets a random id from the adapter (MOD-174), so the next request differs; a step forced to be final by the clock, or a tool cut off by its time budget, can differ too. Such a replay misses (MOD-207).
- **MOD-26 is not met for a step's evidence.** The AI SDK adapter hands the stream's cost over as a parsed number, so the cost in a step's evidence is `String(number)`, not the supplier's own text, and `decideCharge` takes it. `resolveCharge` reads the exact text, and the arithmetic on amounts is in integers.
- **MOD-173 is not built.** The adapter requires numbers in the usage block: without a token total, or with a cost written as text, it reports an error in place of the frame. A complete answer is then `unknown` and is charged as an estimate until its record is read. OpenRouter always sends the block whole, so no case of it is known.
- **Live provider not proven.** The header effect id, the generation record's shape and the verified provider name (`openai` → `OpenAI`) come from earlier evidence and the adapter's behaviour at the pinned versions, not from a live call in this package's tests.
