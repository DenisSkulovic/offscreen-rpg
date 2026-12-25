# Models requirements

Component requirements of `@offscreen/models`, ID prefix `MOD`. **Owns:** one bounded model generation step through the provider: the closed transport, the exact wire, the stream bounds, validation of the native result, and the supplier's evidence of what the step cost. **Does not own:** the step's lifecycle (reservation, dispatch authorization, settlement and recovery), the agent turn, or any money decision. The services and files are listed below ([Services](#services), [Files](#files)); development notes and known gaps are in the [README](README.md).

## Purpose

Turn one admitted generation step into either a validated result or a truthful account of what is not known, sending at most once and only with the caller's permission ([financial integrity: dispatch](../../../docs/system/financial-integrity.md#required-behavior)). Consumers: Story Play's writer, which runs the step's lifecycle around it ([paid steps](../../domain/story-play/REQUIREMENTS.md#required-behavior)), and the Worker, which composes the transport and the invoker. The provider is OpenRouter's chat completions API, reached through the AI SDK and its OpenRouter adapter.

## Required behavior

**Transport.** The interface specification is `TransportConfig` in [`transport.types.ts`](src/execution/transport/transport.types.ts) and `fetchFor` of [`GuardedTransportClient`](src/execution/transport/guarded-transport.client.ts).

- **MOD-1** `createModelServices` refuses a configuration with an unknown kind, a base URL that is not HTTP(S), an endpoint other than `/chat/completions`, or a byte bound that is not a positive safe integer, before any I/O.
- **MOD-38** A transport reports the billing supplier it sends through, independent of any route configuration: a live transport `openrouter`, a scripted transport `scripted`. Consumer: Story Play's start-up check ([SP-203](../../domain/story-play/REQUIREMENTS.md#required-behavior)).
- **MOD-2** A request to any URL other than the configured endpoint, with any method other than `POST`, or larger than the request bound is refused with `TransportRefused` before the permit is asked and before anything is sent.
- **MOD-3** Before any I/O, the transport passes the exact request bytes to the caller's synchronous permit port. If the port does not return `true`, nothing is sent and the call fails with `TransportRefused`. The bytes sent are exactly the bytes the port saw.
- **MOD-4** A redirect response is never followed; the call fails.
- **MOD-5** A response body larger than the response bound fails the stream.
- **MOD-6** A live transport sends the configured credential in the `Authorization` header only. A scripted transport answers from the caller's script with the exact permitted bytes and reaches no network; a live transport never runs a script.

**Wire.** Constrained by [the amount held derives from the exact final request](../../../docs/system/financial-integrity.md#required-behavior).

- **MOD-7** `prepareWire(request)` returns the exact bytes `invoke` would send for the same request, with their SHA-256 and size. It asks no permit, sends nothing and records no trace span. Two calls with the same request return the same bytes.
- **MOD-8** Every request carries the configured model, the configured provider routing and the request's output-token cap. Nothing in a request's instructions, messages or tools changes the model, the routing, provider options or headers.
- **MOD-9** `createModelServices` refuses routing that allows fallbacks, does not require the parameters, allows data collection, does not require zero data retention, or does not name a non-empty provider allowlist.
- **MOD-10** Tools are sent as schemas only, with `tool_choice: auto`. A step with no tools sends neither tools nor a tool choice.

**Invocation.** Constrained by [unknown tools and invalid inputs are refused](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution). The interface specification is `StepRequest`, `InvokeContext` and `StepOutcome` in [`src/execution/step/step.types.ts`](src/execution/step/step.types.ts).

- **MOD-11** `invoke(request, context)` makes at most one physical send: no retry, resend, repair or regeneration, whatever the failure.
- **MOD-12** A step that finishes with `stop`, no tool calls and non-empty text is an answer carrying that text. With an output specification it is an answer carrying the parsed object; an object that does not parse fails the step.
- **MOD-13** A step that finishes with `tool-calls` is a set of proposals, each with a unique non-empty call id, a tool name and JSON input, in the native order, with the native response messages. Models reports what the supplier sent: a call to a tool the request did not offer, or whose input the tool's schema refuses, is a proposal like any other: the caller refuses the call (AGT-9) or its tool does. A call that violates any other of these fails the step. A tool call in a step that offered no tools is never accepted.
- **MOD-14** A step fails when it finishes for any other reason, finishes `stop` with empty text or with tool calls, or contains content other than text, reasoning and tool calls.
- **MOD-15** The only provider continuation state a result may carry is the empty OpenRouter `reasoning_details` marker on a tool-call part, corroborated by the native content for the same call id. Any other provider options or metadata, nonempty reasoning details, or reasoning or file parts in the response messages fail the step.
- **MOD-16** When the caller's signal aborts, the step ends as cancelled. When the request's deadline passes, it ends as failed. A deadline already passed when `invoke` is called refuses the step before the permit is asked. A result that completes after the abort or the deadline is never accepted.
- **MOD-17** The outcome states whether the request was proven unsent: the permit port was never asked, or refused. Every other outcome is possibly sent.
- **MOD-18** A possibly sent step whose stream cleanup is unconfirmed, or whose native call threw, hung or returned a malformed result is unknown, whatever else happened: never an answer, proposals, a failure or a cancellation. A complete, valid reply is accepted whatever it states of its token counts and cost.
- **MOD-19** The outcome reports the provider's input and output token counts only as the provider reported them. A count the provider did not report is absent, never zero, and none is estimated.
- **MOD-20** The step reports the provider effect id to the caller's effect-id port once, as soon as it is seen: the first configured response header that carries one, or else the first response id in the stream. The outcome's evidence lists the same id, and a second, different id if the stream names one. A failing or slow port never delays or changes the step.

**Quote and routing.** Constrained by [the amount held for a send is derived from the exact final request, the approved immutable price and conservative maxima, rounded up](../../../docs/system/financial-integrity.md#required-behavior). The caller chooses the route, its prices and its bounds; Models only computes from them.

- **MOD-39** `quoteMicrousd(prices, bounds)` returns, for a prepared wire, the micro-USD to reserve: the input bound (the smaller of the caller's input-token ceiling and the wire's byte length, since a token is never shorter than a byte; the byte length when there is no ceiling) at the input price plus the output-token bound at the output price, each rounded up to a whole micro-USD. Prices are whole micro-USD per million tokens, written as decimal strings.
- **MOD-40** `openRouterRouting(providerId, maxPrice?)` returns OpenRouter's provider routing for one provider: only that provider, no fallbacks, required parameters, no data collection, zero data retention, and, when maximum prices are given (in the same form as MOD-39), those prices converted to USD per million tokens, with a per-request price of zero.
- **MOD-42** `chargeOf(prices, reservedMicrousd, supplier)` states at once, from what a possibly sent step already has, its cost in exact decimal USD and the cost's basis; it reads nothing from the provider. A response status of 400, 401, 402, 403, 404, 413, 422 or 429 costs zero, `estimated` when an effect id was seen and `reported` otherwise. Else the supplier's stated cost is taken as `reported` when it is a USD decimal (no more than 64 characters), at most the reservation, and positive, or zero where the prices are zero. A stated cost above the reservation costs the whole reservation, `estimated`. Else, with both token counts, the cost is `estimated` as the tokens at the prices, cached input at its own price (the input price when none is given), never more cached than input and never more than the reservation. Else it is the whole reservation, `estimated`.

**Supplier evidence.** Constrained by [a known charge is recorded once, at the exact supplier amount, matched by the supplier's durable identity](../../../docs/system/financial-integrity.md#required-behavior).

- **MOD-21** After a possibly sent step, the outcome's `evidence` carries what the reply itself stated: the effect ids seen, the token counts, the finish reason, the supplier's cost text, and the HTTP status of a refused or failed response. A step reads nothing from the provider's record of it, so no step waits for the provider's price.
- **MOD-22** `charges.readCharge(call, signal)` reads the provider's record of one earlier call and answers its cost, exactly as the provider wrote it, when the record has the call's effect id, model and execution host, is not bring-your-own-key and states a nonnegative USD decimal (no more than 64 characters). A cancelled call, a finish reason that is not terminal and missing token counts do not matter. A record that names another model or host answers `other_identity`, and its cost is never taken; for a call whose host was not recorded, any host is another. Everything else answers `unavailable` with a fixed reason: no record, a failed or refused read, a record of another id, one that is incomplete or malformed, bring-your-own-key, or a transport with no provider to ask.
- **MOD-24** `readCharge` sends at most one request and never throws. It does not read again: the caller decides when.

**Prepared native step.** Selected by the [generation-step design](https://github.com/DenisSkulovic/offscreen-rpg/blob/ec3f474089452d50f87eb65d5253837ffdcf5c98/work/archive/2026-12/story-play/2026-12-19--story-play-generation-step/PROPOSAL.md) for the Story Play renewal; Story Play composes the step's lifecycle around it ([SP-58, SP-65 to SP-69](../../domain/story-play/REQUIREMENTS.md#the-storytellers-step)).

- **MOD-35** A prepared native step keeps the admitted request options, supports the answer, object and tool-call terminals, validates its result, and enforces the one-send, cutoff and cleanup bounds of MOD-11, MOD-16 and MOD-30, with no financial port.
- **MOD-36** The supplier's facts are given whether or not the output is valid, and they never create financial authority.
- **MOD-37** An answer or proposals observation carries the step's input and output token counts, as the provider reported them and only those it reported, so the agent turn can sum them (for AGT-36).
- **MOD-41** Supplier evidence also carries, only where the provider reported them, the step's finish reason and its cached input and reasoning output token counts.

**Public surface.** The declared exports of `package.json`; a runtime name not listed here is not exported.

- **MOD-33** `@offscreen/models/execution` exports at runtime exactly `TransportRefused`, `chargeOf`, `createModelServices`, `openRouterRouting` and `quoteMicrousd`. `createModelServices` creates the services of one route: `steps`, whose operations are exactly `prepareWire` and `invoke`, and `charges`, which reads the supplier's records. So there is no way to send a step whose result is not validated.
- **MOD-34** `@offscreen/models/package.json` exposes the package manifest.

## Services

Models is these two services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). The transport to the provider is a client, not a service.

| Service                 | Responsible for                                              | Statements                                                                       | May call | Not its job                                    |
| ----------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------- | -------- | ---------------------------------------------- |
| `StepInvocationService` | Preparing and sending one model step and reading its outcome | MOD-7, MOD-8, MOD-10 to MOD-21, MOD-29, MOD-30, MOD-32, MOD-35 to MOD-37, MOD-41 | none     | Money: reserving, settling or stating a charge |
| `ChargeRecordService`   | Reading what the supplier recorded a call cost               | MOD-22, MOD-24, MOD-31, MOD-38                                                   | none     | Deciding what to charge                        |

Whole package: MOD-1 to MOD-6, MOD-9, MOD-26 to MOD-28, MOD-33, MOD-34, MOD-39, MOD-40 and MOD-42.

## Files

Models is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder                 | Holds                                     | May import from                           |
| ---------------------- | ----------------------------------------- | ----------------------------------------- |
| `execution/`           | The public surface and the wiring         | every folder                              |
| `execution/transport/` | The one closed exchange with the provider | none                                      |
| `execution/step/`      | One bounded generation step               | `execution/transport/`                    |
| `execution/charge/`    | What a call cost                          | `execution/step/`, `execution/transport/` |

| File                                              | Its job                                                                                                                                                                                      | Must not hold                                                                               |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `execution/index.ts`                              | The public `@offscreen/models/execution` entry                                                                                                                                               | Wiring, which is `execution/models.module.ts`                                               |
| `execution/models.module.ts`                      | `createModelServices`: one route's transport, step service and record service (MOD-9, MOD-28)                                                                                                | The configuration rules it applies, which are `execution/transport/transport.rules.ts`      |
| `execution/transport/guarded-transport.client.ts` | The provider as the package reaches it: the `fetch` of one exchange with URL and method pin, permit-first send, request and response bounds, redirect refusal and effect id (MOD-2 to MOD-5) | Which URL, method or header counts, which are `execution/transport/transport.rules.ts`      |
| `execution/transport/openrouter.client.ts`        | The send and the generation read on OpenRouter itself (MOD-6)                                                                                                                                | Pinning, permit or bounds, which are `execution/transport/guarded-transport.client.ts`      |
| `execution/transport/scripted-provider.client.ts` | The same two calls answered by a caller's script, reaching no network (MOD-6)                                                                                                                | Any network call, which is `execution/transport/openrouter.client.ts`                       |
| `execution/transport/transport.rules.ts`          | Which configuration and request are refused, the endpoint URL and the effect id header (MOD-1, MOD-2)                                                                                        | Request bytes or I/O, which are `execution/transport/guarded-transport.client.ts`           |
| `execution/transport/transport.types.ts`          | The transport configuration, the send context and the provider endpoint                                                                                                                      | Step shapes, which are `execution/step/step.types.ts`                                       |
| `execution/transport/transport.errors.ts`         | The transport's refusal and the capture signal                                                                                                                                               | The stream guard's error, which is `execution/step/stream-guard.errors.ts`                  |
| `execution/step/step-invocation.service.ts`       | `StepInvocationService`: `prepareWire`, and `invoke` as one send, its native call, the proven-unsent answer and the outcome                                                                  | How a result is judged, which is `execution/step/classify.rules.ts`                         |
| `execution/step/provider-model.client.ts`         | The AI SDK stream over the pinned OpenRouter adapter, and the capture of its wire (MOD-7, MOD-8, MOD-10, MOD-11)                                                                             | Reading the stream, which is `execution/step/step-stream.state.ts`                          |
| `execution/step/step-stream.state.ts`             | The one stream being read: preview offers, stop, first error and cancel acknowledgement                                                                                                      | The caps on its parts, which are `execution/step/stream-guard.state.ts`                     |
| `execution/step/step-cutoff.state.ts`             | When one step must stop: caller abort, deadline and the cleanup bound (MOD-16, MOD-30)                                                                                                       | The outcome of a stopped step, which is `execution/step/step-outcome.rules.ts`              |
| `execution/step/send-record.state.ts`             | What the one send did: permit asked or refused, its effect ids, each kept once, and the first one's report to the caller's port, off the consumer path (MOD-17, MOD-20)                      | Finding the id in the response headers, which is `execution/transport/transport.rules.ts`   |
| `execution/step/preview-handoff.state.ts`         | The bounded, non-blocking queue of preview text (MOD-32)                                                                                                                                     | Reading the stream, which is `execution/step/step-stream.state.ts`                          |
| `execution/step/stream-guard.state.ts`            | The caps of one stream held as it is read, with its single source cancel (MOD-29)                                                                                                            | What a part adds or whether caps are valid, which is `execution/step/stream-guard.rules.ts` |
| `execution/step/stream-guard.rules.ts`            | Which caps and parts are admitted and what a part adds to the tallies                                                                                                                        | The tallies themselves, which are `execution/step/stream-guard.state.ts`                    |
| `execution/step/stream-guard.types.ts`            | The stream caps and the guard's readable state                                                                                                                                               | The caller's request and outcome, which are `execution/step/step.types.ts`                  |
| `execution/step/stream-guard.errors.ts`           | The stream guard's error and its reasons                                                                                                                                                     | The transport's refusal, which is `execution/transport/transport.errors.ts`                 |
| `execution/step/classify.rules.ts`                | Whether a native result is an answer, proposals, or why not (MOD-12 to MOD-14)                                                                                                               | Continuation state, which is `execution/step/continuation.rules.ts`                         |
| `execution/step/continuation.rules.ts`            | Which continuation state a response may carry (MOD-15)                                                                                                                                       | The verdict on the whole result, which is `execution/step/classify.rules.ts`                |
| `execution/step/result-values.rules.ts`           | Which of a native result's values are plain JSON, a usable quantity or a cost                                                                                                                | Reading them from the SDK's step, which is `execution/step/native-result.mapper.ts`         |
| `execution/step/step-outcome.rules.ts`            | The outcome of a step from what happened: refusal before the send, unknown exposure, usage and evidence (MOD-16 to MOD-19, MOD-21)                                                           | Validation of the reply's content, which is `execution/step/classify.rules.ts`              |
| `execution/step/native-result.mapper.ts`          | The AI SDK's completed step or failure as a native result: usage, cost, tool calls and content                                                                                               | Judging the result, which is `execution/step/classify.rules.ts`                             |
| `execution/step/quote.rules.ts`                   | The micro-USD to reserve for a prepared wire, and the unit prices (MOD-39)                                                                                                                   | The cost of a sent step, which is `execution/charge/charge.rules.ts`                        |
| `execution/step/routing.rules.ts`                 | OpenRouter routing for one provider and the strict-routing refusal (MOD-9, MOD-40)                                                                                                           | Price arithmetic for a reservation, which is `execution/step/quote.rules.ts`                |
| `execution/step/step.types.ts`                    | What a caller asks of a step, its ports and what it answers                                                                                                                                  | The native result's shape, which is `execution/step/step-result.types.ts`                   |
| `execution/step/step-result.types.ts`             | The SDK's completed step, the native result, the verdict and the observation as the rules read them                                                                                          | The caller's request and ports, which are `execution/step/step.types.ts`                    |
| `execution/charge/charge.rules.ts`                | The cost of a possibly sent step, stated at once (MOD-42)                                                                                                                                    | The reservation quote, which is `execution/step/quote.rules.ts`                             |
| `execution/charge/charge-record.service.ts`       | `ChargeRecordService`: one bounded read of an earlier call's record (MOD-24, MOD-31)                                                                                                         | What the record means, which is `execution/charge/charge-record.rules.ts`                   |
| `execution/charge/charge-record.rules.ts`         | What a record says of a call, its cost as exact text (MOD-22)                                                                                                                                | Reading it, which is `execution/charge/charge-record.service.ts`                            |
| `execution/charge/charge-record.types.ts`         | The call asked about and the answers to it                                                                                                                                                   | The charge stated at once, which is `execution/charge/charge.rules.ts`                      |
| `execution/charge/usd-decimal.rules.ts`           | Validation of USD decimal text                                                                                                                                                               | Money arithmetic, which is `execution/charge/charge.rules.ts`                               |
| `execution/charge/usd-decimal.errors.ts`          | The error of an invalid USD decimal                                                                                                                                                          | Validation, which is `execution/charge/usd-decimal.rules.ts`                                |

## Invariants

- **MOD-26** No amount is derived from a floating-point number: a reported cost is the supplier's own text. `(not built)`
- **MOD-27** An outcome is plain data: it holds no provider client, function, stream or credential, so a consumer may store it ([durable execution never holds secrets or clients](../../../docs/system/security-boundaries.md#secrets-and-credentials)).
- **MOD-28** The package reads no ambient configuration: the model, routing, endpoint and credential come only from the configuration a composition root passes. (inspection)

## Bounds

- **MOD-29** **Limit:** a step's stream is stopped, its source cancelled once and its result never accepted when it exceeds any of its caps: events, text UTF-16 code units, metadata bytes (non-text parts and response headers as UTF-8 JSON) or raw body bytes.
- **MOD-30** **Limit:** once a step is stopped, `invoke` returns within the cleanup bound, whether or not the stream's source acknowledges its cancellation or the native call honours the abort. An unacknowledged cancellation leaves cleanup unconfirmed.
- **MOD-31** **Limit:** a record read ends by the request bound or the caller's abort, whichever comes first, and a record larger than the record bound is not read.
- **Policy:** the request, response and stream caps are chosen by the composition root ([Worker](../../../apps/worker/src/roles/story-play-settings.rules.ts)); the cleanup bound, the record's request bound and the record bound are constants in [`src/execution/`](src/execution/).

## Best effort

- **MOD-32** Text deltas and the deltas of tool-call inputs are offered to the caller's preview publisher as they arrive. Each tool call's input is offered between two pieces of its own, `[tool <name>]` on a line before it and `[/tool]` on a line after it, so a reader can tell its words from plain text. Inputs a model writes at the same time can alternate inside their marks, and an input that was cut off has no closing mark, so the text after it reads as part of it. Offering never waits. A full queue, a refusal or a failing publisher turns preview off for the rest of the step. Preview never delays, fails, retries or changes the step's outcome, never carries reasoning, and its drain is bounded and excluded from cleanup.

## Not required

- The step's lifecycle: reserving, authorizing the one send (the permit), settling, releasing and recovering: [Story Play](../../domain/story-play/REQUIREMENTS.md#required-behavior) with [Usage](../../commerce/usage/REQUIREMENTS.md).
- Deciding whether a charge is accepted, held or refunded, and any money arithmetic: [Usage](../../commerce/usage/REQUIREMENTS.md).
- The agent turn, tool execution and cumulative token limits across steps: [Agents](../agents/REQUIREMENTS.md). Models reports each step's counts only ([who accounts cumulative tokens](../../../docs/system/financial-integrity.md#bounds)).
- Choosing between the live and the scripted transport, and refusing a scripted transport in a release: the [Worker](../../../apps/worker/README.md).
- What a trace span may contain: [observability](../../foundation/observability/REQUIREMENTS.md) and [privacy](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- Other providers, modalities, embeddings, general routing, streaming to a client, and a provider abstraction.
