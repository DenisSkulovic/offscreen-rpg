# AGF-05-R01 | Preserve the provider-originated empty reasoning_details continuation marker

**State:** READY, commissioned 2026-12-05 (owner Wave IV final correction). Corrects the AGF-05 finding; reopens no design.

**Defect.** The pinned `@openrouter/ai-sdk-provider@3.1.0` attaches `providerOptions: {openrouter: {reasoning_details: []}}` to the first tool-call part of `responseMessages` (observed at the AGF-05 seam). The same adapter, when the field is present, sends `reasoning_details: []` on the next outbound assistant message and omits it when absent; upstream deliberately preserves the empty array because some providers require its presence on later calls. The strict Agents context allowlist refused the part, ending the turn `invalid-proposal`; the AGF-05 fixture hid this by stripping every `providerOptions`.

**Decision (smallest correction).**

- Context (`packages/ai/agents/src/context/message-window.ts`): an assistant **tool-call** part may carry `providerOptions` only when it is exactly `{openrouter: {reasoning_details: []}}` (plain records, one key each, an empty array). Rebuilt as a fresh copy. Every other shape is refused `part-not-allowed`: other keys, other providers, caller options such as `provider`, nonempty details, message-level options, options on text/result parts. Size, serialization and pairing limits unchanged.
- Lane (`packages/ai/models/src/execution/execute-generation.ts`): a proposal or answer whose assistant `responseMessages` carry any provider field other than that exact marker on a tool-call part (including reasoning parts and nonempty details) is rejected `unsupported-continuation-state` **after** settlement of the known expense and **before** any tool effect or next dispatch. The marker is accepted only from the native response (never from request data) and only for the selected OpenRouter route.
- Fixture: remove the AGF-05 `stripProviderOptions`/`withoutProviderOptions` workaround; prove the unmodified continuation including the second outbound synthetic HTTP body.
- Future native reasoning continuation (nonempty details) stays unqualified and is recorded under the context capability owner (CTX deferred list); no new subsystem.

**Scale:** three Agents/Models source paths, tests and one doc line; no dependency or lockfile change.
