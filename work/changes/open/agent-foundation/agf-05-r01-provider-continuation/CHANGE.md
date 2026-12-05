# AGF-05-R01 | Preserve the provider-originated empty reasoning_details continuation marker

**State:** READY, commissioned 2026-12-05 (owner Wave IV final correction). Corrects the AGF-05 finding; reopens no design.

**Defect.** The pinned `@openrouter/ai-sdk-provider@3.1.0` attaches `providerOptions: {openrouter: {reasoning_details: []}}` to the first tool-call part of `responseMessages` (observed at the AGF-05 seam). **Correction after construction (verified against the pinned dist):** the adapter reads a tool-call part's `reasoning_details` only when the array is nonempty (`findFirstReasoningDetails`), and the empty part-level marker is not sent. The empty-array preservation in the upstream 2.8.1 change concerns the message-level option path, which this adapter version does not populate here and which CTX still refuses. Preserving the exact part-level marker is therefore wire-neutral but keeps the native message byte-identical for any adapter or version that does read it; nonempty details are never admitted. The strict Agents context allowlist refused the part, ending the turn `invalid-proposal`; the AGF-05 fixture hid this by stripping every `providerOptions`.

**Decision (smallest correction).**

- Context (`packages/ai/agents/src/context/message-window.ts`): an assistant **tool-call** part may carry `providerOptions` only when it is exactly `{openrouter: {reasoning_details: []}}` (plain records, one key each, an empty array). Rebuilt as a fresh copy. Every other shape is refused `part-not-allowed`: other keys, other providers, caller options such as `provider`, nonempty details, message-level options, options on text/result parts. Size, serialization and pairing limits unchanged.
- Lane (`packages/ai/models/src/execution/execute-generation.ts`): a proposal or answer whose assistant `responseMessages` carry any provider field other than that exact marker on a tool-call part (including reasoning parts and nonempty details) is rejected `unsupported-continuation-state` **after** settlement of the known expense and **before** any tool effect or next dispatch. The marker is accepted only from the native response (never from request data) and only for the selected OpenRouter route.
- Fixture: remove the AGF-05 `stripProviderOptions`/`withoutProviderOptions` workaround; prove the unmodified continuation reaches the core byte-identical and that the second outbound synthetic HTTP body is the adapter's own replay (no `reasoning_details`, `tool_calls` intact).
- Future native reasoning continuation (nonempty details) stays unqualified and is recorded under the context capability owner (CTX deferred list); no new subsystem.

**Scale:** three Agents/Models source paths, tests and one doc line; no dependency or lockfile change.
