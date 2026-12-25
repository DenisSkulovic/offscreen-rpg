# packages/ai/models requirements

- **ID prefix:** `MOD`
- **Kind:** server package
- **Owns:** one bounded model generation step through the provider: the closed transport, the exact wire, the stream bounds, validation of the native result and the supplier's evidence of what the step cost.
- **Does not own:** the step's lifecycle ([Model Execution](../model-execution/REQUIREMENTS.md)), the agent turn ([Agents](../agents/REQUIREMENTS.md)), or any money decision ([Usage](../../commerce/usage/REQUIREMENTS.md)).

## Purpose

Models turns one admitted generation step into a validated result or a truthful account of what is not known, through OpenRouter's chat completions API.
It sends at most once, and only with the caller's permission ([financial integrity: dispatch](../../../docs/system/financial-integrity.md#required-behavior)).
Consumers: `@offscreen/model-execution` (each model call, its cost and the reading of the supplier's records), `@offscreen/story-play` (the quote and the routing of a writer route), and `apps/worker` (the services of each configured route).

## Interface

### Offers

The entries are `@offscreen/models/execution` and `@offscreen/models/package.json`.

| Name                      | Kind     | Statements                                               |
| ------------------------- | -------- | -------------------------------------------------------- |
| `createModelServices`     | function | MOD-1, MOD-9, MOD-78, MOD-93, MOD-147                    |
| `steps.prepareWire`       | method   | MOD-7, MOD-47, MOD-48, MOD-89, MOD-92                    |
| `steps.invoke`            | method   | MOD-11, MOD-12, MOD-13, MOD-17, MOD-18, MOD-21           |
| `charges.resolveCharge`   | method   | MOD-22, MOD-24, MOD-73 to MOD-75                         |
| `charges.supplier`        | value    | MOD-38                                                   |
| `quoteMicrousd`           | function | MOD-39, MOD-63, MOD-64, MOD-157, MOD-158                 |
| `buildOpenRouterRouting`  | function | MOD-40, MOD-65, MOD-159, MOD-160                         |
| `decideCharge`            | function | MOD-42, MOD-66 to MOD-70                                 |
| `TransportRefusedError`   | class    | MOD-2, MOD-43, MOD-148, MOD-149                          |
| `ModelServicesConfig`     | type     | MOD-1, MOD-9                                             |
| `ModelServices`           | type     | MOD-78                                                   |
| `StepInvocationService`   | type     | MOD-7, MOD-11, MOD-79                                    |
| `ChargeRecordService`     | type     | MOD-22, MOD-38                                           |
| `TransportConfig`         | type     | MOD-1                                                    |
| `LiveTransportConfig`     | type     | MOD-6                                                    |
| `ScriptedTransportConfig` | type     | MOD-45, MOD-146                                          |
| `TransportBounds`         | type     | MOD-2, MOD-5, MOD-60, MOD-142, MOD-143, MOD-144, MOD-145 |
| `WireScript`              | type     | MOD-45                                                   |
| `GenerationScript`        | type     | MOD-22, MOD-133                                          |
| `StepRequest`             | type     | MOD-77, MOD-96                                           |
| `StepTimeout`             | type     | MOD-126                                                  |
| `InvokeContext`           | type     | MOD-3, MOD-20, MOD-32, MOD-57                            |
| `PreparedWire`            | type     | MOD-7, MOD-89                                            |
| `StepOutcome`             | type     | MOD-17, MOD-18, MOD-27, MOD-113                          |
| `StepEvidence`            | type     | MOD-21, MOD-41, MOD-88, MOD-121                          |
| `StepTokens`              | type     | MOD-19, MOD-41                                           |
| `QuoteBounds`             | type     | MOD-63, MOD-158                                          |
| `UnitPrices`              | type     | MOD-39, MOD-65, MOD-157, MOD-164                         |
| `SupplierReply`           | type     | MOD-42                                                   |
| `Charge`                  | type     | MOD-42                                                   |
| `ChargedCall`             | type     | MOD-22, MOD-73, MOD-132                                  |
| `ChargeRecord`            | type     | MOD-22, MOD-73, MOD-74                                   |
| `package.json`            | manifest | MOD-34                                                   |

### Errors

`invoke` answers a result with a `kind` and a `code`, and `resolveCharge` answers a record; neither is thrown.

| Error                                                                                                   | Means                                                                                                             | What changed                                                | Statements                                                   |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------ |
| `TypeError`                                                                                             | `createModelServices` cannot use the configuration, routing or stream caps                                        | Nothing; no service is made                                 | MOD-1, MOD-9, MOD-93, MOD-142 to MOD-147, MOD-153 to MOD-156 |
| `TransportRefusedError` with `url`, `method` or `request_size`                                          | `prepareWire`: the request may not be sent                                                                        | Nothing is sent                                             | MOD-2, MOD-148, MOD-149                                      |
| The SDK's error, or `Error` `wire not captured`                                                         | `prepareWire`: the request cannot be serialized                                                                   | Nothing is sent                                             | MOD-92                                                       |
| `refused`: `permit_refused`, `not_sent`                                                                 | The permit was refused, or never asked                                                                            | Nothing is sent                                             | MOD-17, MOD-43, MOD-114                                      |
| `refused`: `deadline_exhausted`                                                                         | The deadline passed before the send                                                                               | Nothing is sent                                             | MOD-57, MOD-111                                              |
| `cancelled`: `caller_abort`                                                                             | The caller's signal aborted                                                                                       | Nothing is sent, or possibly one; `possiblySent` says which | MOD-16, MOD-58, MOD-110                                      |
| `failed`: `deadline_exhausted`                                                                          | The deadline passed during the step                                                                               | Possibly sent once                                          | MOD-56                                                       |
| `failed`: `transient`, `native_error`                                                                   | The provider call failed, or its object did not parse, with a usable token total                                  | Possibly sent once; not retried                             | MOD-11, MOD-52                                               |
| `failed`: `unsupported_content`, `calls_on_stop`, `empty_answer`, `unexpected_finish`, `object_missing` | The reply is no acceptable answer                                                                                 | Possibly sent once                                          | MOD-14, MOD-52, MOD-105, MOD-106, MOD-107                    |
| `failed`: `invalid_call`, `invalid_input`, `duplicate_call_id`, `no_tool_calls`, `response_mismatch`    | The proposals are malformed                                                                                       | Possibly sent once                                          | MOD-53, MOD-100 to MOD-103, MOD-171                          |
| `failed`: `unsupported_response`, `unsupported_continuation_state`                                      | The reply carries state that is not accepted                                                                      | Possibly sent once                                          | MOD-15, MOD-108, MOD-109, MOD-170                            |
| `refused`: `final_only_proposal`                                                                        | A tool call in a step that offered no tools                                                                       | Possibly sent once                                          | MOD-55                                                       |
| `unknown`: `native_threw`, `native_hung`, `native_malformed`, `cleanup_unconfirmed`                     | What the send did cannot be told                                                                                  | Possibly sent once                                          | MOD-18, MOD-115                                              |
| `unknown`: `quantity_invalid`                                                                           | The reply is not accepted and gave no usable token total: most provider failures and most stops during the stream | Possibly sent once                                          | MOD-116                                                      |
| Record `unavailable`, with a fixed code                                                                 | The supplier's record gives no cost                                                                               | Nothing                                                     | MOD-31, MOD-74, MOD-75, MOD-81, MOD-133 to MOD-141           |
| Record `other_identity`: `model`, `host`                                                                | The record names another model or host                                                                            | Nothing; its cost is not taken                              | MOD-73, MOD-131, MOD-132                                     |

### Configuration

The package reads no environment (MOD-28). These are the members of `ModelServicesConfig`.

| Setting                                                   | Required      | Checked by               | Statements                        |
| --------------------------------------------------------- | ------------- | ------------------------ | --------------------------------- |
| `transport.kind`                                          | Yes           | `requireTransportConfig` | MOD-1, MOD-38                     |
| `transport.baseURL`, `transport.endpointPath`             | Yes           | `requireTransportConfig` | MOD-2, MOD-142, MOD-143           |
| `transport.maxRequestBytes`, `transport.maxResponseBytes` | Yes           | `requireTransportConfig` | MOD-5, MOD-144, MOD-149           |
| `transport.effectIdHeaders`                               | Yes           | `requireTransportConfig` | MOD-60, MOD-145                   |
| `transport.apiKey`                                        | Live only     | Nothing                  | MOD-6                             |
| `transport.script`                                        | Scripted only | `ScriptedProviderClient` | MOD-45, MOD-146                   |
| `transport.generation`                                    | No            | Nothing                  | MOD-22, MOD-133                   |
| `model`                                                   | Yes           | Nothing                  | MOD-8                             |
| `routing`                                                 | Yes           | `requireStrictRouting`   | MOD-9, MOD-153 to MOD-156, MOD-95 |
| `caps`                                                    | Yes           | `requireStreamCaps`      | MOD-29, MOD-93                    |
| `cleanupMs`                                               | No            | Nothing                  | MOD-30, MOD-80                    |
| `timeout`                                                 | No            | Nothing                  | MOD-126                           |

## Required behavior

### Transport

The interface specification is [`transport.types.ts`](src/execution/transport/transport.types.ts).

- **MOD-1** If the transport kind is neither `live` nor `scripted`, `createModelServices` throws a `TypeError`.
- **MOD-142** If the base URL is not an HTTP or HTTPS URL, `createModelServices` throws a `TypeError`.
- **MOD-143** If the endpoint path is not `/chat/completions`, `createModelServices` throws a `TypeError`.
- **MOD-144** If the request or the response byte bound is not a positive safe integer, `createModelServices` throws a `TypeError`.
- **MOD-145** If the effect-id header names are not a list, `createModelServices` throws a `TypeError`.
- **MOD-146** If a scripted transport has no script function, `createModelServices` throws a `TypeError`.
- **MOD-147** `createModelServices` checks its transport, routing and stream caps before any I/O.
- **MOD-38** A transport reports the billing supplier it sends through, independent of any route configuration: a live transport `openrouter`, a scripted transport `scripted` (for [SP-203](../../domain/story-play/REQUIREMENTS.md#required-behavior)).
- **MOD-2** If a request goes to any URL other than the configured endpoint, the transport refuses it with `TransportRefusedError`.
  Nothing is sent.
- **MOD-148** If a request has any method other than `POST`, the transport refuses it with `TransportRefusedError`.
  Nothing is sent.
- **MOD-149** If a request is larger than the request bound, the transport refuses it with `TransportRefusedError`.
  Nothing is sent.
- **MOD-150** The refusals of MOD-2, MOD-148 and MOD-149 come before the permit is asked.
- **MOD-3** Before any I/O, the transport passes the exact request bytes to the caller's synchronous permit port.
- **MOD-43** If the permit port returns anything but the value `true`, the call fails with `TransportRefusedError`.
  Nothing is sent, also when the port answers with a promise.
- **MOD-44** The bytes sent are exactly the bytes the permit port saw.
- **MOD-4** A redirect response is never followed.
- **MOD-151** If the provider answers with a redirect, the call fails.
- **MOD-5** If a response body is larger than the response bound, the stream fails.
- **MOD-6** A live transport sends the configured credential in the `Authorization` header only.
- **MOD-45** A scripted transport answers from the caller's script, which receives the exact permitted bytes.
- **MOD-152** A scripted transport reaches no network.
- **MOD-46** A live transport never runs a script.

### Wire

Constrained by [the amount held derives from the exact final request](../../../docs/system/financial-integrity.md#required-behavior).

- **MOD-7** `prepareWire(request)` returns the exact bytes `invoke` would send for the same request.
- **MOD-89** `prepareWire` returns the SHA-256 and the size of those bytes with them.
- **MOD-47** `prepareWire` sends nothing.
- **MOD-90** `prepareWire` asks no permit.
- **MOD-91** `prepareWire` records no trace span.
- **MOD-48** Two calls of `prepareWire` with the same request return the same bytes.
- **MOD-92** If a request cannot be serialized, `prepareWire` rejects with the SDK's own error, or with the `Error` `wire not captured` when there is none.
  Nothing is sent.
- **MOD-93** If the configured stream caps cannot hold, `createModelServices` throws a `TypeError`.
  Caps cannot hold when one is not a positive safe integer, or when the raw body cap is below another cap.
- **MOD-8** Every request carries the configured model.
- **MOD-95** Every request carries the configured provider routing.
- **MOD-96** Every request carries its own output-token cap.
- **MOD-49** Nothing in a request's instructions, messages or tools changes the model, the routing, provider options or headers.
- **MOD-9** If the routing allows fallbacks, `createModelServices` throws a `TypeError`.
- **MOD-153** If the routing does not require the parameters, `createModelServices` throws a `TypeError`.
- **MOD-154** If the routing does not deny data collection, `createModelServices` throws a `TypeError`.
- **MOD-155** If the routing does not require zero data retention, `createModelServices` throws a `TypeError`.
- **MOD-156** If the routing does not name a non-empty provider allowlist, `createModelServices` throws a `TypeError`.
- **MOD-10** Tools are sent as schemas only.
- **MOD-97** A step with tools is sent with `tool_choice: auto`.
- **MOD-50** A step with no tools sends neither tools nor a tool choice.

### Invocation

Constrained by [unknown tools and invalid inputs are refused](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution).
The interface specification is [`step.types.ts`](src/execution/step/step.types.ts).
Every `failed`, `cancelled` and `refused` of a possibly sent step gives way to `unknown` where MOD-18, MOD-115 or MOD-116 holds.

- **MOD-11** `invoke(request, context)` makes at most one physical send: no retry, resend, repair or regeneration, whatever the failure.
- **MOD-12** When a step finishes with `stop`, no tool calls and non-empty text, its result is an answer that carries that text.
- **MOD-51** Where the request has an output specification, the answer of a step that finishes with `stop` carries the parsed object.
- **MOD-52** If the reply's object does not parse, the step fails.
- **MOD-13** When a step finishes with `tool-calls`, its result is a set of proposals.
- **MOD-98** Proposals stand in the native order.
- **MOD-99** Proposals carry the native response messages.
- **MOD-53** If a proposed call lacks a non-empty call id of its own, the step fails.
- **MOD-174** Where the provider sent a call without an id, or repeated an id, the proposal carries an id that the adapter made.
- **MOD-100** If a proposed call lacks a tool name, the step fails.
- **MOD-101** If the input of a proposed call is not JSON, the step fails.
- **MOD-175** If the calls that the adapter hands over are not those the provider sent, each with the input it sent, the step fails.
- **MOD-172** A call that the provider sent with empty input, and that the adapter hands over, is a proposal with the input `{}`.
- **MOD-102** If a step finishes with `tool-calls` and proposes no call, the step fails.
- **MOD-171** If the native layer marks a call as dynamic or invalid and MOD-54 and MOD-104 do not make it a proposal, the step fails.
- **MOD-103** If the native response messages do not carry each proposed call once, by its call id and tool name, and no other call, the step fails.
- **MOD-54** When the reply calls a tool the request did not offer, the call is a proposal as the supplier sent it, for the caller to refuse (for [AGT-9](../agents/REQUIREMENTS.md)).
- **MOD-104** When the input of a call is refused by its tool's schema, the call is a proposal as the supplier sent it, for the tool to refuse.
- **MOD-55** A tool call in a step whose request has no `tools` is never accepted.
- **MOD-14** If a step finishes for any reason other than `stop` and `tool-calls`, or the provider states no reason, the step fails.
- **MOD-105** If a step without an output specification finishes with `stop` and empty text, the step fails.
- **MOD-106** If a step finishes with `stop` and tool calls, the step fails.
- **MOD-107** If a reply contains content other than text, reasoning and tool calls, the step fails.
- **MOD-15** The only provider continuation state a result carries is the empty OpenRouter `reasoning_details` marker on a tool-call part.
- **MOD-108** If the native content does not corroborate that marker for the same call id, the step fails.
- **MOD-109** If the response messages carry any other provider options or metadata, nonempty reasoning details, or reasoning or file parts, the step fails.
- **MOD-170** If the response messages carry a tool message, a tool result, a tool approval or a part that cannot be read, the step fails.
- **MOD-16** When the caller's signal aborts a possibly sent step, the step ends as `cancelled`.
- **MOD-110** When the caller's signal aborts before the permit is asked, the step ends as `cancelled`.
  The permit is not asked, and nothing is sent.
- **MOD-56** When the request's deadline passes during a possibly sent step, the step ends as `failed`.
- **MOD-57** If the deadline has passed when `invoke` is called, the step is `refused` before the permit is asked.
  Nothing is sent.
- **MOD-111** If the deadline passes after `invoke` is called and before the permit is asked, the step is `refused`.
  Nothing is sent.
- **MOD-112** When the caller's signal has aborted and the deadline has passed, the abort decides how the step ends.
- **MOD-58** A result that completes after the abort or the deadline is never accepted.
- **MOD-17** The outcome states that the request is proven unsent exactly when the permit port was never asked, or refused.
- **MOD-113** Every other outcome states that the request was possibly sent.
- **MOD-114** When a step is proven unsent, not aborted and within its deadline, it is `refused`: with `permit_refused` when the port refused, and with `not_sent` when it was never asked.
- **MOD-18** If the stream cleanup of a possibly sent step is unconfirmed, the step is `unknown`, whatever else happened: never an answer, proposals, a failure or a cancellation.
- **MOD-115** If the native call of a possibly sent step throws, hangs or returns a malformed result, the step is `unknown`, whatever else happened: never an answer, proposals, a failure or a cancellation.
- **MOD-116** If a possibly sent step is not accepted and its reply gave no usable token total, the step is `unknown`, whatever else happened: never a failure or a cancellation.
- **MOD-59** A complete, valid reply is accepted whatever it states of its token counts and cost.
- **MOD-173** MOD-59 holds as well where the adapter cannot read the reply's usage block `(not built)`.
- **MOD-19** The outcome reports the provider's input and output token counts only as the provider reported them.
- **MOD-117** A count the provider did not report is absent, never zero.
- **MOD-118** No token count is estimated.
- **MOD-20** The step reports the provider effect id to the caller's effect-id port once.
- **MOD-119** The step reports the effect id as soon as it is seen.
- **MOD-60** The effect id is the one in the first configured response header that carries one, or else the first response id in the stream.
- **MOD-61** The outcome's evidence lists the reported effect id.
- **MOD-120** When the stream names a second, different effect id, the outcome's evidence lists it too.
- **MOD-62** A failing or slow effect-id port never delays or changes the step.

### Quote and routing

Constrained by [the amount held for a send is derived from the exact final request, the approved immutable price and conservative maxima, rounded up](../../../docs/system/financial-integrity.md#required-behavior).
The caller chooses the route, its prices and its bounds; Models only computes from them.

- **MOD-39** `quoteMicrousd(prices, bounds)` returns, for a prepared wire, the micro-USD to reserve: the input bound at the input price plus the output-token bound at the output price.
- **MOD-157** Prices are whole micro-USD per million tokens, written as decimal strings.
- **MOD-63** Where the caller gives an input-token ceiling, the input bound of a quote is the smaller of that ceiling and the wire's byte length.
- **MOD-158** Where the caller gives no input-token ceiling, the input bound of a quote is the wire's byte length.
- **MOD-64** A quote rounds its input part and its output part each up to a whole micro-USD.
- **MOD-40** `buildOpenRouterRouting(providerId, maxPrice?)` returns OpenRouter's provider routing for only that one provider.
- **MOD-159** The routing of `buildOpenRouterRouting` allows no fallbacks, requires the parameters, denies data collection and requires zero data retention.
- **MOD-65** Where maximum prices are given, in the form of MOD-157, the routing carries them in USD per million tokens.
- **MOD-160** Where maximum prices are given, the routing carries a per-request price of zero.

### Charge

- **MOD-42** `decideCharge(prices, reservedMicrousd, supplier)` states at once, from what a possibly sent step already has, its cost in exact decimal USD and the cost's basis.
- **MOD-161** `decideCharge` reads nothing from the provider.
- **MOD-66** When the response status is 400, 401, 402, 403, 404, 413, 422 or 429, the cost is zero.
- **MOD-162** The basis of a cost of MOD-66 is `estimated` when an effect id was seen and `reported` otherwise.
- **MOD-67** For any other status, a stated cost that is a positive USD decimal (MOD-167) and at most the reservation is taken as `reported`.
- **MOD-163** For any other status, a stated cost of zero is taken as `reported` only where every given price is zero, the price of cached input included.
- **MOD-68** For any other status, a stated cost above the reservation costs the whole reservation, `estimated`.
- **MOD-69** For any other status, without a cost that MOD-67, MOD-163 or MOD-68 takes and with both token counts, the cost is the tokens at the prices, `estimated`.
- **MOD-164** In an estimate, cached input costs its own price, or the input price when none is given.
- **MOD-165** An estimate never counts more cached input than input.
- **MOD-166** An estimate is never above the reservation.
- **MOD-70** For any other status, without a cost that MOD-67, MOD-163 or MOD-68 takes and with a token count missing, the cost is the whole reservation, `estimated`.

### Supplier evidence

Constrained by [a known charge is recorded once, at the exact supplier amount, matched by the supplier's durable identity](../../../docs/system/financial-integrity.md#required-behavior).

- **MOD-21** After a possibly sent step, the outcome's `evidence` carries what the reply itself stated: the effect ids seen, the token counts, the finish reason and the supplier's cost text.
- **MOD-121** When the provider answered a possibly sent step with a refused or failed response, the `evidence` carries its HTTP status.
- **MOD-88** A cost in a step's evidence is decimal text.
- **MOD-122** A step's evidence has a cost only when the reply stated a finite, nonnegative number.
- **MOD-71** A step reads nothing from the provider's record of it, so no step waits for the provider's price.
- **MOD-22** When the supplier's record has the call's effect id, model and execution host, is not bring-your-own-key and states a nonnegative USD decimal (MOD-167), `charges.resolveCharge(call, signal)` answers that cost.
- **MOD-130** The cost `resolveCharge` answers is exactly the text the provider wrote.
- **MOD-72** A record's cost is answered although the call was cancelled, its finish reason is not terminal or its token counts are missing.
- **MOD-73** When a record names another model or host than the call's, `resolveCharge` answers `other_identity`.
- **MOD-131** The cost of a record of another model or host is never taken.
- **MOD-132** For a call whose host was not recorded, any host is another.
- **MOD-74** Every other read answers `unavailable` with a fixed code, and no cost.
- **MOD-133** Where the transport has no provider to ask, the code is `no_provider`.
- **MOD-134** If the provider answers the read with an error status, as for a record it does not have, the code is `http_error`, with that status.
- **MOD-135** If the read fails or is stopped, the code is `read_failed`.
- **MOD-136** If the record is not a JSON object in UTF-8, the code is `malformed`.
- **MOD-137** If the record does not state its id, model and host as text, the code is `incomplete`.
- **MOD-138** If the record has another id than the call's effect id, the code is `other_record`.
- **MOD-139** If the record does not state that the call was not bring-your-own-key, the code is `byok`.
- **MOD-140** If the record states no cost, the code is `no_cost`.
- **MOD-141** If the record's cost is no USD decimal (MOD-167), the code is `invalid_cost`.
- **MOD-24** `resolveCharge` sends at most one request.
  It does not read again: the caller decides when.
- **MOD-75** `resolveCharge` never throws.

### Prepared native step

[Model Execution](../model-execution/REQUIREMENTS.md#required-behavior) runs a step's lifecycle around it, for [SP-58 and SP-65 to SP-69](../../domain/story-play/REQUIREMENTS.md#the-storytellers-step).

- **MOD-35** A prepared native step has no financial port.
- **MOD-77** A step is sent with the instructions, messages, tools, output specification and output-token cap of the admitted request.
- **MOD-36** The supplier's facts are given whether or not the output is valid.
- **MOD-168** If the stream fails after the reply was complete, the evidence still carries the cost and the token counts that the reply stated.
- **MOD-76** The supplier's facts never create financial authority.
- **MOD-37** An answer or proposals observation carries the step's input and output token counts that the provider reported, and no others (for [AGT-36](../agents/REQUIREMENTS.md)).
- **MOD-41** The token counts of the evidence include the cached input and the reasoning output, each only where the provider reported it.
- **MOD-123** The evidence has a finish reason only where the provider reported one, and `other` for one the package does not know.

### Public surface

- **MOD-33** `@offscreen/models/execution` exports at runtime exactly `TransportRefusedError`, `decideCharge`, `createModelServices`, `buildOpenRouterRouting` and `quoteMicrousd`.
- **MOD-78** `createModelServices` creates the services of one route: `steps`, and `charges`, which reads the supplier's records.
- **MOD-79** The operations of `steps` are exactly `prepareWire` and `invoke`, so there is no way to send a step whose result is not validated.
- **MOD-34** `@offscreen/models/package.json` exposes the package manifest.

## Services

Models is these two services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). The transport to the provider is a client, not a service.

| Service                 | Responsible for                                              | Statements                                                                                                                                                                                          | May call | Not its job                                    |
| ----------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------- |
| `StepInvocationService` | Preparing and sending one model step and reading its outcome | MOD-7, MOD-8, MOD-10 to MOD-21, MOD-29, MOD-30, MOD-32, MOD-35 to MOD-37, MOD-41, MOD-47 to MOD-62, MOD-71, MOD-76, MOD-77, MOD-79, MOD-80, MOD-82 to MOD-92, MOD-95 to MOD-129, MOD-168 to MOD-175 | none     | Money: reserving, settling or stating a charge |
| `ChargeRecordService`   | Reading what the supplier recorded a call cost               | MOD-22, MOD-24, MOD-31, MOD-38, MOD-72 to MOD-75, MOD-81, MOD-130 to MOD-141                                                                                                                        | none     | Deciding what to charge                        |

Whole package: MOD-1 to MOD-6, MOD-9, MOD-26 to MOD-28, MOD-33, MOD-34, MOD-39, MOD-40, MOD-42 to MOD-46, MOD-63 to MOD-70, MOD-78, MOD-93 and MOD-142 to MOD-167.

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
| `execution/models.module.ts`                      | `createModelServices`: one route's transport, step service and record service (MOD-9, MOD-28, MOD-78, MOD-93, MOD-147)                                                                               | The configuration rules it applies, which are `execution/transport/transport.rules.ts`      |
| `execution/transport/guarded-transport.client.ts` | The provider as the package reaches it: the `fetch` of one exchange with URL and method pin, permit-first send, request and response bounds, redirect refusal and effect id (MOD-2 to MOD-5, MOD-43) | Which URL, method or header counts, which are `execution/transport/transport.rules.ts`      |
| `execution/transport/openrouter.client.ts`        | The send and the generation read on OpenRouter itself (MOD-6, MOD-46, MOD-134)                                                                                                                       | Pinning, permit or bounds, which are `execution/transport/guarded-transport.client.ts`      |
| `execution/transport/scripted-provider.client.ts` | The same two calls answered by a caller's script, reaching no network (MOD-45, MOD-152, MOD-146)                                                                                                     | Any network call, which is `execution/transport/openrouter.client.ts`                       |
| `execution/transport/transport.rules.ts`          | Which configuration and request are refused, the endpoint URL and the effect id header (MOD-1, MOD-2, MOD-142 to MOD-145, MOD-148)                                                                   | Request bytes or I/O, which are `execution/transport/guarded-transport.client.ts`           |
| `execution/transport/transport.types.ts`          | The transport configuration, the send context and the provider endpoint (MOD-38)                                                                                                                     | Step shapes, which are `execution/step/step.types.ts`                                       |
| `execution/transport/transport.errors.ts`         | The transport's refusal and the capture signal                                                                                                                                                       | The stream guard's error, which is `execution/step/stream-guard.errors.ts`                  |
| `execution/step/step-invocation.service.ts`       | `StepInvocationService`: `prepareWire`, and `invoke` as one send, its native call, the proven-unsent answer and the outcome                                                                          | How a result is judged, which is `execution/step/classify.rules.ts`                         |
| `execution/step/provider-model.client.ts`         | The AI SDK stream over the pinned OpenRouter adapter, and the capture of its wire (MOD-7, MOD-8, MOD-10, MOD-11, MOD-47 to MOD-50, MOD-77, MOD-90 to MOD-92, MOD-95 to MOD-97)                       | Reading the stream, which is `execution/step/step-stream.state.ts`                          |
| `execution/step/step-stream.state.ts`             | The one stream being read: preview offers, stop, first error and cancel acknowledgement                                                                                                              | The caps on its parts, which are `execution/step/stream-guard.state.ts`                     |
| `execution/step/tool-input.state.ts`              | The tool calls of one stream as the provider sent them, against those the adapter hands over (MOD-128, MOD-175)                                                                                      | Reading a frame, which is `execution/step/tool-input.rules.ts`                              |
| `execution/step/tool-input.rules.ts`              | The pieces of tool-call input in one provider frame, and whether two sets of inputs are the same (MOD-128, MOD-172, MOD-175)                                                                         | The inputs of a stream, which are `execution/step/tool-input.state.ts`                      |
| `execution/step/step-cutoff.state.ts`             | When one step must stop: caller abort, deadline and the cleanup bound (MOD-16, MOD-30, MOD-56, MOD-112)                                                                                              | The outcome of a stopped step, which is `execution/step/step-outcome.rules.ts`              |
| `execution/step/send-record.state.ts`             | What the one send did: permit asked or refused, its effect ids, and the report of the first to the caller's port, off the consumer path (MOD-17, MOD-20, MOD-60 to MOD-62)                           | Finding the id in the response headers, which is `execution/transport/transport.rules.ts`   |
| `execution/step/preview-handoff.state.ts`         | The bounded, non-blocking queue of preview text (MOD-32, MOD-83 to MOD-85, MOD-87)                                                                                                                   | Reading the stream, which is `execution/step/step-stream.state.ts`                          |
| `execution/step/stream-guard.state.ts`            | The caps of one stream held as it is read, with its single source cancel (MOD-29, MOD-124)                                                                                                           | What a part adds or whether caps are valid, which is `execution/step/stream-guard.rules.ts` |
| `execution/step/stream-guard.rules.ts`            | Which caps and parts are admitted and what a part adds to the tallies (MOD-29, MOD-93, MOD-169)                                                                                                      | The tallies themselves, which are `execution/step/stream-guard.state.ts`                    |
| `execution/step/stream-guard.types.ts`            | The stream caps and the guard's readable state                                                                                                                                                       | The caller's request and outcome, which are `execution/step/step.types.ts`                  |
| `execution/step/stream-guard.errors.ts`           | The stream guard's error and its reasons                                                                                                                                                             | The transport's refusal, which is `execution/transport/transport.errors.ts`                 |
| `execution/step/classify.rules.ts`                | Whether a native result is an answer, proposals, or why not (MOD-12 to MOD-14, MOD-51 to MOD-55, MOD-98 to MOD-107)                                                                                  | Continuation state, which is `execution/step/continuation.rules.ts`                         |
| `execution/step/continuation.rules.ts`            | Which continuation state a response may carry (MOD-15, MOD-108, MOD-109, MOD-170)                                                                                                                    | The verdict on the whole result, which is `execution/step/classify.rules.ts`                |
| `execution/step/result-values.rules.ts`           | Which of a native result's values are plain JSON, a usable quantity or a cost (MOD-88)                                                                                                               | Reading them from the SDK's step, which is `execution/step/native-result.mapper.ts`         |
| `execution/step/step-outcome.rules.ts`            | The outcome of a step from what happened: refusal before the send, unknown exposure, usage and evidence (MOD-16 to MOD-19, MOD-21, MOD-56 to MOD-59, MOD-110 to MOD-116)                             | Validation of the reply's content, which is `execution/step/classify.rules.ts`              |
| `execution/step/native-result.mapper.ts`          | The AI SDK's completed step or failure as a native result: usage, cost, tool calls and content (MOD-19, MOD-41, MOD-122, MOD-168)                                                                    | Judging the result, which is `execution/step/classify.rules.ts`                             |
| `execution/step/quote.rules.ts`                   | The micro-USD to reserve for a prepared wire, and the unit prices (MOD-39, MOD-63, MOD-64, MOD-157, MOD-158)                                                                                         | The cost of a sent step, which is `execution/charge/charge.rules.ts`                        |
| `execution/step/routing.rules.ts`                 | OpenRouter routing for one provider and the strict-routing refusal (MOD-9, MOD-40, MOD-65, MOD-153 to MOD-156, MOD-159, MOD-160)                                                                     | Price arithmetic for a reservation, which is `execution/step/quote.rules.ts`                |
| `execution/step/step.types.ts`                    | What a caller asks of a step, its ports and what it answers                                                                                                                                          | The native result's shape, which is `execution/step/step-result.types.ts`                   |
| `execution/step/step-result.types.ts`             | The SDK's completed step, the native result, the verdict and the observation as the rules read them                                                                                                  | The caller's request and ports, which are `execution/step/step.types.ts`                    |
| `execution/charge/charge.rules.ts`                | The cost of a possibly sent step, stated at once (MOD-42, MOD-66 to MOD-70, MOD-161 to MOD-166)                                                                                                      | The reservation quote, which is `execution/step/quote.rules.ts`                             |
| `execution/charge/charge-record.service.ts`       | `ChargeRecordService`: one bounded read of an earlier call's record (MOD-24, MOD-31, MOD-75, MOD-81, MOD-133 to MOD-135)                                                                             | What the record means, which is `execution/charge/charge-record.rules.ts`                   |
| `execution/charge/charge-record.rules.ts`         | What a record says of a call, its cost as exact text (MOD-22, MOD-72 to MOD-74, MOD-130 to MOD-132, MOD-136 to MOD-141)                                                                              | Reading it, which is `execution/charge/charge-record.service.ts`                            |
| `execution/charge/charge-record.types.ts`         | The call asked about and the answers to it                                                                                                                                                           | The charge stated at once, which is `execution/charge/charge.rules.ts`                      |
| `execution/charge/usd-decimal.rules.ts`           | Validation of USD decimal text (MOD-167)                                                                                                                                                             | Money arithmetic, which is `execution/charge/charge.rules.ts`                               |
| `execution/charge/usd-decimal.errors.ts`          | The error of an invalid USD decimal                                                                                                                                                                  | Validation, which is `execution/charge/usd-decimal.rules.ts`                                |

## Owned data

None: the package stores nothing; its consumers keep what it answers.

## Invariants

- **MOD-26** No amount is derived from a floating-point number: a reported cost is the supplier's own text `(not built)`.
- **MOD-27** An outcome is plain data: it holds no provider client, function, stream or credential, so a consumer may store it ([durable execution never holds secrets or clients](../../../docs/system/security-boundaries.md#secrets-and-credentials)).
- **MOD-28** The package reads no ambient configuration: the model, routing, endpoint and credential come only from the configuration a composition root passes. (inspection)

## Bounds

- **MOD-29** **Limit:** a step's stream is stopped when it exceeds any of its caps: events, text UTF-16 code units, metadata bytes (non-text parts and response headers as UTF-8 JSON) or raw body bytes.
- **MOD-124** **Limit:** the source of a stream stopped at a cap is cancelled once.
- **MOD-125** **Limit:** the result of a stream stopped at a cap is never accepted.
- **MOD-169** If the stream brings a part of a kind the package does not know, a second text, or a part that cannot be measured, the stream is stopped and its result is never accepted.
- **MOD-30** **Limit:** once a step is stopped, `invoke` returns within the cleanup bound, whether or not the stream's source acknowledges its cancellation or the native call honours the abort.
- **MOD-80** **Limit:** a source cancellation that is not acknowledged within the cleanup bound leaves cleanup unconfirmed, where the source is the adapter's stream and not the connection under it.
- **MOD-126** **Limit:** where stall bounds are configured, a stream whose first or next chunk takes longer than its bound is ended.
- **MOD-31** **Limit:** a record read ends by the request bound or the caller's abort, whichever comes first.
- **MOD-81** **Limit:** a record larger than the record bound is not taken, and its read answers `unavailable` with `too_large`.
- **MOD-167** **Limit:** a USD decimal is digits with an optional fraction and exponent, of at most 64 characters, 32 digits before the exponent and an exponent between -18 and 18.

| Policy value                                               | Value                                                                                          | Serves                 |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------- |
| Request, response and stream caps                          | The composition root's ([Worker](../../../apps/worker/src/roles/story-play-settings.rules.ts)) | MOD-5, MOD-29, MOD-149 |
| `CLEANUP_MS`, the default of `cleanupMs`                   | [`models.module.ts`](src/execution/models.module.ts)                                           | MOD-30, MOD-80         |
| `REQUEST_MS`, `RECORD_BYTES`                               | [`charge-record.service.ts`](src/execution/charge/charge-record.service.ts)                    | MOD-31, MOD-81         |
| `MAX_LEXEME_LENGTH`, `MAX_MANTISSA_DIGITS`, `MAX_EXPONENT` | [`usd-decimal.rules.ts`](src/execution/charge/usd-decimal.rules.ts)                            | MOD-167                |
| `PREVIEW`: waiting chunks, waiting bytes, drain            | [`step-invocation.service.ts`](src/execution/step/step-invocation.service.ts)                  | MOD-84, MOD-87         |

## Best effort

- **MOD-32** Where the caller gives a preview publisher, text deltas and the deltas of tool-call inputs are offered to it as they arrive.
- **MOD-82** Each tool call's input is offered between the pieces `[tool <name>]` and `[/tool]`, each on its own line.
- **MOD-127** When tool-call inputs are written at the same time, their pieces are offered as they arrive and can alternate inside their marks.
- **MOD-128** When the input of a tool call that the provider gave an id of its own is cut off, no closing mark is offered.
- **MOD-83** Offering a preview piece never waits.
- **MOD-84** A full queue, a refusal or a failing publisher turns preview off for the rest of the step.
- **MOD-85** Preview never delays, fails, retries or changes the step's outcome.
- **MOD-86** Preview never carries reasoning.
- **MOD-87** The preview's drain is bounded.
- **MOD-129** The preview's drain is no part of the step's cleanup.

## Concerns

| Concern                   | Answer                                                                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | MOD-3, MOD-43: the package knows no user; who may send is decided by the caller's permit.                                        |
| Untrusted input           | MOD-5, MOD-13 to MOD-15, MOD-29, MOD-53, MOD-55, MOD-73, MOD-74, MOD-100 to MOD-103, MOD-107, MOD-109, MOD-167, MOD-170, MOD-171 |
| Secrets and personal data | MOD-6, MOD-27, MOD-28, MOD-86, MOD-154, MOD-155                                                                                  |
| Concurrent calls          | None: every step makes its own guard, cutoff, send record and preview, and the services keep none.                               |
| Repetition and retry      | MOD-11, MOD-24, MOD-48                                                                                                           |
| A dependency fails        | MOD-18, MOD-21, MOD-74, MOD-75, MOD-115, MOD-116, MOD-121                                                                        |
| Atomicity                 | None: nothing is written.                                                                                                        |
| Retention and erasure     | None: nothing is stored.                                                                                                         |
| Telemetry                 | MOD-91; what a span may contain is another unit's ([Not required](#not-required)).                                               |
| Paid or external calls    | MOD-3, MOD-11, MOD-24, MOD-43, MOD-47                                                                                            |

## Not required

- The step's lifecycle: reserving, authorizing the one send (the permit), settling, releasing and recovering: [Model Execution](../model-execution/REQUIREMENTS.md) with [Usage](../../commerce/usage/REQUIREMENTS.md).
- Deciding whether a charge is accepted, held or refunded, and any money arithmetic on accounts: [Usage](../../commerce/usage/REQUIREMENTS.md).
- The agent turn, tool execution and cumulative token limits across steps: [Agents](../agents/REQUIREMENTS.md). Models reports each step's counts only ([who accounts cumulative tokens](../../../docs/system/financial-integrity.md#bounds)).
- Choosing between the live and the scripted transport, and refusing a scripted transport in a release: the [Worker](../../../apps/worker/README.md).
- What a trace span may contain: [observability](../../foundation/observability/REQUIREMENTS.md) and [privacy](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- Other providers, modalities, embeddings, general routing, streaming to a client, and a provider abstraction.

## Open questions

None: every statement is settled.
