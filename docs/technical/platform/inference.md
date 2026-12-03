# Models and inference

**Status (2026-12-03, DB-D01 R6):** the guarded paid path, OpenRouter transport, Temporal plugin, Usage package and inference-custody CLI were retired after a read-only custody inspection found no live obligation. Passages below describing them are the retired design and a requirement list for any future funded path, not current source.

Source baseline: `07ff78b08d9a5d221d0484bbc8a9fa3451ac5aa0` (2026-12-03). The maintained Node-only workspace is [`@offscreen/models`](../../../packages/ai/models/README.md), formerly `@offscreen/inference`. The [package contract](../../../packages/ai/models/CONTRACT.md) retains the detailed Inference Foundation E1 protocol. Historical package names in evidence describe their original revision.

## Selected boundary

Agents decides bounded generation and permitted tool use inside Workflow-safe execution. Models owns trusted route selection, request serialization, guarded transport, normalization and SDK result delivery. [Usage](spending-and-entitlements.md) owns admission, reservations, dispatch permits, settlement and recovery. Native Activity execution identity and the admitted financial operation must agree; a new Run does not inherit permission. The current Worker probe is not a funded inference consumer. No public inference endpoint or second service is selected.

| Source within `packages/ai/models/src` | Role |
| --- | --- |
| `requests/`, `routing/` | Fixed recipe, route, bounds, canonical wire and preflight |
| `execution/guarded-model.ts`, `guard-contract.ts`, `model-result.ts` | Mandatory guard and settled result projection |
| `temporal/activity-binding.ts` | Native identity, deadline and clock checks |
| `providers/openrouter/` | Bounded transport, observation, exact usage/cost and generation lookup |
| `plugin.ts`, `operator-lookup.ts` | Trusted host composition and operator recovery adapter |

The existing E1 text specimen supports direct typed output or one required static read followed by typed output. It does not select future Storyteller schemas or general tool execution. Keep provider objects and credentials out of Workflow history and browser/API input. The trusted guard must refuse unsupported modes, arbitrary routes/options, redirects, fallback, downloads and provider-executed tools. Do not bypass it with a raw credentialed transport.

## Dispatch and recovery guarantees

Before a physical send, resolve the exact admitted operation and native Activity, validate the fixed route and wire, reserve all applicable budgets, recheck current authority and deadline, durably authorize dispatch, and consume the exact one-use permit. Bound transport by the remaining safe deadline (the current 20-second transport ceiling is a maximum, not a guaranteed allowance). Never hold SQL locks over network calls. Do not automatically retry a potentially sent or ambiguously committed attempt. A known stored result must be validated and settled before delivery; an unknown outcome retains conservative exposure and requires reconciliation. Never invent zero cost, usage or an external generation ID. Known and unavailable facts remain distinct; supplier expense and customer valuation remain separate. Redact raw prompts, responses, secret headers and private inputs from routine evidence.

Dry-run, packet inspection, hold and observation are distinct from paid dispatch. None is a grant; a future consumer must explicitly design any such interface. Preserve the existing synthetic history and provider-free fixture isolation.

## Realization and qualification

Source exists for the guard, static recipes, OpenRouter adapter, metering and custody integration. Use the package README for offline tests; the former native qualification suite was retired (DB-D01 R1). Ordinary package tests must not use a provider or shared infrastructure. No current-HEAD runtime or funded qualification is asserted here. Preserve the earlier IF-SA-P02-M01 limitation: native qualification callbacks rely on attached current phase/cleanup control; reassess originating-phase binding before introducing detached callbacks or overlapping phases.

Before funded execution, prove the actual source and protected SQL role/lock boundaries, atomic complete-budget admission, exact grants and Run/Activity binding, one-send behavior through failure and cancellation, settlement before delivery, and conservative unknown-result reconciliation. Require provider-free native evidence with physical transport counts and replay/recovery, current positive route/provider/account/privacy/egress and credential checks, exclusive paid-lane cutover, explicit bounded grant and owner authorization. An offline SDK fixture, source acceptance or disabled legacy smoke preset is not funded permission. Start with synthetic nonprivate input. No exact upstream endpoint, provider invoice hard cap, data residency or cache hit is guaranteed by this design alone.

## Deferred evolution

Streaming, general routing, additional modalities, production sizing and direct consumers need separately designed boundaries and proof. Asynchronous media needs separate submission, polling, result and artifact identities. Preserve actual metering units, versioned projections, one-expense conservation and safe recovery. No speculative package split or paid activation is commissioned.

Original [contract at the pre-reset revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/0be3a9fa17433dbe4de911ecfe58acd551a69e19/docs/technical/platform/inference.md) preserves historical selection and proof rationale.
