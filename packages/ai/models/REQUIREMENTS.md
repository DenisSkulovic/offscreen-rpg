# packages/ai/models requirements

- **ID prefix:** `MOD`
- **Kind:** server package
- **Owns:** one bounded model generation step through the provider: the closed transport, the exact wire, the stream bounds, validation of the native result and the supplier's evidence of what the step cost.
- **Does not own:** the step's lifecycle ([Model Execution](../model-execution/REQUIREMENTS.md)), the agent turn ([Agents](../agents/REQUIREMENTS.md)), or any money decision ([Usage](../../commerce/usage/REQUIREMENTS.md)).

## Purpose

Models turns one admitted generation step into a validated result or a truthful account of what is not known, through OpenRouter's chat completions API.
It sends at most once, and only with the caller's permission ([financial integrity: dispatch](../../../docs/system/financial-integrity.md#required-behavior)).
Consumers: `@offscreen/model-execution` (each model call, its cost and the reading of the supplier's records), `@offscreen/story-play` (the quote and the routing of a writer route), and `apps/worker` (the services of each configured route).

## Promises

- **MOD-P1** **Sent at most once, and only with leave.** A request reaches the supplier at most once, and only after the caller has said yes to exactly that message. Nothing is sent again, sent on to another address or repaired by itself.
  For: [dispatch](../../../docs/system/financial-integrity.md#required-behavior), [unknown outcomes are read, never repeated](../../../docs/system/durability-and-recovery.md#required-behavior), [Model Execution](../model-execution/REQUIREMENTS.md) (MEX-8).
- **MOD-P2** **What was asked is what is sent.** The message holds the instructions, the conversation, the tools and the limits of the request, and goes to the model and the hosts that were chosen for it. Nothing that a story or a model writes changes where it goes.
  For: [the Storyteller's instructions and the Story Prompt reach it word for word](../../../docs/product/storyteller/profiles-and-settings.md#a-profile-and-a-storys-direction), [no authority from content](../../../docs/system/security-boundaries.md#invariants), [no route stands in for another](../../../docs/system/financial-integrity.md#required-behavior).
- **MOD-P3** **Private words and the key are guarded.** Every request demands a host that neither keeps nor collects what it receives, the key goes to the supplier alone, and no result holds it.
  For: [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials), [the supplier's data-policy controls](../../../docs/decisions/0012-mastra-ai-sdk-openrouter.md#revisit-when).
- **MOD-P4** **The caller knows how much to hold.** Before anything is sent, the caller can see the exact message and learn the amount to hold for it, worked out from that message, the prices and the limits the caller names, and rounded up.
  For: [the amount held for a send](../../../docs/system/financial-integrity.md#required-behavior), [never beyond the limit](../../../docs/product/policies/charges-and-spending.md#invariants), [Model Execution](../model-execution/REQUIREMENTS.md) (MEX-5).
- **MOD-P5** **Every call has a cost at once, stated or estimated.** A call that may have been sent has a cost as soon as it ends: the supplier's own figure, or an estimate that says so and is never more than was held. A missing figure holds back no good answer. Later the supplier's record can be asked, and only the record of that very call counts.
  For: [an unknown cost is estimated](../../../docs/product/policies/charges-and-spending.md#invariants), [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior), [exact amounts](../../../docs/system/financial-integrity.md#invariants), [Model Execution](../model-execution/REQUIREMENTS.md) (MEX-12, MEX-13, MEX-55).
- **MOD-P6** **Only a whole and well-formed answer counts.** An answer, or the model's wish to use a tool, is handed on as it was sent, and only when it is complete and well formed. Anything else ends the call without a result.
  For: [model output is untrusted](../../../docs/system/security-boundaries.md#trust-boundaries), [unfinished work never becomes success](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution), [Agents](../agents/REQUIREMENTS.md) (AGT-9, AGT-14, AGT-22, AGT-23).
- **MOD-P7** **It says truthfully how a call ended.** The caller learns whether nothing was sent, whether the call failed or was stopped, or that nobody can tell. What nobody can tell is never given as a fact.
  For: [an unknown outcome is never made a known one](../../../docs/system/durability-and-recovery.md#invariants), [a call never sent costs nothing](../../../docs/system/financial-integrity.md#required-behavior), [Model Execution](../model-execution/REQUIREMENTS.md) (MEX-10).
- **MOD-P8** **No call without end.** Every call and every look at the supplier's record has a limit on its time and its size, and whoever stops a call is not kept waiting.
  For: [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [cancellation reaches running work](../../../docs/system/durability-and-recovery.md#required-behavior).
- **MOD-P9** **Test play spends nothing and is otherwise the same.** A scripted supplier can stand in for the real one. It reaches no network, is booked under its own name and never answers in place of the real one; everything else works as in a real call.
  For: [scripted and live spending are separate](../../../docs/system/financial-integrity.md#required-behavior), [automated checks are provider-free](../../../docs/system/engineering-environment.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-121, SP-203).
- **MOD-P10** **A call can be followed.** The caller learns what the supplier stated of the tokens used and of how the answer ended, and a developer can watch the answer, without the model's own reasoning, as it is written. Watching changes nothing.
  For: [Storyteller attempts are observable in development](../../../docs/system/observability-and-operability.md#telemetry), [the model work it ran](../../../docs/product/experience/operator-investigation.md#required-behavior), [Agents](../agents/REQUIREMENTS.md) (AGT-36), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-181).
- **MOD-P11** **One small way to a model.** Any server-side package can prepare, price, send and later look up a call through the same few operations. A wrong setup is refused at the start, and nothing here decides about anybody's money.
  For: [every provider call goes through the guarded path](../../../docs/system/financial-integrity.md#required-behavior), [Usage is the sole authority over expense](../../../docs/system/financial-integrity.md#purpose), [Model Execution](../model-execution/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-203).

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
| `StepRequest`             | type     | MOD-77                                                   |
| `StepTimeout`             | type     | MOD-126                                                  |
| `InvokeContext`           | type     | MOD-3, MOD-20, MOD-32, MOD-57                            |
| `PreparedWire`            | type     | MOD-7, MOD-89                                            |
| `StepOutcome`             | type     | MOD-17, MOD-18, MOD-27, MOD-113                          |
| `StepEvidence`            | type     | MOD-21, MOD-41, MOD-88, MOD-121, MOD-123                 |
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
| `cancelled`: `caller_abort`                                                                             | The caller's signal aborted                                                                                       | Nothing is sent, or possibly one; `possiblySent` says which | MOD-16, MOD-110                                              |
| `failed`: `deadline_exhausted`                                                                          | The deadline passed during the step                                                                               | Possibly sent once                                          | MOD-56                                                       |
| `failed`: `transient`, `native_error`                                                                   | The provider call failed, or its object did not parse, with a usable token total                                  | Possibly sent once; not retried                             | MOD-11, MOD-52                                               |
| `failed`: `unsupported_content`, `calls_on_stop`, `empty_answer`, `unexpected_finish`, `object_missing` | The reply is no acceptable answer                                                                                 | Possibly sent once                                          | MOD-14, MOD-52, MOD-105, MOD-106, MOD-107                    |
| `failed`: `invalid_call`, `invalid_input`, `duplicate_call_id`, `no_tool_calls`, `response_mismatch`    | The proposals are malformed                                                                                       | Possibly sent once                                          | MOD-53, MOD-100 to MOD-103, MOD-171                          |
| `failed`: `unsupported_response`, `unsupported_continuation_state`                                      | The reply carries state that is not accepted                                                                      | Possibly sent once                                          | MOD-15, MOD-108, MOD-109, MOD-170                            |
| `refused`: `final_only_proposal`                                                                        | A tool call in a step that offered no tools                                                                       | Possibly sent once                                          | MOD-55                                                       |
| `unknown`: `native_threw`, `native_hung`, `native_malformed`, `cleanup_unconfirmed`                     | What the send did cannot be told                                                                                  | Possibly sent once                                          | MOD-18, MOD-115                                              |
| `unknown`: `quantity_invalid`                                                                           | The reply is not accepted and gave no usable token total: most provider failures and most stops during the stream | Possibly sent once                                          | MOD-116                                                      |
| Record `unavailable`, with a fixed code                                                                 | The supplier's record gives no cost                                                                               | Nothing                                                     | MOD-31, MOD-74, MOD-75, MOD-81, MOD-133 to MOD-141           |
| Record `other_identity`: `model`, `host`                                                                | The record names another model or host                                                                            | Nothing; its cost is not taken                              | MOD-73, MOD-132                                              |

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

- **MOD-1** If the transport kind is neither `live` nor `scripted`, `createModelServices` throws a `TypeError`. (for MOD-P11)
- **MOD-142** If the base URL is not an HTTP or HTTPS URL, `createModelServices` throws a `TypeError`. (for MOD-P11)
- **MOD-143** If the endpoint path is not `/chat/completions`, `createModelServices` throws a `TypeError`. (for MOD-P11)
- **MOD-144** If the request or the response byte bound is not a positive safe integer, `createModelServices` throws a `TypeError`.
  Without it, a limit that is no number would limit nothing. (for MOD-P8, MOD-P11)
- **MOD-145** If the effect-id header names are not a list, `createModelServices` throws a `TypeError`. (for MOD-P11)
- **MOD-146** If a scripted transport has no script function, `createModelServices` throws a `TypeError`. (for MOD-P9, MOD-P11)
- **MOD-147** `createModelServices` checks its transport, routing and stream caps before any I/O.
  Without it, a wrong setup would show only when somebody's call fails. (for MOD-P11)
- **MOD-38** A transport reports the billing supplier it sends through, independent of any route configuration: a live transport `openrouter`, a scripted transport `scripted` (for [SP-203](../../domain/story-play/REQUIREMENTS.md#required-behavior)).
  Without it, real spending could be booked as test play, or the other way round. (for MOD-P9)
- **MOD-2** If a request goes to any URL other than the configured endpoint, the transport refuses it with `TransportRefusedError`.
  Nothing is sent.
  Without it, the story and the key could go to an address that nobody chose. (for MOD-P2, MOD-P3)
- **MOD-148** If a request has any method other than `POST`, the transport refuses it with `TransportRefusedError`.
  Nothing is sent.
  Without it, a request that nobody asked for could leave with the permit of the one that was. (for MOD-P1)
- **MOD-149** If a request is larger than the request bound, the transport refuses it with `TransportRefusedError`.
  Nothing is sent. (for MOD-P8)
- **MOD-150** The refusals of MOD-2, MOD-148 and MOD-149 come before the permit is asked.
  Without it, a call that never left would count as possibly sent, and would be charged. (for MOD-P7)
- **MOD-3** Before any I/O, the transport passes the exact request bytes to the caller's synchronous permit port. (for MOD-P1)
- **MOD-43** If the permit port returns anything but the value `true`, the call fails with `TransportRefusedError`.
  Nothing is sent, also when the port answers with a promise.
  Without it, a caller that is still deciding would count as one that said yes. (for MOD-P1)
- **MOD-44** The bytes sent are exactly the bytes the permit port saw. (for MOD-P1)
- **MOD-4** A redirect response is never followed. (for MOD-P1, MOD-P3)
- **MOD-151** If the provider answers with a redirect, the call fails.
  Without it, somebody else's page could be read as the model's answer. (for MOD-P6)
- **MOD-5** If a response body is larger than the response bound, the stream fails. (for MOD-P8)
- **MOD-6** A live transport sends the configured credential in the `Authorization` header only. (for MOD-P3)
- **MOD-45** A scripted transport answers from the caller's script, which receives the exact permitted bytes. (for MOD-P9)
- **MOD-152** A scripted transport reaches no network. (for MOD-P9)
- **MOD-46** A live transport never runs a script.
  Without it, a participant could get an invented passage in a real story. (for MOD-P9)

### Wire

Constrained by [the amount held derives from the exact final request](../../../docs/system/financial-integrity.md#required-behavior).

- **MOD-7** `prepareWire(request)` returns the exact bytes `invoke` would send for the same request. (for MOD-P2, MOD-P4)
- **MOD-89** `prepareWire` returns the SHA-256 and the size of those bytes with them.
  Without it, the caller could not check at the send that this is the message it held money for. (for MOD-P1)
- **MOD-47** `prepareWire` sends nothing. (for MOD-P1)
- **MOD-90** `prepareWire` asks no permit.
  Without it, the permit for the one send would be used up before the send. (for MOD-P1)
- **MOD-91** `prepareWire` records no trace span.
  Without it, one call would show as two. (for MOD-P10)
- **MOD-48** Two calls of `prepareWire` with the same request return the same bytes.
  Without it, a call taken up again after a crash would no longer be the one that money is held for. (for MOD-P4)
- **MOD-92** If a request cannot be serialized, `prepareWire` rejects with the SDK's own error, or with the `Error` `wire not captured` when there is none.
  Nothing is sent. (for MOD-P7)
- **MOD-93** If the configured stream caps cannot hold, `createModelServices` throws a `TypeError`.
  Caps cannot hold when one is not a positive safe integer, or when the raw body cap is below another cap.
  Without it, a limit could be set that never stops anything. (for MOD-P8, MOD-P11)
- **MOD-8** Every request carries the configured model. (for MOD-P2)
- **MOD-95** Every request carries the configured provider routing. (for MOD-P2, MOD-P3)
- **MOD-49** Nothing in a request's instructions, messages or tools changes the model, the routing, provider options or headers. (for MOD-P2)
- **MOD-9** If the routing allows fallbacks, `createModelServices` throws a `TypeError`.
  Without it, a host that nobody chose could read the story and ask its own price. (for MOD-P2, MOD-P3)
- **MOD-153** If the routing does not require the parameters, `createModelServices` throws a `TypeError`.
  Without it, a host could take the request and ignore its tools or its limit. (for MOD-P2)
- **MOD-154** If the routing does not deny data collection, `createModelServices` throws a `TypeError`. (for MOD-P3)
- **MOD-155** If the routing does not require zero data retention, `createModelServices` throws a `TypeError`. (for MOD-P3)
- **MOD-156** If the routing does not name a non-empty provider allowlist, `createModelServices` throws a `TypeError`. (for MOD-P2, MOD-P3)
- **MOD-10** Tools are sent as schemas only.
  Without it, the supplier could be asked to run a tool itself, where nobody admits the call. (for MOD-P2)
- **MOD-97** A step with tools is sent with `tool_choice: auto`.
  Without it, the model would be forced to use a tool or kept from it, where the caller leaves it the choice. (for MOD-P2)
- **MOD-50** A step with no tools sends neither tools nor a tool choice.
  Without it, the model could go on asking for tools in the step that has to finish the work. (for MOD-P2)

### Invocation

Constrained by [unknown tools and invalid inputs are refused](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution).
The interface specification is [`step.types.ts`](src/execution/step/step.types.ts).
Every `failed`, `cancelled` and `refused` of a possibly sent step gives way to `unknown` where MOD-18, MOD-115 or MOD-116 holds.

- **MOD-11** `invoke(request, context)` makes at most one physical send: no retry, resend, repair or regeneration, whatever the failure. (for MOD-P1)
- **MOD-12** When a step finishes with `stop`, no tool calls and non-empty text, its result is an answer that carries that text. (for MOD-P6)
- **MOD-51** Where the request has an output specification, the answer of a step that finishes with `stop` carries the parsed object. (for MOD-P6)
- **MOD-52** If the reply's object does not parse, the step fails. (for MOD-P6)
- **MOD-13** When a step finishes with `tool-calls`, its result is a set of proposals. (for MOD-P6)
- **MOD-98** Proposals stand in the native order.
  Without it, the tools would run in another order than the model asked for. (for MOD-P6)
- **MOD-99** Proposals carry the native response messages.
  Without it, the model could not be shown its own words in the next step. (for MOD-P6)
- **MOD-53** If a proposed call lacks a non-empty call id of its own, the step fails.
  Without it, a tool's result could not be matched to its call. (for MOD-P6)
- **MOD-174** Where the provider sent a call without an id, or repeated an id, the proposal carries an id that the adapter made.
  Without it, a good call would be lost, or two calls would be taken for one. (for MOD-P6)
- **MOD-100** If a proposed call lacks a tool name, the step fails. (for MOD-P6)
- **MOD-101** If the input of a proposed call is not JSON, the step fails. (for MOD-P6)
- **MOD-175** If the calls that the adapter hands over are not those the provider sent, each with the input it sent, the step fails.
  Without it, a call that was cut off would be handed on with an empty input that the model never gave. (for MOD-P6)
- **MOD-172** A call that the provider sent with empty input, and that the adapter hands over, is a proposal with the input `{}`.
  Without it, a call to a tool that needs no input would be refused. (for MOD-P6)
- **MOD-102** If a step finishes with `tool-calls` and proposes no call, the step fails. (for MOD-P6)
- **MOD-171** If the native layer marks a call as dynamic or invalid and MOD-54 and MOD-104 do not make it a proposal, the step fails. (for MOD-P6)
- **MOD-103** If the native response messages do not carry each proposed call once, by its call id and tool name, and no other call, the step fails.
  Without it, the next step would be built on messages that do not match the calls. (for MOD-P6)
- **MOD-54** When the reply calls a tool the request did not offer, the call is a proposal as the supplier sent it, for the caller to refuse (for [AGT-9](../agents/REQUIREMENTS.md)). (for MOD-P6)
- **MOD-104** When the input of a call is refused by its tool's schema, the call is a proposal as the supplier sent it, for the tool to refuse.
  Without it, the model would never get the tool's refusal and could not correct its input. (for MOD-P6)
- **MOD-55** A tool call in a step whose request has no `tools` is never accepted.
  Without it, the step that has to finish the work would begin new work. (for MOD-P6)
- **MOD-14** If a step finishes for any reason other than `stop` and `tool-calls`, or the provider states no reason, the step fails.
  Without it, an answer cut short by its limit would pass for a whole one. (for MOD-P6)
- **MOD-105** If a step without an output specification finishes with `stop` and empty text, the step fails. (for MOD-P6)
- **MOD-106** If a step finishes with `stop` and tool calls, the step fails. (for MOD-P6)
- **MOD-107** If a reply contains content other than text, reasoning and tool calls, the step fails. (for MOD-P6)
- **MOD-15** The only provider continuation state a result carries is the empty OpenRouter `reasoning_details` marker on a tool-call part.
  Without it, the next step would send back state that nobody has checked. (for MOD-P6)
- **MOD-108** If the native content does not corroborate that marker for the same call id, the step fails. (for MOD-P6)
- **MOD-109** If the response messages carry any other provider options or metadata, nonempty reasoning details, or reasoning or file parts, the step fails. (for MOD-P6)
- **MOD-170** If the response messages carry a tool message, a tool result, a tool approval or a part that cannot be read, the step fails. (for MOD-P6)
- **MOD-16** When the caller's signal aborts a possibly sent step, the step ends as `cancelled`. (for MOD-P7, MOD-P8)
- **MOD-110** When the caller's signal aborts before the permit is asked, the step ends as `cancelled`.
  The permit is not asked, and nothing is sent. (for MOD-P7)
- **MOD-56** When the request's deadline passes during a possibly sent step, the step ends as `failed`. (for MOD-P7, MOD-P8)
- **MOD-57** If the deadline has passed when `invoke` is called, the step is `refused` before the permit is asked.
  Nothing is sent.
  Without it, an answer that comes too late to be used would still be paid for. (for MOD-P8)
- **MOD-111** If the deadline passes after `invoke` is called and before the permit is asked, the step is `refused`.
  Nothing is sent. (for MOD-P8)
- **MOD-112** When the caller's signal has aborted and the deadline has passed, the abort decides how the step ends.
  Without it, a call that somebody stopped would look like one that took too long. (for MOD-P7)
- **MOD-17** The outcome states that the request is proven unsent exactly when the permit port was never asked, or refused. (for MOD-P7)
- **MOD-113** Every other outcome states that the request was possibly sent.
  Without it, a call that the supplier may charge for could be sent again or counted as free. (for MOD-P1, MOD-P7)
- **MOD-114** When a step is proven unsent, not aborted and within its deadline, it is `refused`: with `permit_refused` when the port refused, and with `not_sent` when it was never asked. (for MOD-P7)
- **MOD-18** If the stream cleanup of a possibly sent step is unconfirmed, the step is `unknown`, whatever else happened: never an answer, proposals, a failure or a cancellation.
  Without it, a call that may still be running would count as over. (for MOD-P7)
- **MOD-115** If the native call of a possibly sent step throws, hangs or returns a malformed result, the step is `unknown`, whatever else happened: never an answer, proposals, a failure or a cancellation. (for MOD-P7)
- **MOD-116** If a possibly sent step is not accepted and its reply gave no usable token total, the step is `unknown`, whatever else happened: never a failure or a cancellation.
  Without it, a call whose use nobody knows would pass for an ordinary failure. (for MOD-P7)
- **MOD-59** A complete, valid reply is accepted whatever it states of its token counts and cost.
  Without it, a good passage would be thrown away for want of a number. (for MOD-P5)
- **MOD-173** MOD-59 holds as well where the adapter cannot read the reply's usage block `(not built)`. (for MOD-P5)
- **MOD-19** The outcome reports the provider's input and output token counts only as the provider reported them. (for MOD-P5, MOD-P10)
- **MOD-117** A count the provider did not report is absent, never zero.
  Without it, an unknown use would be charged as none. (for MOD-P5)
- **MOD-20** The step reports the provider effect id to the caller's effect-id port once. (for MOD-P5)
- **MOD-119** The step reports the effect id as soon as it is seen.
  Without it, a crash during the answer would lose the number under which its cost can be found. (for MOD-P5)
- **MOD-60** The effect id is the one in the first configured response header that carries one, or else the first response id in the stream. (for MOD-P5)
- **MOD-120** When the stream names a second, different effect id, the outcome's evidence lists it too.
  Without it, a cost could be booked under the wrong one of two numbers. (for MOD-P5)
- **MOD-62** A failing or slow effect-id port never delays or changes the step.
  Without it, a busy database could hold up or lose a good answer. (for MOD-P5)

### Quote and routing

Constrained by [the amount held for a send is derived from the exact final request, the approved immutable price and conservative maxima, rounded up](../../../docs/system/financial-integrity.md#required-behavior).
The caller chooses the route, its prices and its bounds; Models only computes from them.

- **MOD-39** `quoteMicrousd(prices, bounds)` returns, for a prepared wire, the micro-USD to reserve: the input bound at the input price plus the output-token bound at the output price. (for MOD-P4)
- **MOD-157** Prices are whole micro-USD per million tokens, written as decimal strings.
  Without it, a price in another unit would be taken a million times too high or too low. (for MOD-P4, MOD-P5)
- **MOD-63** Where the caller gives an input-token ceiling, the input bound of a quote is the smaller of that ceiling and the wire's byte length.
  Without it, far more would be held than the call can cost, because a message has more bytes than tokens. (for MOD-P4)
- **MOD-158** Where the caller gives no input-token ceiling, the input bound of a quote is the wire's byte length. (for MOD-P4)
- **MOD-64** A quote rounds its input part and its output part each up to a whole micro-USD. (for MOD-P4)
- **MOD-40** `buildOpenRouterRouting(providerId, maxPrice?)` returns OpenRouter's provider routing for only that one provider. (for MOD-P2)
- **MOD-159** The routing of `buildOpenRouterRouting` allows no fallbacks, requires the parameters, denies data collection and requires zero data retention. (for MOD-P2, MOD-P3)
- **MOD-65** Where maximum prices are given, in the form of MOD-157, the routing carries them in USD per million tokens.
  Without it, the host could ask more than the price that the money was held at. (for MOD-P4)
- **MOD-160** Where maximum prices are given, the routing carries a per-request price of zero.
  Without it, a fee for each request could come on top, for which nobody held money. (for MOD-P4)

### Charge

- **MOD-42** `decideCharge(prices, reservedMicrousd, supplier)` states at once, from what a possibly sent step already has, its cost in exact decimal USD and the cost's basis. (for MOD-P5)
- **MOD-66** When the response status is 400, 401, 402, 403, 404, 413, 422 or 429, the cost is zero.
  Without it, an account would pay for a request that the supplier refused. (for MOD-P5)
- **MOD-162** The basis of a cost of MOD-66 is `estimated` when an effect id was seen and `reported` otherwise.
  Without it, a refusal that was charged after all would never be corrected. (for MOD-P5)
- **MOD-67** For any other status, a stated cost that is a positive USD decimal (MOD-167) and at most the reservation is taken as `reported`. (for MOD-P5)
- **MOD-163** For any other status, a stated cost of zero is taken as `reported` only where every given price is zero, the price of cached input included.
  Without it, a supplier that fills in zero for a cost it does not know would make the call free. (for MOD-P5)
- **MOD-68** For any other status, a stated cost above the reservation costs the whole reservation, `estimated`. (for MOD-P5)
- **MOD-69** For any other status, without a cost that MOD-67, MOD-163 or MOD-68 takes and with both token counts, the cost is the tokens at the prices, `estimated`. (for MOD-P5)
- **MOD-164** In an estimate, cached input costs its own price, or the input price when none is given. (for MOD-P5)
- **MOD-165** An estimate never counts more cached input than input. (for MOD-P5)
- **MOD-166** An estimate is never above the reservation. (for MOD-P5)
- **MOD-70** For any other status, without a cost that MOD-67, MOD-163 or MOD-68 takes and with a token count missing, the cost is the whole reservation, `estimated`.
  Without it, a call whose size nobody knows would count as a small one. (for MOD-P5)

### Supplier evidence

Constrained by [a known charge is recorded once, at the exact supplier amount, matched by the supplier's durable identity](../../../docs/system/financial-integrity.md#required-behavior).

- **MOD-21** After a possibly sent step, the outcome's `evidence` carries what the reply itself stated: the effect ids seen, the token counts, the finish reason and the supplier's cost text.
  Without it, a call whose answer is of no use would lose its cost. (for MOD-P5, MOD-P10)
- **MOD-121** When the provider answered a possibly sent step with a refused or failed response, the `evidence` carries its HTTP status.
  Without it, a request that the supplier refused would be charged as if it had been answered. (for MOD-P5)
- **MOD-88** A cost in a step's evidence is decimal text. (for MOD-P5)
- **MOD-122** A step's evidence has a cost only when the reply stated a finite, nonnegative number. (for MOD-P5)
- **MOD-71** A step reads nothing from the provider's record of it, so no step waits for the provider's price. (for MOD-P5)
- **MOD-22** When the supplier's record has the call's effect id, model and execution host, is not bring-your-own-key and states a nonnegative USD decimal (MOD-167), `charges.resolveCharge(call, signal)` answers that cost. (for MOD-P5)
- **MOD-130** The cost `resolveCharge` answers is exactly the text the provider wrote. (for MOD-P5)
- **MOD-72** A record's cost is answered although the call was cancelled, its finish reason is not terminal or its token counts are missing.
  Without it, a cancelled call would keep its estimate although the supplier states its cost. (for MOD-P5)
- **MOD-73** When a record names another model or host than the call's, `resolveCharge` answers `other_identity`. (for MOD-P5)
- **MOD-132** For a call whose host was not recorded, any host is another. (for MOD-P5)
- **MOD-74** Every other read answers `unavailable` with a fixed code, and no cost. (for MOD-P5)
- **MOD-133** Where the transport has no provider to ask, the code is `no_provider`. (no reason found)
- **MOD-134** If the provider answers the read with an error status, as for a record it does not have, the code is `http_error`, with that status. (no reason found)
- **MOD-135** If the read fails or is stopped, the code is `read_failed`. (no reason found)
- **MOD-136** If the record is not a JSON object in UTF-8, the code is `malformed`. (no reason found)
- **MOD-137** If the record does not state its id, model and host as text, the code is `incomplete`. (no reason found)
- **MOD-138** If the record has another id than the call's effect id, the code is `other_record`. (no reason found)
- **MOD-139** If the record does not state that the call was not bring-your-own-key, the code is `byok`. (no reason found)
- **MOD-140** If the record states no cost, the code is `no_cost`. (no reason found)
- **MOD-141** If the record's cost is no USD decimal (MOD-167), the code is `invalid_cost`. (no reason found)
- **MOD-24** `resolveCharge` sends at most one request.
  It does not read again: the caller decides when. (for MOD-P8)
- **MOD-75** `resolveCharge` never throws.
  Without it, one record that cannot be read would stop the correction of all the others. (for MOD-P5)

### Prepared native step

[Model Execution](../model-execution/REQUIREMENTS.md#required-behavior) runs a step's lifecycle around it, for [SP-58 and SP-65 to SP-69](../../domain/story-play/REQUIREMENTS.md#the-storytellers-step).

- **MOD-35** A prepared native step has no financial port.
  Without it, two packages would decide about money. (for MOD-P11)
- **MOD-77** A step is sent with the instructions, messages, tools, output specification and output-token cap of the admitted request.
  Without the cap, an answer could cost more than was held for it. (for MOD-P2, MOD-P4)
- **MOD-168** If the stream fails after the reply was complete, the evidence still carries the cost and the token counts that the reply stated. (for MOD-P5)
- **MOD-37** An answer or proposals observation carries the step's input and output token counts that the provider reported, and no others (for [AGT-36](../agents/REQUIREMENTS.md)).
  Without it, Agents would count everything a step was offered as used. (for MOD-P10)
- **MOD-41** The token counts of the evidence include the cached input and the reasoning output, each only where the provider reported it.
  Without it, input read from the supplier's cache would be charged at the full price. (for MOD-P5, MOD-P10)
- **MOD-123** The evidence has a finish reason only where the provider reported one.
  Without it, an answer that broke off would look finished. (for MOD-P10)
- **MOD-176** When the provider reports a finish reason that the package does not know, the finish reason of the evidence is `other`.
  Without it, an ending that nobody knows would look like a known one. (for MOD-P10)

### Public surface

- **MOD-33** `@offscreen/models/execution` exports at runtime exactly `TransportRefusedError`, `decideCharge`, `createModelServices`, `buildOpenRouterRouting` and `quoteMicrousd`. (for MOD-P11)
- **MOD-78** `createModelServices` creates the services of one route: `steps`, and `charges`, which reads the supplier's records. (for MOD-P11)
- **MOD-79** The operations of `steps` are exactly `prepareWire` and `invoke`, so there is no way to send a step whose result is not validated. (for MOD-P6, MOD-P11)
- **MOD-34** `@offscreen/models/package.json` exposes the package manifest. (no reason found)

## Services

Models is these two services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). The transport to the provider is a client, not a service.

| Service                 | Responsible for                                              | Statements                                                                                                                                                                                        | May call | Not its job                                    |
| ----------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------- |
| `StepInvocationService` | Preparing and sending one model step and reading its outcome | MOD-7, MOD-8, MOD-10 to MOD-21, MOD-29, MOD-30, MOD-32, MOD-35, MOD-37, MOD-41, MOD-47 to MOD-62, MOD-71, MOD-77, MOD-79, MOD-80, MOD-82 to MOD-92, MOD-95, MOD-97 to MOD-128, MOD-168 to MOD-176 | none     | Money: reserving, settling or stating a charge |
| `ChargeRecordService`   | Reading what the supplier recorded a call cost               | MOD-22, MOD-24, MOD-31, MOD-38, MOD-72 to MOD-75, MOD-81, MOD-130 to MOD-141                                                                                                                      | none     | Deciding what to charge                        |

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
| `execution/step/provider-model.client.ts`         | The AI SDK stream over the pinned OpenRouter adapter, and the capture of its wire (MOD-7, MOD-8, MOD-10, MOD-11, MOD-47 to MOD-50, MOD-77, MOD-90 to MOD-92, MOD-95, MOD-97)                         | Reading the stream, which is `execution/step/step-stream.state.ts`                          |
| `execution/step/step-stream.state.ts`             | The one stream being read: preview offers, stop, first error and cancel acknowledgement                                                                                                              | The caps on its parts, which are `execution/step/stream-guard.state.ts`                     |
| `execution/step/tool-input.state.ts`              | The tool calls of one stream as the provider sent them, against those the adapter hands over (MOD-128, MOD-175)                                                                                      | Reading a frame, which is `execution/step/tool-input.rules.ts`                              |
| `execution/step/tool-input.rules.ts`              | The pieces of tool-call input in one provider frame, and whether two sets of inputs are the same (MOD-128, MOD-172, MOD-175)                                                                         | The inputs of a stream, which are `execution/step/tool-input.state.ts`                      |
| `execution/step/step-cutoff.state.ts`             | When one step must stop: caller abort, deadline and the cleanup bound (MOD-16, MOD-30, MOD-56, MOD-112)                                                                                              | The outcome of a stopped step, which is `execution/step/step-outcome.rules.ts`              |
| `execution/step/send-record.state.ts`             | What the one send did: permit asked or refused, its effect ids, and the report of the first to the caller's port, off the consumer path (MOD-17, MOD-20, MOD-60, MOD-62)                             | Finding the id in the response headers, which is `execution/transport/transport.rules.ts`   |
| `execution/step/preview-handoff.state.ts`         | The bounded, non-blocking queue of preview text (MOD-32, MOD-84, MOD-85, MOD-87)                                                                                                                     | Reading the stream, which is `execution/step/step-stream.state.ts`                          |
| `execution/step/stream-guard.state.ts`            | The caps of one stream held as it is read, with its single source cancel (MOD-29, MOD-124)                                                                                                           | What a part adds or whether caps are valid, which is `execution/step/stream-guard.rules.ts` |
| `execution/step/stream-guard.rules.ts`            | Which caps and parts are admitted and what a part adds to the tallies (MOD-29, MOD-93, MOD-169)                                                                                                      | The tallies themselves, which are `execution/step/stream-guard.state.ts`                    |
| `execution/step/stream-guard.types.ts`            | The stream caps and the guard's readable state                                                                                                                                                       | The caller's request and outcome, which are `execution/step/step.types.ts`                  |
| `execution/step/stream-guard.errors.ts`           | The stream guard's error and its reasons                                                                                                                                                             | The transport's refusal, which is `execution/transport/transport.errors.ts`                 |
| `execution/step/classify.rules.ts`                | Whether a native result is an answer, proposals, or why not (MOD-12 to MOD-14, MOD-51 to MOD-55, MOD-98 to MOD-107)                                                                                  | Continuation state, which is `execution/step/continuation.rules.ts`                         |
| `execution/step/continuation.rules.ts`            | Which continuation state a response may carry (MOD-15, MOD-108, MOD-109, MOD-170)                                                                                                                    | The verdict on the whole result, which is `execution/step/classify.rules.ts`                |
| `execution/step/result-values.rules.ts`           | Which of a native result's values are plain JSON, a usable quantity or a cost (MOD-88)                                                                                                               | Reading them from the SDK's step, which is `execution/step/native-result.mapper.ts`         |
| `execution/step/step-outcome.rules.ts`            | The outcome of a step from what happened: refusal before the send, unknown exposure, usage and evidence (MOD-16 to MOD-19, MOD-21, MOD-56, MOD-57, MOD-59, MOD-110 to MOD-116)                       | Validation of the reply's content, which is `execution/step/classify.rules.ts`              |
| `execution/step/native-result.mapper.ts`          | The AI SDK's completed step or failure as a native result: usage, cost, tool calls and content (MOD-19, MOD-41, MOD-122, MOD-123, MOD-168, MOD-176)                                                  | Judging the result, which is `execution/step/classify.rules.ts`                             |
| `execution/step/quote.rules.ts`                   | The micro-USD to reserve for a prepared wire, and the unit prices (MOD-39, MOD-63, MOD-64, MOD-157, MOD-158)                                                                                         | The cost of a sent step, which is `execution/charge/charge.rules.ts`                        |
| `execution/step/routing.rules.ts`                 | OpenRouter routing for one provider and the strict-routing refusal (MOD-9, MOD-40, MOD-65, MOD-153 to MOD-156, MOD-159, MOD-160)                                                                     | Price arithmetic for a reservation, which is `execution/step/quote.rules.ts`                |
| `execution/step/step.types.ts`                    | What a caller asks of a step, its ports and what it answers                                                                                                                                          | The native result's shape, which is `execution/step/step-result.types.ts`                   |
| `execution/step/step-result.types.ts`             | The SDK's completed step, the native result, the verdict and the observation as the rules read them                                                                                                  | The caller's request and ports, which are `execution/step/step.types.ts`                    |
| `execution/charge/charge.rules.ts`                | The cost of a possibly sent step, stated at once (MOD-42, MOD-66 to MOD-70, MOD-162 to MOD-166)                                                                                                      | The reservation quote, which is `execution/step/quote.rules.ts`                             |
| `execution/charge/charge-record.service.ts`       | `ChargeRecordService`: one bounded read of an earlier call's record (MOD-24, MOD-31, MOD-75, MOD-81, MOD-133 to MOD-135)                                                                             | What the record means, which is `execution/charge/charge-record.rules.ts`                   |
| `execution/charge/charge-record.rules.ts`         | What a record says of a call, its cost as exact text (MOD-22, MOD-72 to MOD-74, MOD-130, MOD-132, MOD-136 to MOD-141)                                                                                | Reading it, which is `execution/charge/charge-record.service.ts`                            |
| `execution/charge/charge-record.types.ts`         | The call asked about and the answers to it                                                                                                                                                           | The charge stated at once, which is `execution/charge/charge.rules.ts`                      |
| `execution/charge/usd-decimal.rules.ts`           | Validation of USD decimal text (MOD-167)                                                                                                                                                             | Money arithmetic, which is `execution/charge/charge.rules.ts`                               |
| `execution/charge/usd-decimal.errors.ts`          | The error of an invalid USD decimal                                                                                                                                                                  | Validation, which is `execution/charge/usd-decimal.rules.ts`                                |

## Owned data

None: the package stores nothing; its consumers keep what it answers.

## Invariants

- **MOD-26** No amount is derived from a floating-point number: a reported cost is the supplier's own text `(not built)`. (for MOD-P5)
- **MOD-27** An outcome is plain data: it holds no provider client, function, stream or credential, so a consumer may store it ([durable execution never holds secrets or clients](../../../docs/system/security-boundaries.md#secrets-and-credentials)). (for MOD-P3)
- **MOD-28** The package reads no ambient configuration: the model, routing, endpoint and credential come only from the configuration a composition root passes. (inspection)
  Without it, a stray setting of the machine could send a story to another place. (for MOD-P2)

## Bounds

- **MOD-29** **Limit:** a step's stream is stopped when it exceeds any of its caps: events, text UTF-16 code units, metadata bytes (non-text parts and response headers as UTF-8 JSON) or raw body bytes. (for MOD-P8)
- **MOD-124** **Limit:** the source of a stream stopped at a cap is cancelled once.
  Without it, the supplier could go on writing an answer that nobody reads. (for MOD-P8)
- **MOD-125** **Limit:** the result of a stream stopped at a cap is never accepted. (for MOD-P6)
- **MOD-169** If the stream brings a part of a kind the package does not know, a second text, or a part that cannot be measured, the stream is stopped and its result is never accepted. (for MOD-P6)
- **MOD-30** **Limit:** once a step is stopped, `invoke` returns within the cleanup bound, whether or not the stream's source acknowledges its cancellation or the native call honours the abort. (for MOD-P8)
- **MOD-80** **Limit:** a source cancellation that is not acknowledged within the cleanup bound leaves cleanup unconfirmed, where the source is the adapter's stream and not the connection under it.
  Without it, a call that may still be running would count as stopped. (for MOD-P7)
- **MOD-126** **Limit:** where stall bounds are configured, a stream whose first or next chunk takes longer than its bound is ended. (no reason found)
- **MOD-31** **Limit:** a record read ends by the request bound or the caller's abort, whichever comes first. (for MOD-P8)
- **MOD-81** **Limit:** a record larger than the record bound is not taken, and its read answers `unavailable` with `too_large`. (for MOD-P8)
- **MOD-167** **Limit:** a USD decimal is digits with an optional fraction and exponent, of at most 64 characters, 32 digits before the exponent and an exponent between -18 and 18.
  Without it, a damaged figure could be taken for a cost. (for MOD-P5)

| Policy value                                               | Value                                                                                          | Serves                 |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------- |
| Request, response and stream caps                          | The composition root's ([Worker](../../../apps/worker/src/roles/story-play-settings.rules.ts)) | MOD-5, MOD-29, MOD-149 |
| `CLEANUP_MS`, the default of `cleanupMs`                   | [`models.module.ts`](src/execution/models.module.ts)                                           | MOD-30, MOD-80         |
| `REQUEST_MS`, `RECORD_BYTES`                               | [`charge-record.service.ts`](src/execution/charge/charge-record.service.ts)                    | MOD-31, MOD-81         |
| `MAX_LEXEME_LENGTH`, `MAX_MANTISSA_DIGITS`, `MAX_EXPONENT` | [`usd-decimal.rules.ts`](src/execution/charge/usd-decimal.rules.ts)                            | MOD-167                |
| `PREVIEW`: waiting chunks, waiting bytes, drain            | [`step-invocation.service.ts`](src/execution/step/step-invocation.service.ts)                  | MOD-84, MOD-87         |

## Best effort

- **MOD-32** Where the caller gives a preview publisher, text deltas and the deltas of tool-call inputs are offered to it as they arrive. (for MOD-P10)
- **MOD-82** Each tool call's input is offered between the pieces `[tool <name>]` and `[/tool]`, each on its own line.
  Without it, a developer could not tell what the model says from what it asks a tool to do. (for MOD-P10)
- **MOD-128** When the input of a tool call that the provider gave an id of its own is cut off, no closing mark is offered.
  Without it, an input that was cut off would look whole. (for MOD-P10)
- **MOD-84** A full queue, a refusal or a failing publisher turns preview off for the rest of the step.
  Without it, a slow watcher would pile up text in memory without end. (for MOD-P8, MOD-P10)
- **MOD-85** Preview never delays, fails, retries or changes the step's outcome. (for MOD-P10)
- **MOD-86** Preview never carries reasoning. (for MOD-P10)
- **MOD-87** The preview's drain is bounded.
  Without it, a watcher that takes nothing would keep the text of finished calls in memory. (for MOD-P8)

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
- Choosing the model, its host, the prices and the limits of a call: the consumer's route, for example [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-202, SP-206).
- What a trace span may contain: [observability](../../foundation/observability/REQUIREMENTS.md) and [privacy](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- Other providers, modalities, embeddings, general routing, streaming to a client, and a provider abstraction.

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** the supplier states a cost that is higher than the amount held, and only the amount held is counted, as an estimate. The rest is added when the supplier's record is read; when it cannot be read within a day, the account has used more than its allowance shows. The [system](../../../docs/system/financial-integrity.md#invariants) books such a charge in full, and Usage can take it (USG-25). MOD-68 describes today's build and conflicts with that. Target: a cost the supplier stated counts in full at once. Decides: the tech lead, how. Waits: MOD-P5, MOD-67, MOD-68.
- **Defect:** the cost of an answer passes through a rounded number before it is booked, where the [system](../../../docs/system/financial-integrity.md#invariants) wants the supplier's exact figure. The library that reads the reply turns it into one ([README](README.md#known-gaps)). Decides: the tech lead, how. Waits: MOD-26.
- **Defect:** a complete answer whose block of token counts cannot be read is thrown away and counted as an estimate ([README](README.md#known-gaps)). No supplier is known to send one. Decides: the tech lead, how. Waits: MOD-173.

### Questions for the owner

- **Needs clarification:** what do we tell people about the companies that receive their story? To write, the story's text goes to OpenRouter and from there to the company that runs the model. Every request demands that the company running the model neither keeps nor collects the text; it demands nothing of OpenRouter itself. The [privacy page](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story) says only that no one else can read a story, and the [stakeholders page](../../../docs/product/foundations/stakeholders.md#affected-parties) that model providers act under their own terms. For pictures the same question is [already open](../../../docs/system/privacy-and-data-lifecycle.md#erasure). Choices: say on the privacy page that the text is sent, to whom and on which demand, or leave it unsaid. Recommended: say it, and make the demand a promise of the product. Decides: the owner. Waits: MOD-P3, MOD-154, MOD-155.

### For the tech lead to find out

- **Needs clarification:** what keeps a request within the input limit it is priced at? A route may name such a limit (MOD-63), and nothing was found that refuses a longer request, so one could cost more than was held. It is safe only where the limit is the most the model accepts at all. Recommended: say that it has to be that, or refuse a longer request. Decides: the tech lead. Waits: MOD-P4, MOD-63.
- **Needs clarification:** under which name does each host appear in the supplier's record? Only OpenAI's is known here, from earlier evidence. For any other host the name of the route is compared letter by letter, and where the record writes it otherwise, it counts as another call's: the reading ends (USG-187) and the estimate stays for good. Recommended: check the name when a route is set up. Decides: the tech lead. Waits: MOD-22, MOD-73.
- **Needs clarification:** what happens to a tool that brings its own function? The library then runs it during the call, before anybody has admitted it. Agents hands over descriptions only, so this does not happen today, and no statement forbids it. The [system](../../../docs/system/security-boundaries.md#trust-boundaries) makes a tool call a proposal, never an effect. Recommended: refuse such a tool before the send. Decides: the tech lead. Waits: MOD-P6, MOD-10.
- **Needs clarification:** may a live route use an address without encryption? MOD-142 takes HTTP as well as HTTPS, and nothing in the Worker's settings refuses it, so the key and the story could cross the network in the open. Recommended: HTTPS only for a live transport. Decides: the tech lead. Waits: MOD-P3, MOD-142.
- **Needs clarification:** who learns that the supplier refuses our own account, because its credit is used up or its key no longer holds? Every story then fails like after an ordinary model failure. The evidence holds the status (MOD-121), and nothing was found that watches for it. Recommended: an alert on 401 and 402. Decides: the tech lead. Waits: MOD-P10, MOD-121.
- **Needs clarification:** which three facts still need a statement? That the package writes no log, which its tests check without one; that the text of an error it throws or hands on holds nothing private; and that a request holds no words but the caller's. Recommended: add them, each with its test. Decides: the tech lead. Waits: MOD-P2, MOD-P3, MOD-77, MOD-92.
- **Needs clarification:** who reads why a record gave no cost? Nine reasons are told apart, and Model Execution treats all of them alike and records none. Recommended: count them in its trace of a pass, so that an operator sees why estimates stay. Decides: the tech lead. Waits: MOD-133, MOD-134, MOD-135, MOD-136, MOD-137, MOD-138, MOD-139, MOD-140, MOD-141.
- **Needs clarification:** is a supplier that falls silent to be given up before the deadline? MOD-126 allows it and nobody sets it; the deadline ends such a call anyway, only later. Recommended: set it in the Worker once it is measured how long models pause. Decides: the tech lead. Waits: MOD-126.
- **Needs clarification:** who reads the package's manifest through its public entry? Nobody was found. Recommended: settle it once for all sets, with ENT-37. Decides: the tech lead. Waits: MOD-34.
