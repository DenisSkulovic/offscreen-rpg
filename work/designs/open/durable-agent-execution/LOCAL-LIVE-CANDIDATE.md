# DUR-D01 | Local paid activation candidate

**Standing:** proposed with focused defense corrections, 2026-12-08 (Europe/Vilnius). Repository `DenisSkulovic/offscreen-rpg`, `main`, source observation `3cae39dfcc26b7eb47797320cca05752842e8409`. Reviewed prior candidate `a2792b60217f3c5621f8bc0de3bb06638d70d661`. This is the narrow first-live successor to ratified DUR E2 and Usage E1, not a rewrite of their architecture, an activation approval, a construction commission or a multi-user rollout. The owner requests first real LLM gameplay and explicitly prefers small, exact implementation assignments and accelerated construction once material invariants are settled. Focused independent defense yielded LL-H01 (exact single-use spending permission) and LL-H02 (complete operator-approved route binding); both are incorporated below. Not independently defended as a whole, not owner-ratified. **Landed source (acceptance and qualification still outstanding per each Change receipt):** DEV-LIVE-01 joined `6afc974854fa4383cd43f3b7976275a2a0a0cda3` (configurable live/scripted development launcher; no financial activation); LIVE-WIRE-01 joined `bcf538859` (provider routing restrictions and route output caps on the writer step path); LIVE-SETTLE-01 joined `30065de17` (Usage settlement disposition propagated into step custody). ADM-D01 is concurrent. Local dirty state unobserved by this edit. Owner's read-only SQL receipt for today's owned checkout reports zero lanes, accounts, policies, operations, attempts, observations and admin actions. This says nothing about external/historical liabilities. This documentation edit performed no native test, migration, credential read, paid request or production source mutation.

## Target

One actual GitHub-authenticated local player, one selected OpenRouter route, one real financial lane in the owned development database, real sponsored allowance managed via Control, actual initialization/opening/continuation under the existing Temporal, Agents, Models, Usage and publication boundaries. Initial payer allowance zero; independent operator activation and a positive allowance do not themselves send a request. Explicit player action and explicit spending permission (below) are both required for paid qualification. Preserve the deterministic scripted path with the same application logic in disposable test environments. Neither production financial activation nor same-database simultaneous live/scripted lanes is selected here. The incoming USG E2 capacity work is not a prerequisite for this single-user, single-active-operation slice; retain its future multi-user objective and existing all-provider liabilities. No payments, wallet, new ledger, generic configuration service, provider gateway, automatic retry or alternative execution engine. The LL-H01 restrictions apply only to local paid qualification; they do not remove intended future product functionality.

## 1. Financial lane and authority

**Candidate selection:** keep native PostgreSQL/Drizzle, existing finance lock and operator-command receipts. Distinguish immutable lane `transport` (`scripted` or `live`) from enabled state: existing `mode` remains `disabled` or `synthetic_only`, with new `live_enabled`. SQL/Drizzle check enforces matching kind and enabled mode. Existing historical E1 rows are scripted by construction; backfill `scripted` in a new migration and make field non-null, without leaving an implicit default for new direct SQL inserts. Never edit 0001 or previous migration history. Preserve identity `(issuer,billing_namespace)`, uniqueness, prior policy revisions, effect claims, original debits and holds. Existing one-lane creation rule remains. No converting or replacing a synthetic lane as a means to enable paid inference. No new lane namespace to escape unresolved expense.

`usage/src/schemas.ts` and `admin.ts`: add optional explicit transport to create/resume commands (no parser default that rewrites the canonical digest of historical commands). Legacy omitted transport is scripted-only. New live create is disabled; resume must explicitly name live transport and match stored immutable transport. Configure never changes transport or enables lane. Preserve the exact existing authorized command, expected-revision CAS, historical same-command readback, route approval, exposure, acknowledgement, policy and headroom checks. A disabled live lane remains a live lane. Admin's ordinary allowance interface never sees these commands. Add focused native migration/command coverage, including refusal of synthetic-to-live activation, historical replay, wrong expected revision, unresolved exposure and hold; no additional operator privilege for online gameplay. Audit column grants must be checked against the actual installed roles, not inferred from source.

`usage/src/db/queries.ts:decideLane/laneEligible`, `operations.ts:TrustedContext/checkAccountAndLane/openIn/reserveIn`, `dispatch.ts:authorizeIn`: require expected transport from the trusted process composition, not browser, model output or caller-supplied admission. Explicitly carry transport in the trusted context; all callers/fixtures name their actual mode. Check lane's immutable transport and corresponding enabled mode at T0/T1/T2; preserve route, current payer and authority, expiry, policy and hold checks. Existing exact replay is observation only, never a new permit. Recovery/settlement/close do not require lane still enabled. Keep single-flight physical dispatch and enforce at T0 for live lanes at most one operation open to new work (`closed_to_new_at IS NULL`) under existing finance lock; exact replay precedes this gate. A closed operation with unresolved expense still blocks as before. Prove initialization closes and clears before opening, and concurrent distinct live T0 requests cannot both win. No concurrency redesign. Use the actual immutable lane binding already on the operation, not a second operation table or user-chosen transport flag.

### LL-H02 | Complete operator-approved route binding (proposed)

Reuse the existing `priceDigest` field as the **complete financial configuration digest** for live routes; document its widened semantics. Scripted historical admissions keep today's narrower digest input until a route is live-qualified.

For **live** routes, canonical `priceDigest` input includes: explicit live transport identity; route ID and version; provider and model; issuer and billing namespace; exact endpoint; price revision and integer unit-price configuration; verified native input-token ceiling; per-step output-token ceiling; route dispatch ceiling; all three phase monetary caps; exact native routing restrictions and allowed billing dimensions. Native price ceilings (`max_price` prompt/completion wire values) must derive from the same integer price configuration, not independently typed numbers.

The live route's approved configuration digest must be calculated from the validated configuration and checked against the protected operator's approval. Never allow a newly calculated digest to approve itself.

Extend `usage/src/schemas.ts:routeApprovalSchema` with an optional `priceDigest`:

- Historical scripted approvals omit it.
- A live lane requires a valid digest on every approved route.
- Scripted approval and historical command digests remain unchanged.
- `configure_lane` verifies the appropriate approval shape for the immutable lane transport.
- `decideLane/laneEligible` requires exact digest equality for live routes.
- Carry the digest through T0, T1 and T2 lane checks.
- `resume_lane` cannot enable a live lane without complete valid approvals.

`writing/route-policy.ts` today hashes a subset of route fields for Story Play quote admission; widen live canonical input to match the operator approval digest above. Retain existing protected operator commands, CAS revisions, receipts and hold semantics.

**LIVE-WIRE-01 (landed)** enforced provider routing restrictions and route output caps on the execution path; it did not widen Usage route approvals or `priceDigest` operator binding. That remains a contained follow-on source slice after ratification.

## 2. Sponsored funding, Control convergence and spending permission

Admin E1 candidate uses a unique Usage payer by `owner_user_id` and absolute `sponsored-lifetime` unselected lifetime account rule in integer microusd. Preserve that contract. Account, platform rules and held/settled expense remain the sole monetary authority. Provision actual payer and account rule with zero allowance through protected local operator commands; do not copy the synthetic helper's USD20/1000 constants, unconditional online authorization or migrator connection into runtime. Use the existing owner-verified local environment and a bounded named offline operator bootstrap; verify target and identity, current emptiness and absence of historical/unresolved custody before enabling live lane. Reuse existing command machinery and receipts; no direct SQL mutation of policy, lane or balance. A partial/unknown bootstrap fails closed and uses exact-command readback; never automatically create a second payer or lane.

**Three distinct authorities (LL-H01):**

1. **Local sponsorship eligibility** — the existing private-file local operator designation: exact actor ID, Usage account UUID, lane UUID and route ID/version. Eligibility only; not a monetary allowance and not permission to spend.
2. **Account allowance** — explicit positive allowance published through Admin/Control with expected revision; required before funded work but not authorization for a specific paid mission.
3. **Explicit spending permission** — a strict immutable single-use authorization for one bounded local qualification mission.

Retain the existing local private-file configuration mechanism and `FundingPolicyProvider` seam in Story Play. Extend the local designation (or companion immutable local permission record loaded by the same validated machinery) with **spending permission** fields:

| Field | Requirement |
| --- | --- |
| Permission UUID | Unique; identifies the operator's immutable authorization (not an authentication credential). |
| Actor ID, Usage account UUID, lane UUID | Exact match to designation and admission. |
| Approved route identity and configuration digest | Exact `routeId`, `routeVersion` and live `priceDigest` (LL-H02). |
| Mission kind | `diagnostic`, generated **Begin**, or **continuation**. |
| Selection digest | From existing Story Play quote semantics only (see below). |
| Phase maxima | Fixed per-phase monetary caps and physical-dispatch maxima. |
| Expiry | Fixed UTC instant; must outlive the admitted 24-hour operation deadline; no rolling expiry. |

**Selection digest sources** (no new browser field):

- **Generated Begin:** existing `selectionDigest` from `launch.ts:quoteOf` / `commands/quotes.ts:selectionDigest` on the submitted selection.
- **Diagnostic and continuation:** existing `commandSelectionDigest` over the exact story and decision tuple (`commands/quotes.ts`, `run-command.ts`).

Use only facts verified by the existing signed quote and command authorization. The permission UUID and canonical permission digest identify authorization; they are not session or API credentials.

**Mission kinds:**

- **Generated Begin** explicitly includes initialization **and** automatic opening of that same story. Require the existing opening policy `continue` for this permission kind. Combined initialization and opening phase maxima bound the entire authorized chain.
- **Continuation** covers exactly one selected player intention.
- **Diagnostic** uses an exact prepared-story decision and permits **one** physical model send. It need not successfully publish a continuation. No separate diagnostic execution engine. For the initial diagnostic, constrain the existing Usage operation to a maximum of one physical dispatch; retain the approved route's monetary cap and independently verify the smaller per-request monetary ceiling.

**Usage operation association (proposed schema, not implemented in this assignment):** add nullable immutable fields on the existing `usage_operation` row, not a separate grant table:

- `livePermissionId`
- `livePermissionDigest`
- `liveMissionKey` — use the existing command key as the mission key.

Include the association in the admission digest and reconstructed admission facts. Historical scripted operations omit the association and retain their original canonical digest. Persist within the existing T0 finance transaction; no separate claim transaction.

Under the finance lock:

- Resolve exact replay before new permission consumption.
- For a new root mission, refuse if any operation already carries that permission UUID.
- Bind the root command key, permission digest, story, purpose and existing admission identity.
- Enforce a unique permission-ID/purpose association as a database backstop.
- Automatic opening may reuse the same permission only for the published initialization's exact story and original launch command, with the same permission digest and mission key.
- Require the initialization operation to be closed and financially cleared before opening.
- Refuse a second opening, another story, unrelated purpose or changed permission digest.
- Never reuse consumed permission after closure, failure, restart or expiry.
- Refusal before committed admission must not consume permission.

For automatic opening, derive parent permission association from the actual immutable launch receipt and its initialization attempt/Usage operation — not from browser input or workflow arguments alone. At T1 and T2, recheck the exact persisted permission association against current trusted local configuration, actor/account/lane, route digest, purpose, monetary cap, dispatch cap and expiry.

The effective operation dispatch cap is the lower of the approved route limit and the permission's phase limit. Operation monetary caps cannot exceed the permission's phase maxima. Preserve the existing 24-hour operation deadline and require fixed permission expiry to outlive the admitted operation. Recovery and settlement must remain possible after permission expiry or revocation. No automatic retries, additional continuations or replacement admissions under the consumed permission. Any later explicitly authorized retry must satisfy the existing DUR recovery contract and a **fresh** spending permission.

`storyPlayTrustedContext` additionally verifies lane/route match, current locked payer and participant, current rule and scope revision, and (when implemented) permission association. Existing synthetic provider remains script-only. Operator revokes by existing protected account/lane disable; changing local designation/route/permission requires stop/drain/restart, not hot silent mutation. No new online operator privilege or general Entitlements persistence.

**Source anchors:** `commands/launch.ts:generatedLaunch`, `commands/run-command.ts:acceptStoryCommand/createFundedAdmission`, `commands/continue-opening.ts:admitOpeningInTransaction`, `commands/funding.ts:openAttemptOperation`, `commands/retry.ts`, `writing/usage.ts:buildAdmission/storyPlayTrustedContext`, Usage `schemas.ts:admissionSchema`, `db/tables.ts:usageOperation`, `operations.ts:admissionOf/checkAuthority/openIn/reserveIn`, `dispatch.ts:admissionOf/freshAuthority/authorizeIn`.

Admin owns narrow read/set allowance operations and policy-publication extraction in `usage/src/admin.ts`; this lane owns create/configure/resume behavior, sponsorship, spending permission and bootstrap. Coordinate shared-file edits at current HEAD. Preserve explicit account allowance mutation independent of lane active/held state. Admin reads transport attribution only from actual immutable lane identity (dedicated read privileges must include the immutable lane transport column when available) and receives no permission issuance, lane activation or dispatch authority. No lane/route-dependent allowance semantics. DEV-LIVE-01 launcher contract is joined; serialize actual migration index allocation for lane/permission follow-ons. Admin does not wait on live supplier qualification to construct its independent slice.

## 3. Selected provider route for initial qualification

Public endpoint catalogue observed 2026-12-08: https://openrouter.ai/api/v1/models/openai/gpt-4o-mini/endpoints identifies OpenAI tag `openai`, model `openai/gpt-4o-mini`, context 128000, completion cap 16384, `max_tokens`, tools and tool_choice support, prompt USD0.15/M and completion USD0.60/M, cached prompt USD0.075/M. The alternative GPT-4.1 Mini is USD0.40/1.60 per million and 1047576 context (https://openrouter.ai/api/v1/models/openai/gpt-4.1-mini/endpoints). Prefer cheaper 4o Mini for functional proof, not a creative-quality judgment. Public metadata does not prove account-specific availability, ZDR or exact charged price. Verify actual endpoint eligibility, absence of BYOK/additional billed features and current price before permission. Use one fixed OpenRouter HTTPS chat-completions endpoint, one approved provider, no fallbacks, ZDR and data_collection deny, require_parameters true, no server tools, paid plugins, multimodal or request-priced features. No arbitrary external endpoint. API key only in Worker, dedicated small non-resetting key limit USD1 as external backstop, not an absolute financial proof. Actual billing namespace must identify verified supplier custody, not an invented key alias. No credentials in docs or history.

Proposed route values: output ceiling 8192; max physical dispatches 16 per admitted mission (also constrained by existing Writer/agent limits and permission phase caps); operation caps initialization 300000, opening 250000, continuation 200000 microusd. Platform lifetime and local-day cap 1000000 microusd for first session; account cap starts zero and later explicitly published up to authorized headroom. These are maximum envelopes, not expense estimates or pre-approved provider calls. Current spending rule remains USD1/day deliberate development inference, one inspected call at a time, no automatic retries/tools without separate specific permission. First one-call qualification must be separately authorized via spending permission; ordinary multi-step paid Story Play subsequently needs explicit bounded owner permission and accepted per-step reconciliation/stop behavior.

`writing/route-policy.ts`, `writing/steps/binding.ts:buildStepQuote`, `generate-step.ts`, `apps/worker/src/roles/story-play.ts`: use one validated route to derive quote and native routing. Existing `inputUnits(wire.size)` is not proven to bound provider-native billed input after formatting. For this live route use a required verified provider input upper bound (128000 from endpoint context; conservative even without subtracting output), and current route-specific maximum output; retain the scripted wire-byte estimate only for synthetic routes whose fixture semantics support it. Prove startup cannot select live without the bound. Calculate upward integer reservation `ceil((inputMax * inputMicrousdPerMillionTokens + outputMax * outputMicrousdPerMillionTokens)/1000000)` as today. For proposed route max request: ceil(128000*150000/1e6 + 8192*600000/1e6) = 24116 microusd. Actual charges not estimated from tokens; record supplier facts. Pin output and input caps/endpoint/issuer/billing namespace/transport and approved pricing to immutable route revision and trusted digest (LL-H02) so a config edit cannot reuse an old admission under materially different terms. Quiesce existing runs before any incompatible revision switch; never rebind their execution.

Use native `provider.max_price` prompt/completion in USD/M tokens from the same integer unit-price configuration. For selected route wire values exactly 0.15 and 0.60; `request: 0` only after verifying the pinned adapter and provider support semantics (provider-free discriminator). For general numeric conversion allow only bounded integer microusd-per-million values with an exact decimal JSON representation; refuse unsupported/unsafe values. Quote and actual captured wire must agree. LIVE-WIRE-01 landed routing enforcement; discriminator and LL-H02 approval binding remain open.

## 4. Financial evidence and settlement

**LIVE-SETTLE-01 (landed):** `usage/src/settlement.ts:finish` disposition (`applied` + `state` + `held`) now flows through `writing/steps/settle.ts:financialDispositionOf` into step custody as `compatible`, `held` or `unresolved`. Independent focused review and full repository qualification per that Change are still outstanding. Downstream generate-step and agent continuation must respect non-compatible dispositions; verify with focused existing `steps.test.ts`, `execution-activities.test.ts` and Usage settlement fixtures under live configuration.

`writing/steps/binding.ts:scriptedEvidenceSource` only checks stored binding correlation; live must not simply rename it or accept a claim because it has correct attempt ID. Native Models transport is the trusted external origin. Keep script evidence strictly script-only. Use an explicit runtime evidence source tied to the configured immutable live lane, the actual guarded exchange and exact correlation/digest; preserve the real Run/attempt/permit binding. Early effect ID comes only from actual provider response. Compare subsequent provider IDs; differing header and metadata IDs must not be silently ignored (current generateStep takes first). Do not confuse request ID with generation ID. No final charge synthesized from estimated usage, missing cost, 404, timeout, cancellation, stream completion alone or model-generated text. Preserve evidence and retain reservations on ambiguity. Record exact known expense even if creative output invalid, canceled or erased.

Proposed initial conservative receipt approach to qualify before dispatching implementation: use actual authenticated OpenRouter generation metadata `GET https://openrouter.ai/api/v1/generation?id=<exact-generation-id>` (https://openrouter.ai/docs/api/api-reference/generations/get-generation), outside finance lock, bounded by existing deadline, read-only and no generation retry. Validate exact returned ID/model/provider and non-BYOK route, native prompt/completion counts and explicit final charge. Use exact decimal lexeme for total_cost (Node 24.19.0 JSON.parse reviver `context.source` is a candidate native way; prove on pinned runtime; never guess decimal from a rounded number). Compare against actual stream receipt and authoritative billing dimensions. Native stream remains creative-result source. Missing, delayed, non-final, contradictory or malformed evidence is unresolved, not zero; no further sends. Candidate may use this metadata check per live step during initial qualification; whether it is necessary in ordinary runtime depends on pinned SDK's exact final receipt and measured lookup availability/latency. Do not add a generic provider evidence service or custom SSE parser before the discriminator. Need one bounded **provider-free** specimen for real adapter serialization/receipt classification, then explicit single-send qualification. Existing provider metadata maps cost via `String(number)`, so exact original amount/finality is not established by source alone.

## 5. Activation and stop boundaries

Before any live send: finish independent design and built-source review at applicable risk depth; prove native migration and role privileges with disposable DB, no production grants; actual API and Worker matching live configuration; local payer/lane/zero policy seeded by protected commands; genuine zero-denial with no permit or network; account allowance mutation through Control with expected revision; issuance of an explicit spending permission for the bounded mission; owner verify dedicated key current limit/balance and prior supplier history, old writers/credentials/queues fenced and all earlier liabilities accounted (C01/H01/H02, no reset or assumed zero); prove actual route/price/billing evidence and output constraints including LL-H02 digest equality. Source activation of lane/permission schema remains disabled pending ratification and these checks. Preserve stricter single active operation and single possibly-sent attempt. First actual call is a bounded owner-approved **diagnostic** permission, with explicit final cost readback and reconciliation before further paid requests. Then owner may explicitly approve one bounded gameplay mission/continuation using known limits; each step must reconcile before another, stop on hold/unknown and no automatic restart or retry.

Recovery: if unknown effect, stop new work, fence sender/key and preserve attempt, reservation, binding, time and evidence. If generation ID known, use exact supplier record outside lock and protected existing reconcile_attempt for attributable final expense; if ID missing, inspect supplier activity and use only unique attributable identity or affirmative nonexecution proof with original sender fenced. If unavailable, leave held indefinitely and lane blocked. No 404/age-as-zero, no reset, deletion, guessed invoice, namespace alias or replacement lane to evade custody. Acknowledge and explicit resume only under existing conditions and fresh permission where required. Current local fixture grants (`usage-custody-grants.sql`) do not by themselves establish real role safety. No unattended provider calls, account-wide blanket activation, or broad production qualification claim.

## 6. Work sequencing

| Item | State | Next |
| --- | --- | --- |
| DEV-LIVE-01 | Source joined `6afc974854`; acceptance/qualification pending | Rebind shared launcher seams; independent review |
| LIVE-WIRE-01 | Source joined `bcf538859`; acceptance/qualification pending | Joint proof under live route configuration |
| LIVE-SETTLE-01 | Source joined `30065de17`; acceptance/qualification pending | Negative proof on held/unresolved paths in live-shaped tests |
| Admin E1 | Proposed; counterpart convergence recorded | Independent defense and owner ratification |
| LL-H01 spending permission + LL-H02 route digest | Proposed in this candidate | Owner ratification, then precise source-grounded packets |
| Financial lane transport + migration | Proposed; not landed | Coordinate with USG E2 owner and DB migration custodian |
| Provider-free receipt discriminator | Investigation scoped separately | Resolve wire `max_price`, zero request ceiling, effect ID, cost lexeme, usage edge cases before live send packet |
| Live qualification and gameplay | Gated | After discriminator + ratified permission/route binding + operational preflight |

Settlement disposition source is no longer blocked on an unimplemented fix. Receipt discriminator and local operational preflight still resolve outstanding material questions before declaring paid activation ready. The owner wants speed but an unresolved financial invariant is not paperwork.

**Evidence limitations:** source inspection, landed partial source, current public provider documentation/catalogue, and scoped provider-free tests only unless separately recorded; no account-specific endpoint eligibility/balance/cutover proof, no accepted final receipt contract for live runtime. Proposed limits, grant and permission mechanisms await owner ratification; no source or operational authorization is inferred from this document alone.