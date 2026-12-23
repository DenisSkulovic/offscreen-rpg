# Models requirements

Component requirements of `@offscreen/models`, ID prefix `MOD`. **Owns:** one bounded model generation step through the provider: the closed transport, the exact wire, the stream bounds, validation of the native result, and the supplier's evidence of what the step cost. **Does not own:** the step's lifecycle (reservation, dispatch authorization, settlement and recovery), the agent turn, or any money decision. The source map, development notes and known gaps are in the [README](README.md).

## Purpose

Turn one admitted generation step into either a validated result or a truthful account of what is not known, sending at most once and only with the caller's permission ([financial integrity: dispatch](../../../docs/system/financial-integrity.md#required-behavior)). Consumers: Story Play's writer, which runs the step's lifecycle around it ([paid steps](../../domain/story-play/REQUIREMENTS.md#required-behavior)), and the Worker, which composes the transport and the invoker. The provider is OpenRouter's chat completions API, reached through the AI SDK and its OpenRouter adapter.

## Required behavior

**Transport.** The interface specification is `TransportConfig` in [`transport.types.ts`](src/execution/transport/transport.types.ts) and `fetchFor` of [`GuardedTransportService`](src/execution/transport/guarded-transport.service.ts).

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

## Invariants

- **MOD-26** No amount is derived from a floating-point number: a reported cost is the supplier's own text. `(not built)`
- **MOD-27** An outcome is plain data: it holds no provider client, function, stream or credential, so a consumer may store it ([durable execution never holds secrets or clients](../../../docs/system/security-boundaries.md#secrets-and-credentials)).
- **MOD-28** The package reads no ambient configuration: the model, routing, endpoint and credential come only from the configuration a composition root passes. (inspection)

## Bounds

- **MOD-29** **Limit:** a step's stream is stopped, its source cancelled once and its result never accepted when it exceeds any of its caps: events, text UTF-16 code units, metadata bytes (non-text parts and response headers as UTF-8 JSON) or raw body bytes.
- **MOD-30** **Limit:** once a step is stopped, `invoke` returns within the cleanup bound, whether or not the stream's source acknowledges its cancellation or the native call honours the abort. An unacknowledged cancellation leaves cleanup unconfirmed.
- **MOD-31** **Limit:** a record read ends by the request bound or the caller's abort, whichever comes first, and a record larger than the record bound is not read.
- **Policy:** the request, response and stream caps are chosen by the composition root ([Worker](../../../apps/worker/src/roles/story-play.ts)); the cleanup bound, the record's request bound and the record bound are constants in [`src/execution/`](src/execution/).

## Best effort

- **MOD-32** Text deltas are offered to the caller's preview publisher as they arrive. Offering never waits. A full queue, a refusal or a failing publisher turns preview off for the rest of the step. Preview never delays, fails, retries or changes the step's outcome, never carries reasoning, and its drain is bounded and excluded from cleanup.

## Not required

- The step's lifecycle: reserving, authorizing the one send (the permit), settling, releasing and recovering: [Story Play](../../domain/story-play/REQUIREMENTS.md#required-behavior) with [Usage](../../commerce/usage/REQUIREMENTS.md).
- Deciding whether a charge is accepted, held or refunded, and any money arithmetic: [Usage](../../commerce/usage/REQUIREMENTS.md).
- The agent turn, tool execution and cumulative token limits across steps: [Agents](../agents/REQUIREMENTS.md). Models reports each step's counts only ([who accounts cumulative tokens](../../../docs/system/financial-integrity.md#bounds)).
- Choosing between the live and the scripted transport, and refusing a scripted transport in a release: the [Worker](../../../apps/worker/README.md).
- What a trace span may contain: [observability](../../foundation/observability/REQUIREMENTS.md) and [privacy](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- Other providers, modalities, embeddings, general routing, streaming to a client, and a provider abstraction.
