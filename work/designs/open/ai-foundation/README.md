# AI-D01 | Models and agents foundation renewal

**Standing:** owner-selected Design investigation, 2026-12-04; not ratified, Ready or commissioned. **Existing workspaces:** `packages/ai/models` and `packages/ai/agents`. **Kind:** coordinated renewal. Selection baseline `8925815edbfb8399cd13e1d502f4c35eee1d60d9`; re-read current main before design work.

## Owner intent

Design the reusable AI engineering foundation as one coherent responsibility study. Consolidate MDL-D01 and AGT-D01 into this assignment, without assuming the existing package split, names, public contracts, provider abstractions, workflow structures or test machinery are correct. One, two or several focused packages may result; package count is not a goal. Establish a conventional native-first foundation from which future domain agents (including Storyteller) can be built.

## Scope and decisions

- Inspect actual Models and Agents source, manifests, tests, exports, SDK versions, consumers and the previous batch's retirement of guarded paid execution and the custom Temporal runtime. Separate useful capabilities/guarantees from obsolete implementation and stale documentation. Preserve unique evidence and existing unresolved provider/financial obligations.
- Establish how mainstream SDKs currently handle model selection/configuration, ordinary generation, streaming, structured outputs, tools/tool loops, stop conditions, usage, errors, retries and cancellation. Start with the installed Vercel AI SDK/native provider APIs and actual upstream examples; compare alternatives only for material gaps. No hand-written universal provider protocol or agent engine by default.
- Investigate ordinary synchronous/streamed calls versus durable execution using the native Temporal SDK and supported integration where needed. Decide deterministic workflow versus side-effect boundaries, workflow/activity ownership, retries, cancellation and ambiguous provider effects. Coordinate first real workload activation with the generic Worker/Temporal/DEV/INFRA owners; no dummy workload or replacement shared runtime wrapper.
- Determine the minimal public API, package boundaries and dependency directions, including typed tools and schemas, observability and safe provider configuration. Avoid circular dependencies, speculative registries, agent-role taxonomies, domain-specific prompts and generic abstractions without a demonstrated consumer. Storyteller and other domain agents remain separate future designs.
- Decide usage/spend and entitlement integration seams with USG-D01/ENT-D01 without taking ownership of billing or financial ledgers. Paid execution must remain inactive/fail closed until reserve-before-spend, bounded budget, single-use authorization, idempotent settlement and ambiguous-effect recovery are established by their owners. No permissive fake permit, paid provider invocation or hidden funded path. Provider-free fakes/tests only during this assignment.
- Provide a compact proposed tree, representative native composition for ordinary model calls and agent loops and justified durable execution, exact source disposition and a proportionate evidence plan. Resolve consequential architecture choices with the owner before construction planning.

## Existing inputs (superseded separate design assignments)

- [Former Models dossier (MDL-D01)](../models/README.md) and [former Agents dossier (AGT-D01)](../agents/README.md), including their guidance and historical provenance. Their useful questions belong here; they are not parallel active assignments.
- [Models package](../../../../packages/ai/models/README.md), [Agents package](../../../../packages/ai/agents/README.md), [AI family](../../../../packages/ai/README.md), actual source and manifests.
- [Usage](../usage/README.md), [Entitlements](../entitlements/README.md), and current Worker/Temporal/observability foundations. Inspect actual current main as prior integration is ongoing; no legacy wrapper resurrection.

## Working method and authority

Dedicated ChatGPT design owner, to be assigned by the repository owner. Start from the latest published `main`, `AGENTS.md`, `CHATGPT.md`, applicable architecture, design and review rules, and the actual source/test/consumer graph. Establish the ordinary professional solution using current upstream SDK/library documentation and examples before judging inherited machinery. Preserve useful ideas and required guarantees, not necessarily source, names, packages or old proof frameworks. Prefer small native composition and a readable target tree. Resolve consequential choices in this Design before implementation planning; use proportionate review and evidence. Record exact reviewed SHA and any source drift from the previous foundation batch. Coordinate real seams with counterpart owners, not speculative interfaces.

This assignment is investigation and dossier authoring only. No runtime edits, implementation commission, live resource operation, migration, deletion, paid provider call or production exposure. Do not edit the previous batch's active source or shared implementation files. Preserve actual existing obligations and distinguish design selection from construction and qualification. The next milestone is a compact target proposal, ownership/source map, justified choices and proportionate acceptance boundary for owner ratification.

[Current scope amendment (unratified)](OPENROUTER-E1.md): OpenRouter selected first; real maintained SDK integration with fake HTTP only, no funded path. Focused impact review required.

[Original target and native SDK evidence](E1-DRAFT.md): reviewed at b289dd5c by [committee pass 01](committee/pass-01.md). Retained architecture and evidence; provider-free-only scope selection superseded by the amendment above.
