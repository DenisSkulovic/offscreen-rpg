# packages/ai/models requirements

- **ID prefix:** `MOD`
- **Kind:** server package
- **Owns:** one bounded model generation step through the provider: the closed transport, the exact wire, the stream bounds, validation of the native result and the supplier's evidence of what the step cost.
- **Does not own:** the step's lifecycle ([Model Execution](../model-execution/REQUIREMENTS.md)), the agent turn ([Agents](../agents/REQUIREMENTS.md)), or any money decision ([Usage](../../commerce/usage/REQUIREMENTS.md)).

## Purpose

Models turns one admitted generation step into a validated result or a truthful account of what is not known, sending at most once and only with the caller's permission ([financial integrity: dispatch](../../../docs/system/financial-integrity.md#required-behavior)), through OpenRouter's chat completions API.
Consumers: Model Execution and the Worker.

## Interface

### Offers

The entries are `@offscreen/models/execution` and `@offscreen/models/package.json`.

| Name                      | Kind     | Statements               |
| ------------------------- | -------- | ------------------------ |
| `createModelServices`     | function | MOD-1, MOD-9, MOD-78     |
| `quoteMicrousd`           | function | MOD-39, MOD-63, MOD-64   |
| `openRouterRouting`       | function | MOD-40, MOD-65           |
| `chargeOf`                | function | MOD-42, MOD-66 to MOD-70 |
| `TransportRefused`        | class    | MOD-2, MOD-43            |
| `ModelServicesConfig`     | type     | MOD-1, MOD-9             |
| `ModelServices`           | type     | MOD-78                   |
| `StepInvocationService`   | type     | MOD-7, MOD-11, MOD-79    |
| `ChargeRecordService`     | type     | MOD-22, MOD-38           |
| `TransportConfig`         | type     | MOD-1                    |
| `LiveTransportConfig`     | type     | MOD-6                    |
| `ScriptedTransportConfig` | type     | MOD-45                   |
| `TransportBounds`         | type     | MOD-1, MOD-2, MOD-5      |
| `WireScript`              | type     | MOD-45                   |
| `GenerationScript`        | type     | MOD-22                   |
| `StepRequest`             | type     | MOD-8, MOD-77            |
| `StepTimeout`             | type     | MOD-30                   |
| `InvokeContext`           | type     | MOD-3, MOD-20, MOD-32    |
| `PreparedWire`            | type     | MOD-7                    |
| `StepOutcome`             | type     | MOD-17, MOD-18           |
| `StepEvidence`            | type     | MOD-21, MOD-41, MOD-88   |
| `StepTokens`              | type     | MOD-19, MOD-41           |
| `QuoteBounds`             | type     | MOD-63                   |
| `UnitPrices`              | type     | MOD-39, MOD-65           |
| `SupplierReply`           | type     | MOD-42                   |
| `Charge`                  | type     | MOD-42                   |
| `ChargedCall`             | type     | MOD-22, MOD-73           |
| `ChargeRecord`            | type     | MOD-22, MOD-73, MOD-74   |
| `package.json`            | manifest | MOD-34                   |

### Errors

`invoke` answers a result with a kind and a code, and `readCharge` answers a record; neither is thrown.

| Error                                                                                                   | Means                                                         | What changed                     | Statements                     |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------- | ------------------------------ |
| `TypeError`                                                                                             | `createModelServices` cannot use the configuration or routing | Nothing; no service is made      | MOD-1, MOD-9                   |
| `TransportRefused` with `url`, `method` or `request-size`                                               | `prepareWire`: the request may not be sent                    | Nothing is sent                  | MOD-2                          |
| `StreamGuardError` with `invalid-caps`                                                                  | `prepareWire`: the configured stream caps cannot hold         | Nothing is sent                  | MOD-29                         |
| The SDK's error, or `Error` `wire not captured`                                                         | `prepareWire`: the request cannot be serialized               | Nothing is sent                  | MOD-7                          |
| `refused`: `permit-refused`, `not-sent`                                                                 | The permit was refused, or never asked                        | Nothing is sent                  | MOD-17, MOD-43                 |
| `refused`: `deadline-exhausted`                                                                         | The deadline passed before the send                           | Nothing is sent                  | MOD-57                         |
| `cancelled`: `caller-abort`                                                                             | The caller's signal aborted                                   | Nothing is sent, or possibly one | MOD-16, MOD-58                 |
| `failed`: `deadline-exhausted`                                                                          | The deadline passed during the step                           | Possibly sent once               | MOD-56                         |
| `failed`: `transient`, `native-error`                                                                   | The provider call failed                                      | Possibly sent once; not retried  | MOD-11                         |
| `failed`: `unsupported-content`, `calls-on-stop`, `empty-answer`, `unexpected-finish`, `object-missing` | The reply is no acceptable answer                             | Possibly sent once               | MOD-14, MOD-52                 |
| `failed`: `invalid-call`, `invalid-input`, `duplicate-call-id`, `no-tool-calls`, `response-mismatch`    | The proposals are malformed                                   | Possibly sent once               | MOD-53                         |
| `failed`: `unsupported-response`, `unsupported-continuation-state`                                      | The reply carries state that is not accepted                  | Possibly sent once               | MOD-15                         |
| `refused`: `final-only-proposal`                                                                        | A tool call in a step that offered no tools                   | Possibly sent once               | MOD-55                         |
| `unknown`: `native-threw`, `native-hung`, `native-malformed`, `cleanup-unconfirmed`, `quantity-invalid` | What the send did cannot be told                              | Possibly sent once               | MOD-18                         |
| Record `unavailable`, with a fixed reason                                                               | The supplier's record gives no cost                           | Nothing                          | MOD-31, MOD-74, MOD-75, MOD-81 |
| Record `other_identity`: `model`, `host`                                                                | The record names another model or host                        | Nothing; its cost is not taken   | MOD-73                         |

### Configuration

The package reads no environment (MOD-28). These are the members of `ModelServicesConfig`.

| Setting                                                   | Required      | Checked by                        | Statements     |
| --------------------------------------------------------- | ------------- | --------------------------------- | -------------- |
| `transport.kind`                                          | Yes           | `requireTransportConfig`          | MOD-1, MOD-38  |
| `transport.baseURL`, `transport.endpointPath`             | Yes           | `requireTransportConfig`          | MOD-1, MOD-2   |
| `transport.maxRequestBytes`, `transport.maxResponseBytes` | Yes           | `requireTransportConfig`          | MOD-1, MOD-5   |
| `transport.effectIdHeaders`                               | Yes           | `requireTransportConfig`          | MOD-60         |
| `transport.apiKey`                                        | Live only     | Nothing                           | MOD-6          |
| `transport.script`                                        | Scripted only | `ScriptedProviderClient`          | MOD-45         |
| `transport.generation`                                    | No            | Nothing                           | MOD-22, MOD-74 |
| `model`                                                   | Yes           | Nothing                           | MOD-8          |
| `routing`                                                 | Yes           | `requireStrictRouting`            | MOD-8, MOD-9   |
| `caps`                                                    | Yes           | `requireStreamCaps`, at each step | MOD-29         |
| `cleanupMs`                                               | No            | Nothing                           | MOD-30         |
| `timeout`                                                 | No            | Nothing                           | MOD-30         |

## Required behavior

### Transport

The interface specification is [`transport.types.ts`](src/execution/transport/transport.types.ts).

- **MOD-1** `createModelServices` refuses a configuration with an unknown kind, a base URL that is not HTTP(S), an endpoint other than `/chat/completions`, or a byte bound that is not a positive safe integer, before any I/O.
- **MOD-38** A transport reports the billing supplier it sends through, independent of any route configuration: a live transport `openrouter`, a scripted transport `scripted` (for [SP-203](../../domain/story-play/REQUIREMENTS.md#required-behavior)).
- **MOD-2** A request to any URL other than the configured endpoint, with any method other than `POST`, or larger than the request bound is refused with `TransportRefused` before the permit is asked and before anything is sent.
- **MOD-3** Before any I/O, the transport passes the exact request bytes to the caller's synchronous permit port.
- **MOD-43** If the permit port does not return `true`, the call fails with `TransportRefused`.
  Nothing is sent.
- **MOD-44** The bytes sent are exactly the bytes the permit port saw.
- **MOD-4** A redirect response is never followed; the call fails.
- **MOD-5** A response body larger than the response bound fails the stream.
- **MOD-6** A live transport sends the configured credential in the `Authorization` header only.
- **MOD-45** A scripted transport answers from the caller's script with the exact permitted bytes and reaches no network.
- **MOD-46** A live transport never runs a script.

### Wire

Constrained by [the amount held derives from the exact final request](../../../docs/system/financial-integrity.md#required-behavior).

- **MOD-7** `prepareWire(request)` returns the exact bytes `invoke` would send for the same request, with their SHA-256 and size.
- **MOD-47** `prepareWire` asks no permit, sends nothing and records no trace span.
- **MOD-48** Two calls of `prepareWire` with the same request return the same bytes.
- **MOD-8** Every request carries the configured model, the configured provider routing and the request's output-token cap.
- **MOD-49** Nothing in a request's instructions, messages or tools changes the model, the routing, provider options or headers.
- **MOD-9** `createModelServices` refuses routing that allows fallbacks, does not require the parameters, allows data collection, does not require zero data retention, or does not name a non-empty provider allowlist.
- **MOD-10** Tools are sent as schemas only, with `tool_choice: auto`.
- **MOD-50** A step with no tools sends neither tools nor a tool choice.

### Invocation

Constrained by [unknown tools and invalid inputs are refused](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution).
The interface specification is [`step.types.ts`](src/execution/step/step.types.ts).

- **MOD-11** `invoke(request, context)` makes at most one physical send: no retry, resend, repair or regeneration, whatever the failure.
- **MOD-12** A step that finishes with `stop`, no tool calls and non-empty text is an answer carrying that text.
- **MOD-51** With an output specification, the answer of a step that finishes with `stop` carries the parsed object.
- **MOD-52** If the reply's object does not parse, the step fails.
- **MOD-13** A step that finishes with `tool-calls` is a set of proposals, in the native order, with the native response messages.
- **MOD-53** If a proposed call lacks a non-empty call id of its own, a tool name or JSON input, the step fails.
- **MOD-54** A call to a tool the request did not offer, or whose input the tool's schema refuses, is a proposal as the supplier sent it, for the caller or the tool to refuse (for [AGT-9](../agents/REQUIREMENTS.md)).
- **MOD-55** A tool call in a step that offered no tools is never accepted.
- **MOD-14** A step fails when it finishes for any other reason, finishes `stop` with empty text or with tool calls, or contains content other than text, reasoning and tool calls.
- **MOD-15** The only provider continuation state a result may carry is the empty OpenRouter `reasoning_details` marker on a tool-call part, corroborated by the native content for the same call id.
  Any other provider options or metadata, nonempty reasoning details, or reasoning or file parts in the response messages fail the step.
- **MOD-16** When the caller's signal aborts, the step ends as cancelled.
- **MOD-56** When the request's deadline passes, the step ends as failed.
- **MOD-57** If the deadline has passed when `invoke` is called, the step is refused before the permit is asked.
- **MOD-58** A result that completes after the abort or the deadline is never accepted.
- **MOD-17** The outcome states whether the request was proven unsent: the permit port was never asked, or refused.
  Every other outcome is possibly sent.
- **MOD-18** A possibly sent step whose stream cleanup is unconfirmed, or whose native call threw, hung or returned a malformed result, is unknown, whatever else happened: never an answer, proposals, a failure or a cancellation.
- **MOD-59** A complete, valid reply is accepted whatever it states of its token counts and cost.
- **MOD-19** The outcome reports the provider's input and output token counts only as the provider reported them.
  A count the provider did not report is absent, never zero, and none is estimated.
- **MOD-20** The step reports the provider effect id to the caller's effect-id port once, as soon as it is seen.
- **MOD-60** The effect id is the one in the first configured response header that carries one, or else the first response id in the stream.
- **MOD-61** The outcome's evidence lists the reported effect id, and a second, different id if the stream names one.
- **MOD-62** A failing or slow effect-id port never delays or changes the step.

### Quote and routing

Constrained by [the amount held for a send is derived from the exact final request, the approved immutable price and conservative maxima, rounded up](../../../docs/system/financial-integrity.md#required-behavior).
The caller chooses the route, its prices and its bounds; Models only computes from them.

- **MOD-39** `quoteMicrousd(prices, bounds)` returns, for a prepared wire, the micro-USD to reserve: the input bound at the input price plus the output-token bound at the output price.
  Prices are whole micro-USD per million tokens, written as decimal strings.
- **MOD-63** The input bound of a quote is the smaller of the caller's input-token ceiling and the wire's byte length, and the byte length when there is no ceiling.
- **MOD-64** A quote rounds its input part and its output part each up to a whole micro-USD.
- **MOD-40** `openRouterRouting(providerId, maxPrice?)` returns OpenRouter's provider routing for one provider: only that provider, no fallbacks, required parameters, no data collection and zero data retention.
- **MOD-65** When maximum prices are given, in the form of MOD-39, the routing carries them in USD per million tokens, with a per-request price of zero.

### Charge

- **MOD-42** `chargeOf(prices, reservedMicrousd, supplier)` states at once, from what a possibly sent step already has, its cost in exact decimal USD and the cost's basis.
  It reads nothing from the provider.
- **MOD-66** A response status of 400, 401, 402, 403, 404, 413, 422 or 429 costs zero, `estimated` when an effect id was seen and `reported` otherwise.
- **MOD-67** For any other status, a stated cost is taken as `reported` when it is a USD decimal of at most 64 characters, at most the reservation, and positive, or zero where the prices are zero.
- **MOD-68** For any other status, a stated cost above the reservation costs the whole reservation, `estimated`.
- **MOD-69** For any other status, without a cost that MOD-67 or MOD-68 takes and with both token counts, the cost is `estimated` as the tokens at the prices: cached input at its own price, or the input price when none is given, never more cached than input, and never above the reservation.
- **MOD-70** For any other status, without a cost that MOD-67 or MOD-68 takes and with a token count missing, the cost is the whole reservation, `estimated`.

### Supplier evidence

Constrained by [a known charge is recorded once, at the exact supplier amount, matched by the supplier's durable identity](../../../docs/system/financial-integrity.md#required-behavior).

- **MOD-21** After a possibly sent step, the outcome's `evidence` carries what the reply itself stated: the effect ids seen, the token counts, the finish reason, the supplier's cost text, and the HTTP status of a refused or failed response.
- **MOD-88** A cost in a step's evidence is decimal text, present only when the reply stated a finite, nonnegative number.
- **MOD-71** A step reads nothing from the provider's record of it, so no step waits for the provider's price.
- **MOD-22** `charges.readCharge(call, signal)` answers the cost exactly as the provider wrote it when the record has the call's effect id, model and execution host, is not bring-your-own-key, and states a nonnegative USD decimal of at most 64 characters.
- **MOD-72** A record's cost is answered although the call was cancelled, its finish reason is not terminal or its token counts are missing.
- **MOD-73** A record that names another model or host answers `other_identity`, and its cost is never taken.
  For a call whose host was not recorded, any host is another.
- **MOD-74** Every other read answers `unavailable` with a fixed reason: no record, a failed or refused read, a record of another id, an incomplete or malformed one, bring-your-own-key, or a transport with no provider to ask.
- **MOD-24** `readCharge` sends at most one request.
  It does not read again: the caller decides when.
- **MOD-75** `readCharge` never throws.

### Prepared native step

[Model Execution](../model-execution/REQUIREMENTS.md#required-behavior) runs a step's lifecycle around it, for [SP-58 and SP-65 to SP-69](../../domain/story-play/REQUIREMENTS.md#the-storytellers-step).

- **MOD-35** A prepared native step has no financial port.
- **MOD-77** A step keeps the admitted request options.
- **MOD-36** The supplier's facts are given whether or not the output is valid.
- **MOD-76** The supplier's facts never create financial authority.
- **MOD-37** An answer or proposals observation carries the step's input and output token counts, as the provider reported them and only those it reported, so the agent turn can sum them (for [AGT-36](../agents/REQUIREMENTS.md)).
- **MOD-41** Supplier evidence also carries, only where the provider reported them, the step's finish reason and its cached input and reasoning output token counts.

### Public surface

- **MOD-33** `@offscreen/models/execution` exports at runtime exactly `TransportRefused`, `chargeOf`, `createModelServices`, `openRouterRouting` and `quoteMicrousd`.
- **MOD-78** `createModelServices` creates the services of one route: `steps`, and `charges`, which reads the supplier's records.
- **MOD-79** The operations of `steps` are exactly `prepareWire` and `invoke`, so there is no way to send a step whose result is not validated.
- **MOD-34** `@offscreen/models/package.json` exposes the package manifest.

## Services

Models is these two services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). The transport to the provider is a client, not a service.

| Service                 | Responsible for                                              | Statements                                                                                                                                                   | May call | Not its job                                    |
| ----------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ---------------------------------------------- |
| `StepInvocationService` | Preparing and sending one model step and reading its outcome | MOD-7, MOD-8, MOD-10 to MOD-21, MOD-29, MOD-30, MOD-32, MOD-35 to MOD-37, MOD-41, MOD-47 to MOD-62, MOD-71, MOD-76, MOD-77, MOD-79, MOD-80, MOD-82 to MOD-88 | none     | Money: reserving, settling or stating a charge |
| `ChargeRecordService`   | Reading what the supplier recorded a call cost               | MOD-22, MOD-24, MOD-31, MOD-38, MOD-72 to MOD-75, MOD-81                                                                                                     | none     | Deciding what to charge                        |

Whole package: MOD-1 to MOD-6, MOD-9, MOD-26 to MOD-28, MOD-33, MOD-34, MOD-39, MOD-40, MOD-42 to MOD-46, MOD-63 to MOD-70 and MOD-78.

## Files

Models is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder                 | Holds                                     | May import from                           |
| ---------------------- | ----------------------------------------- | ----------------------------------------- |
| `execution/`           | The public surface and the wiring         | every folder                              |
| `execution/transport/` | The one closed exchange with the provider | none                                      |
| `execution/step/`      | One bounded generation step               | `execution/transport/`                    |
| `execution/charge/`    | What a call cost                          | `execution/step/`, `execution/transport/` |

| File                                              | Its job                                                                                                                                                                                              | Must not hold                                                                               |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `execution/index.ts`                              | The public `@offscreen/models/execution` entry                                                                                                                                                       | Wiring, which is `execution/models.module.ts`                                               |
| `execution/models.module.ts`                      | `createModelServices`: one route's transport, step service and record service (MOD-9, MOD-28, MOD-78)                                                                                                | The configuration rules it applies, which are `execution/transport/transport.rules.ts`      |
| `execution/transport/guarded-transport.client.ts` | The provider as the package reaches it: the `fetch` of one exchange with URL and method pin, permit-first send, request and response bounds, redirect refusal and effect id (MOD-2 to MOD-5, MOD-43) | Which URL, method or header counts, which are `execution/transport/transport.rules.ts`      |
| `execution/transport/openrouter.client.ts`        | The send and the generation read on OpenRouter itself (MOD-6, MOD-46)                                                                                                                                | Pinning, permit or bounds, which are `execution/transport/guarded-transport.client.ts`      |
| `execution/transport/scripted-provider.client.ts` | The same two calls answered by a caller's script, reaching no network (MOD-45)                                                                                                                       | Any network call, which is `execution/transport/openrouter.client.ts`                       |
| `execution/transport/transport.rules.ts`          | Which configuration and request are refused, the endpoint URL and the effect id header (MOD-1, MOD-2)                                                                                                | Request bytes or I/O, which are `execution/transport/guarded-transport.client.ts`           |
| `execution/transport/transport.types.ts`          | The transport configuration, the send context and the provider endpoint                                                                                                                              | Step shapes, which are `execution/step/step.types.ts`                                       |
| `execution/transport/transport.errors.ts`         | The transport's refusal and the capture signal                                                                                                                                                       | The stream guard's error, which is `execution/step/stream-guard.errors.ts`                  |
| `execution/step/step-invocation.service.ts`       | `StepInvocationService`: `prepareWire`, and `invoke` as one send, its native call, the proven-unsent answer and the outcome                                                                          | How a result is judged, which is `execution/step/classify.rules.ts`                         |
| `execution/step/provider-model.client.ts`         | The AI SDK stream over the pinned OpenRouter adapter, and the capture of its wire (MOD-7, MOD-8, MOD-10, MOD-11, MOD-47 to MOD-50, MOD-77)                                                           | Reading the stream, which is `execution/step/step-stream.state.ts`                          |
| `execution/step/step-stream.state.ts`             | The one stream being read: preview offers, stop, first error and cancel acknowledgement                                                                                                              | The caps on its parts, which are `execution/step/stream-guard.state.ts`                     |
| `execution/step/step-cutoff.state.ts`             | When one step must stop: caller abort, deadline and the cleanup bound (MOD-16, MOD-30, MOD-56)                                                                                                       | The outcome of a stopped step, which is `execution/step/step-outcome.rules.ts`              |
| `execution/step/send-record.state.ts`             | What the one send did: permit asked or refused, its effect ids, each kept once, and the first one's report to the caller's port, off the consumer path (MOD-17, MOD-20, MOD-60 to MOD-62)            | Finding the id in the response headers, which is `execution/transport/transport.rules.ts`   |
| `execution/step/preview-handoff.state.ts`         | The bounded, non-blocking queue of preview text (MOD-32, MOD-83 to MOD-85, MOD-87)                                                                                                                   | Reading the stream, which is `execution/step/step-stream.state.ts`                          |
| `execution/step/stream-guard.state.ts`            | The caps of one stream held as it is read, with its single source cancel (MOD-29)                                                                                                                    | What a part adds or whether caps are valid, which is `execution/step/stream-guard.rules.ts` |
| `execution/step/stream-guard.rules.ts`            | Which caps and parts are admitted and what a part adds to the tallies                                                                                                                                | The tallies themselves, which are `execution/step/stream-guard.state.ts`                    |
| `execution/step/stream-guard.types.ts`            | The stream caps and the guard's readable state                                                                                                                                                       | The caller's request and outcome, which are `execution/step/step.types.ts`                  |
| `execution/step/stream-guard.errors.ts`           | The stream guard's error and its reasons                                                                                                                                                             | The transport's refusal, which is `execution/transport/transport.errors.ts`                 |
| `execution/step/classify.rules.ts`                | Whether a native result is an answer, proposals, or why not (MOD-12 to MOD-14, MOD-51 to MOD-55)                                                                                                     | Continuation state, which is `execution/step/continuation.rules.ts`                         |
| `execution/step/continuation.rules.ts`            | Which continuation state a response may carry (MOD-15)                                                                                                                                               | The verdict on the whole result, which is `execution/step/classify.rules.ts`                |
| `execution/step/result-values.rules.ts`           | Which of a native result's values are plain JSON, a usable quantity or a cost                                                                                                                        | Reading them from the SDK's step, which is `execution/step/native-result.mapper.ts`         |
| `execution/step/step-outcome.rules.ts`            | The outcome of a step from what happened: refusal before the send, unknown exposure, usage and evidence (MOD-16 to MOD-19, MOD-21, MOD-56 to MOD-59)                                                 | Validation of the reply's content, which is `execution/step/classify.rules.ts`              |
| `execution/step/native-result.mapper.ts`          | The AI SDK's completed step or failure as a native result: usage, cost, tool calls and content                                                                                                       | Judging the result, which is `execution/step/classify.rules.ts`                             |
| `execution/step/quote.rules.ts`                   | The micro-USD to reserve for a prepared wire, and the unit prices (MOD-39, MOD-63, MOD-64)                                                                                                           | The cost of a sent step, which is `execution/charge/charge.rules.ts`                        |
| `execution/step/routing.rules.ts`                 | OpenRouter routing for one provider and the strict-routing refusal (MOD-9, MOD-40, MOD-65)                                                                                                           | Price arithmetic for a reservation, which is `execution/step/quote.rules.ts`                |
| `execution/step/step.types.ts`                    | What a caller asks of a step, its ports and what it answers                                                                                                                                          | The native result's shape, which is `execution/step/step-result.types.ts`                   |
| `execution/step/step-result.types.ts`             | The SDK's completed step, the native result, the verdict and the observation as the rules read them                                                                                                  | The caller's request and ports, which are `execution/step/step.types.ts`                    |
| `execution/charge/charge.rules.ts`                | The cost of a possibly sent step, stated at once (MOD-42, MOD-66 to MOD-70)                                                                                                                          | The reservation quote, which is `execution/step/quote.rules.ts`                             |
| `execution/charge/charge-record.service.ts`       | `ChargeRecordService`: one bounded read of an earlier call's record (MOD-24, MOD-31, MOD-75, MOD-81)                                                                                                 | What the record means, which is `execution/charge/charge-record.rules.ts`                   |
| `execution/charge/charge-record.rules.ts`         | What a record says of a call, its cost as exact text (MOD-22, MOD-72 to MOD-74)                                                                                                                      | Reading it, which is `execution/charge/charge-record.service.ts`                            |
| `execution/charge/charge-record.types.ts`         | The call asked about and the answers to it                                                                                                                                                           | The charge stated at once, which is `execution/charge/charge.rules.ts`                      |
| `execution/charge/usd-decimal.rules.ts`           | Validation of USD decimal text                                                                                                                                                                       | Money arithmetic, which is `execution/charge/charge.rules.ts`                               |
| `execution/charge/usd-decimal.errors.ts`          | The error of an invalid USD decimal                                                                                                                                                                  | Validation, which is `execution/charge/usd-decimal.rules.ts`                                |

## Owned data

None: the package stores nothing; its consumers keep what it answers.

## Invariants

- **MOD-26** No amount is derived from a floating-point number: a reported cost is the supplier's own text `(not built)`.
- **MOD-27** An outcome is plain data: it holds no provider client, function, stream or credential, so a consumer may store it ([durable execution never holds secrets or clients](../../../docs/system/security-boundaries.md#secrets-and-credentials)).
- **MOD-28** The package reads no ambient configuration: the model, routing, endpoint and credential come only from the configuration a composition root passes. (inspection)

## Bounds

- **MOD-29** **Limit:** a step's stream is stopped, its source cancelled once and its result never accepted when it exceeds any of its caps: events, text UTF-16 code units, metadata bytes (non-text parts and response headers as UTF-8 JSON) or raw body bytes.
- **MOD-30** **Limit:** once a step is stopped, `invoke` returns within the cleanup bound, whether or not the stream's source acknowledges its cancellation or the native call honours the abort.
- **MOD-80** **Limit:** a source cancellation that is not acknowledged within the cleanup bound leaves cleanup unconfirmed.
- **MOD-31** **Limit:** a record read ends by the request bound or the caller's abort, whichever comes first.
- **MOD-81** **Limit:** a record larger than the record bound is not read.

| Policy value                                    | Value                                                                                          | Serves         |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------- |
| Request, response and stream caps               | The composition root's ([Worker](../../../apps/worker/src/roles/story-play-settings.rules.ts)) | MOD-5, MOD-29  |
| `CLEANUP_MS`, the default of `cleanupMs`        | [`models.module.ts`](src/execution/models.module.ts)                                           | MOD-30, MOD-80 |
| `REQUEST_MS`, `RECORD_BYTES`                    | [`charge-record.service.ts`](src/execution/charge/charge-record.service.ts)                    | MOD-31, MOD-81 |
| `MAX_MANTISSA_DIGITS`, `MAX_EXPONENT`           | [`usd-decimal.rules.ts`](src/execution/charge/usd-decimal.rules.ts)                            | MOD-22, MOD-67 |
| `PREVIEW`: waiting chunks, waiting bytes, drain | [`step-invocation.service.ts`](src/execution/step/step-invocation.service.ts)                  | MOD-84, MOD-87 |

## Best effort

- **MOD-32** Text deltas and the deltas of tool-call inputs are offered to the caller's preview publisher as they arrive.
- **MOD-82** Each tool call's input is offered between the pieces `[tool <name>]` and `[/tool]`, each on its own line.
  Inputs written at the same time can alternate inside their marks, and an input that was cut off has no closing mark.
- **MOD-83** Offering a preview piece never waits.
- **MOD-84** A full queue, a refusal or a failing publisher turns preview off for the rest of the step.
- **MOD-85** Preview never delays, fails, retries or changes the step's outcome.
- **MOD-86** Preview never carries reasoning.
- **MOD-87** The preview's drain is bounded and excluded from cleanup.

## Concerns

| Concern                   | Answer                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| Authorization             | MOD-3, MOD-43: the package knows no user; who may send is decided by the caller's permit.          |
| Untrusted input           | MOD-5, MOD-13 to MOD-15, MOD-29, MOD-53, MOD-55, MOD-73, MOD-74                                    |
| Secrets and personal data | MOD-6, MOD-27, MOD-28, MOD-86                                                                      |
| Concurrent calls          | None: every step makes its own guard, cutoff, send record and preview, and the services keep none. |
| Repetition and retry      | MOD-11, MOD-24, MOD-48                                                                             |
| A dependency fails        | MOD-18, MOD-21, MOD-74, MOD-75                                                                     |
| Atomicity                 | None: nothing is written.                                                                          |
| Retention and erasure     | None: nothing is stored.                                                                           |
| Telemetry                 | MOD-47; what a span may contain is another unit's ([Not required](#not-required)).                 |
| Paid or external calls    | MOD-3, MOD-11, MOD-24, MOD-47                                                                      |

## Not required

- The step's lifecycle: reserving, authorizing the one send (the permit), settling, releasing and recovering: [Model Execution](../model-execution/REQUIREMENTS.md) with [Usage](../../commerce/usage/REQUIREMENTS.md).
- Deciding whether a charge is accepted, held or refunded, and any money arithmetic on accounts: [Usage](../../commerce/usage/REQUIREMENTS.md).
- The agent turn, tool execution and cumulative token limits across steps: [Agents](../agents/REQUIREMENTS.md). Models reports each step's counts only ([who accounts cumulative tokens](../../../docs/system/financial-integrity.md#bounds)).
- Choosing between the live and the scripted transport, and refusing a scripted transport in a release: the [Worker](../../../apps/worker/README.md).
- What a trace span may contain: [observability](../../foundation/observability/REQUIREMENTS.md) and [privacy](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- Other providers, modalities, embeddings, general routing, streaming to a client, and a provider abstraction.

## Open questions

- **Needs clarification:** a possibly sent step whose reply is not accepted and states no usable token count is answered `unknown` (`quantity-invalid`), so a provider failure or an abort mid-stream is often `unknown`, while MOD-14, MOD-16 and MOD-56 say failed or cancelled. Which is required? Decides: owner. Waits: MOD-14, MOD-16, MOD-18, MOD-56.
- **Needs clarification:** `createModelServices` accepts stream caps that cannot hold; the first `prepareWire` throws and `invoke` answers `not-sent`. Does the factory refuse them, as MOD-1 does a byte bound? Decides: tech lead. Waits: MOD-1, MOD-29.
