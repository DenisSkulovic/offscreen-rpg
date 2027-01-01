# Storyhand — model selection and routing

**Status:** exploratory feature proposal; not baselined, not Ready, not a construction packet.  
**Source baseline:** `DenisSkulovic/offscreen-rpg`, remote `main`, [`44527a4cc2d6fd9b3f44097644f1681ed6dca404`](https://github.com/DenisSkulovic/offscreen-rpg/commit/44527a4cc2d6fd9b3f44097644f1681ed6dca404), inspected 2027-01-01. No local worktree, runtime, paid calls or tests inspected/run. Reconcile against current HEAD and active work before planning. No GitHub writes authorized or attempted.

## 1. Owner intent and boundaries

The owner wants to consider exposing actual model names with intuitive categories such as cheap/fast or expensive/deliberate, with a default, and to permit a participant to change the selected model before setup, during setup, and during an ongoing story. OpenRouter gives access to many models. The owner asks for research and a design to hand to Claude Code for further investigation and preparation of GitHub work. This is approval to explore, not approval of the concrete catalogue, prices, plan restrictions or automatic fallback behavior proposed below.

Recommended: show real, versioned model names and a curated selection with a default, speed and relative allowance-consumption labels. A switch is free, affects only future admitted work, never changes published story facts, and is not itself a generation command. Keep live versus scripted as an independent transport mode. Do not expose raw provider IDs, URLs, credentials, arbitrary sampling knobs or the entire upstream catalogue in the first increment. No automatic multi-model routing or cross-model failover in the first increment.

## 2. Industry findings (public documentation checked 2027-01-01)

- [ChatGPT picker](https://help.openai.com/en/articles/20001354-choosing-a-model-in-chatgpt): effort/speed-oriented options and explicit models where available.
- [Claude model, effort and thinking settings](https://support.claude.com/en/articles/8664678-change-the-model-effort-and-thinking-settings): explicit models, change during a conversation, separate effort/thinking settings.
- [Perplexity Pro Search](https://www.perplexity.ai/help-center/en/articles/10352903-what-is-pro-search): Best automatic option and explicit selection.
- [AI Dungeon model switching](https://help.voyage.io/faq/how-do-i-change-the-ai-model-im-using), [model differences](https://help.voyage.io/ai-model-differences), [settings](https://help.voyage.io/understanding-settings): story-level choice, versions, context and credit costs, recommended dynamic models.
- [NovelAI story settings](https://docs.novelai.net/en/text/editor/storysettings/): per-story model selector and account defaults.
- [OpenRouter models API](https://openrouter.ai/docs/api_reference/models), [provider routing](https://openrouter.ai/docs/guides/routing/provider-selection), [model fallbacks](https://openrouter.ai/docs/guides/routing/model-fallbacks), [Auto Router](https://openrouter.ai/docs/guides/routing/routers/auto-router): discovery metadata, explicit model selection, independent inference-host routing, fallback and automatic selection. Auto has no fixed token price; default model fallback can include content moderation refusals. Provider `require_parameters`, price ceilings and privacy controls matter; ZDR flags alone may permit safety-retention endpoints depending on account policy. Never blindly mirror these options into Storyhand.

Industry conclusion: a curated selector with sensible default and optional explicit overrides fits both consumer and storytelling patterns. Automatic routing is a distinct capability, not a prerequisite for model choice.

## 3. Current source and constraints

| Source anchor | Observation |
|---|---|
| `packages/domain/story-play/src/schemas/writer-routes.schema.ts` | `WRITER_ROUTES` is `{ live?: route, scripted?: route }`, each with one model and caps for setup/opening/continuation. |
| `packages/ai/models/src/schemas/model-settings.schema.ts` | Typed supplier, host (`providerId`), model ID, endpoint, input/output/cached prices and limits. |
| `packages/ai/models/src/schemas/model-route.rules.ts` | Route includes source, billing supplier, model item, inference host. |
| `packages/ai/models/src/execution/step/routing.rules.ts` | Pins host, prohibits fallback, requires parameters, denies collection, requests ZDR, caps prompt/completion and per-request price. |
| `apps/worker/src/roles/story-play.module.ts` `createModels`; `packages/domain/story-play/src/story/writer-model.types.ts` | Worker builds at most one `ModelServices` per mode at startup. |
| `packages/domain/story-play/src/steps/admission/step-admission.service.ts` `admit`, `toHeld`, `readStartOffer`; `step-admission.rules.ts` | Admission derives one allocation and task policy from mode, not a user model; allocation stores source/supplier/item, not host. |
| `packages/domain/story-play/src/writing/turn/model-step/model-step.service.ts` `writerOf`, `callModel`; `story/running-attempt.types.ts` | Execution selects writer by `attempt.mode`; running attempt has no explicit immutable model-config revision. Risk of drift across rollout, even when supplier/model accounting identity is unchanged. Existing route mismatch checks are necessary, not full config pinning. |
| `packages/domain/stories/src/configuration/configuration.service.ts`, `configuration.repository.ts`, `admission-capture.service.ts`, `story/operation.schema.ts` | Immutable configuration revisions, expected revision, receipts already exist; no model preference. `save` digest currently includes profile selection, not model. Every path that appends a config must carry forward the choice. |
| `packages/domain/story-play/src/schemas/shapes.schema.ts` | Start and choice/retry contracts lack model selection; setup/first-passage already have revision checks. |
| `packages/commerce/usage/REQUIREMENTS.md` USG-62, USG-131, USG-17 | Per-model scope and route allocations already supported. No new ledger needed. |
| `packages/commerce/entitlements/src/feature.service.ts` | Empty feature catalogue, all checks refused as invalid input. Do not assume plan-based model access already works. |
| `packages/commerce/pricing/REQUIREMENTS.md` | Stripe membership offers, not inference price authority. Do not move model rates into this package merely because of its name. |

Binding documents: `docs/product/story/configuration.md` (changes affect future work), `docs/product/storyteller/profiles-and-settings.md` (profile is creative instructions, not model), `docs/product/policies/charges-and-spending.md` (no monetary figures on participant screens; soft admission limits and no separate cost-confirmation prompt), `docs/product/policies/access-and-entitlements.md` (feature and funding separate), `docs/system/financial-integrity.md` (exact route, one send, immutable approved price, unknown charges), `docs/system/security-boundaries.md` (no untrusted routing, no secrets), `.agents/stacks/llm/model-inputs.md` (input identity/versioning and evaluation). This proposal changes the product and component requirements before code.

## 4. Recommended target

### User behavior

- Default a new story to the current recommended eligible concrete model version, displayed before paid setup. Existing stories keep their chosen version; changing the platform default affects only new stories. An optional account-level preferred model can be added later; unavailable preferred model requires an explicit choice, not a silent expensive substitution.
- Present a small catalogue (initially propose three qualified models across useful cost bands, grow toward five to eight if useful). Show real name/version, short description, approximate relative allowance use and observed latency. Categories are presentation, not entitlement or financial keys. No dollar amounts or credits unless the owner explicitly revises the existing product policy.
- Selection is separate from the Storyteller profile, story prompt, live/scripted mode, reasoning effort and illustration model. A different model does not invalidate a prepared or generated setup; it only changes who writes subsequent requested work.
- A story administrator may change the model before setup, between setup and opening, during play, or while work runs. A running/queued admitted attempt keeps its pinned model; the new selection is labelled for the next new attempt. Preserve story and configuration authorization; for future multi-participant stories, the actor/payer must independently be entitled and funded at admission.
- Failure: ordinary retry preserves creative configuration, base, option and selected model identity, subject to current valid price/host revision and re-admission. Explicit “retry with another model” is a distinct, deliberate new attempt of the same step, not a replacement choice or repeat of an unknown send. It must not import incompatible opaque provider reasoning state; verify workspace and tool-effect idempotency before supporting it. Do not auto-retry a failed or uncertain provider send. The explicit switch-and-retry action can be a later increment if its semantics are not yet settled.
- Unavailable/retired model remains identified on historical and existing story screens; tell the participant to select a replacement for new work. Previously admitted attempts either execute their exact still-safe route or terminate truthfully before an incompatible send. No automatic downgrade/upgrade/fallback.

### Three different choices

1. Product choice: which version of a model the person wants (or the default chosen at story creation).
2. Technical route: exact approved provider host, model ID, supplier, endpoint, parameters, token limits and price revision resolved before admission; not browser input.
3. Execution: every call uses the admitted route and priced wire; verifies the pinned configuration and current safety eligibility before sending. Actual reported model/host evidence is recorded/checked; disagreement is treated as an execution/financial anomaly, never silently relabelled.

Use a common immutable technical route identity/digest and stable public model-version key. The active offer revision is distinct from the version of the model itself: revised prices and caps may govern new admissions after they are shown/validated, but a different concrete model requires explicit selection. Historical calls reference their original settings and actual settlement. Persist references to immutable non-secret catalogue revisions rather than duplicate mutable environment objects or serialize a provider client.

### Catalogue lifecycle and sourcing

Recommend one reviewed catalogue release, with a shared authoritative active revision for API and Worker (e.g. immutable DB revisions activated through the existing release/migration pattern, not a per-request vendor lookup). For a minimal first increment compare existing code/release configuration with this pattern: if code-backed, ensure cross-version rollout admission and old-revision worker compatibility are explicitly guarded; don't create parallel sources. An upstream discovery/read job or local CLI may fetch OpenRouter model/endpoint metadata and propose additions, price changes, retirement or missing capabilities. It must not promote a model, alter approved prices, or use live inference by itself. Metadata is advisory, never financial authority. No arbitrary endpoint supplied by an operator/browser. Require a reviewed, allowlisted host, strict privacy (including no safety retention if our policy demands it), parameters, context/output limits, upper prices and supported charge types. Fail closed if policy, revision or price is unknown/stale; retain old revisions for active attempts and audit, with bounded service-instance caches. Model deactivation needs a clear admission/send boundary; use an authoritative operational block for a newly unsafe route, with no new sends and normal settlement of already sent work.

### Admission and transactions

- Browser submits only public model key/expected revisions and normal operation identity. Runtime validation rejects unknown/disabled/unauthorized IDs, untrusted prices/host/model settings, and stale selection. Same-key replay must return original result, even if the default or catalogue has since changed; conflicting same-key payload refuses.
- Save a model selection with Stories' expected revision, existing receipt and story lock; no provider call, spending, or implicit regeneration. Include selection in digest and every carried-forward configuration. Prefer existing command pattern; no parallel preference table for the same fact.
- On new paid command, first resolve existing idempotent result under current resource authority. For a genuinely new attempt, capture the story revision and the intended offer/catalogue revision shown to the actor; refuse on conflicting stale selection, including race between another tab changing model and a paid click. Preserve finance-first lock ordering and avoid supplier/network calls while locked. Resolve approved route/caps, check model availability and any feature entitlement independently from Usage, open the exact route allocation, and persist the attempt's immutable model-config revision atomically with the operation. Refusal rolls back new work. Soft limit admission stays: do not compare a projected full task cost against remaining allowance. Existing per-send quote and task cap still bind.
- Worker reads pinned attempt config, resolves/caches exact ModelServices by immutable revision rather than mode alone; validates route, model identity, host, price policy, limits and settings identity against admission before each new physical send. No fallback to current defaults if revision unavailable. Recovery/replay uses original call identity/wire and no additional send. Use existing Model Execution settlement, preserve actual/estimated/unknown status and model-specific Usage scopes.
- Public reads expose selected/active model name and version; developer/authorized operator evidence shows the admitted route and actual provider/model identity where available, prices, token usage, costs and configuration revision/digest, with no new private content in telemetry. No need for a new SSE channel; existing state invalidation and future structured execution timeline can carry this information through their owners.

### Candidate allocation (requires independent allocation review)

| Owner | Responsibility |
|---|---|
| Models | Technical model/host contract, immutable technical settings/price revisions, metadata adapter, service creation, exact wire and provider-policy checks; change existing “consumer chooses settings” boundary if shared catalogue moves here. |
| Storyteller | Product-level offered models, default, display labels and writing-specific qualification; story-task caps may stay with Story Play. No duplicated price store. |
| Stories | Versioned story model preference and authorized edits; stable model-version identity, not transport secrets. |
| Story Play | Resolve selected offer at admission, story context, task limits, retry policy and immutable attempt pin. |
| Model Execution | Funded calls, settings/wire identity, recording actual outcome and settlement. |
| Usage | Existing account/platform route-scoped allocation and accounting; no catalogue, UX or model selection. |
| Entitlements | Model-specific access only if owner chooses a genuine premium feature. Initially all vetted live models available within allowance; no needless membership gate. |
| API / Worker / Web | Thin composition, catalogue projection, execution factory lifecycle, shared picker used in creation/setup/play, authorized inspection. |

No new package mandated; decide final service/folder lists through repository procedure. Do not mix supplier rates with Stripe Pricing/Plans.

## 5. Rejected/deferred alternatives

- Hide all models: simple onboarding, but blocks experimentation and writing-style choice; a default and a small picker achieve simplicity without withholding useful control.
- List every OpenRouter model automatically: incompatible tools/context, unstable versions/host availability, retention and pricing uncertainty; metadata alone is not qualification.
- OpenRouter Auto (`openrouter/auto`) immediately: model chosen at request time and price belongs to actual routed model. Violates the current explicit route, immutable quote and no-fallback contract unless admission/settlement are redesigned for the complete eligible set. Prefer Storyhand-owned deterministic policy later, resolving and admitting a concrete model before any send. Router must not see story data without authorization/privacy policy or create an unmetered paid call. No automatic routing around content safety.
- Dynamic provider failover: different axis from model choice. Current MOD-9/MOD-40 prohibit it. Later assess eligible equivalent hosts, exact price maxima and accounting, retry/failure and privacy semantics separately. No ambiguous repeat send.
- Automatic model choice for every tool/model step: loses consistency and complicates provider continuation state, cache, spend and evaluation. First pin one concrete model per whole attempt; future role/task routing may admit all explicit allocations before execution.

## 6. Requirements, dependencies and adjacent findings

Revise product configuration/profiles and story creation/reading UI policies; STY-8, STY-18, STY-29, STY-32, STY-56 and related create/save/capture rules; SP-11/12/15, SP-40–44, SP-202, SP-241, SP-277 (not built), SP-341, SP-364–370, SP-461 and start/choice/retry/read contracts; MOD-9/40/65/78/179–187, MOD-P2/P4/P11 and model settings ownership; MEX-5/8/97–100/194 and model identities. Preserve all financial, authorization, privacy, idempotency, scripted/live isolation and story publication requirements. Update API/OpenAPI and web component requirement sets, not just implementation. Entitlements ENT-38/22 and policy only if feature gating approved. Reconcile exact requirement list on current HEAD.

Existing work to coordinate:
- [#769](https://github.com/DenisSkulovic/offscreen-rpg/issues/769): exact model/settings/input identity at admission; do not duplicate. SP-277 catches changed route/tools/limits, currently not built.
- [#253](https://github.com/DenisSkulovic/offscreen-rpg/issues/253): reasoning-model continuation support. Blocks qualification of models requiring unsupported reasoning state; preserve its privacy restrictions and coordinate #809/#811 where appropriate.
- [#266](https://github.com/DenisSkulovic/offscreen-rpg/issues/266): SDK vs direct OpenRouter decision closed; don't reopen merely for a picker. Read outcome/ADR before implementation.
- [#185](https://github.com/DenisSkulovic/offscreen-rpg/issues/185): normalized provider refusals; no automatic safety circumvention.
- [#160](https://github.com/DenisSkulovic/offscreen-rpg/issues/160): Entitlements skeleton waiting for first genuine feature; premium model access is optional owner decision, not a prerequisite.
- [#773](https://github.com/DenisSkulovic/offscreen-rpg/issues/773), [#776](https://github.com/DenisSkulovic/offscreen-rpg/issues/776), #762: fixed evaluation cases and recordings. Qualification should reuse these, not build another harness.

Existing Models requirement defects merit early attention: deployment-local unpinned model IDs and no explicit sampling/reasoning defaults; context overflow may silently trim input; gpt-4o-mini in setup guide is deprecated at OpenAI with shutdown 2027-01-14 ([OpenAI documentation](https://developers.openai.com/api/docs/guides/predicted-outputs)); verify OpenRouter host independently. Current API/worker drift and `quoteMicrousd` assumptions deserve negative tests (same supplier/model, changed host/prices/limits; oversized context, unbounded extra charges). OpenRouter's current `zdr` flag may include safety retention unless explicitly excluded, so check effective policy before offering any route. None of these are claims of observed runtime incidents.

## 7. Suggested increments and proof criteria

1. **Technical catalogue and identity:** two distinct scripted-compatible route fixtures, validated immutable revisions and active offering, model resolution; no paid sends. Reject invalid or stale metadata, unknown/disabled model, incompatible host/capabilities/price/privacy and deployment mismatch. Tests prove old in-flight attempts do not change under catalog update or rolling deployment; no runtime upstream fetch during transaction. Include migration for existing stories with explicit legacy/default attribution, never fabricate historic model identity. Preserve earlier records and original call settlement. Retire mode-only model route selection once replacement complete.
2. **Story selection:** shared picker in creation/setup/play; default pinned for new stories, free revision save with authorization and receipts, explicit next-attempt label, read projection. Test selection without generation, prepared setup, switch while running, stale tab, simultaneous save/choose, duplicate start/save/choice, no allowance, revoked/retired model, denied actor. Unknown mutation outcome uses existing reconciliation. Existing live/scripted paths still isolated.
3. **Funded multi-model execution:** exact per-attempt catalog revision and Usage allocation; worker selects by pinned identity. Scripted end-to-end story uses model A for setup, B for opening, A for continuation; checks exact wire/model, costs and historical display, no duplicate provider send. Exercise mismatched host/price/settings even for same model ID, rollout, lost acknowledgements, retry semantics, output/context bounds, actual/estimated/unknown charge accounting. Test per-model limits independently of overall allowance. Real route qualification is separate and paid only with owner approval.
4. **Evaluation and operational catalogue:** qualify selected live models on fixed cases and long-context/multi-step/tool/structured-output cases, measure total cost per successful passage, p50/p95 latency, publication success, invalid tool calls, correction/retry, narrative quality and coherence. Display qualitative labels grounded in these results. Add admin enable/disable and metadata refresh only to the extent needed, with reason/audit and revision safety.
5. **Optional evolution:** explicit retry with another model, user default preference, premium entitlements, reasoning-effort profiles, and automatic pre-admission routing after separate approved designs. No requirement to build all in the first epic.

## 8. Owner decisions remaining

Recommended defaults, pending approval: (1) named models + cost/speed labels, not dollar amounts; (2) all approved models accessible under existing allowance, no premium feature gates initially; (3) per-story concrete version, default resolved when creating story, no silent replacement; (4) switch affects next newly admitted attempt, not current work; explicit alternate-model retry requires deliberate action; (5) no dynamic model/provider fallback initially; (6) initial catalogue membership determined by actual Storyhand evaluation, not this proposal's illustrative brands; (7) metadata and exact pricing revisions under reviewed activation, no uncontrolled upstream changes. Decide whether user monetary visibility is wanted before any design that exposes currency/credit figures. Decide any changed retry workspace/reasoning semantics and emergency deactivation policy before baselining. No paid evaluations or infrastructure spend without authorization.

This proposal is intended for independent review and refinement against the current source, not direct delegation to an implementation swarm. No requirements edited, no migration drafted, no GitHub issues created, no tests run, no live model called.
