# Account usage policy, windows and recovery

This page owns the selected account usage policy: how entitlement, funding allowance, task recipe and usage windows combine into one admission decision, and how held or uncertain work recovers. [Context and cost](../storyteller/request-context-and-cost.md) owns request construction and operation accounting. Commercial prices, tier names and payment processing are not chosen here. The [historical bounded-cost proposal](https://github.com/DenisSkulovic/offscreen-rpg/blob/90434e512e4918ac0a94118c5273fb713a75f500/work/designs/archive/legacy-initiatives-index/PARKED-2026-11-15.md#bounded-storyteller-effort-and-cost) is research for remaining delivery options, not current authority.

**Realization status (B1 and the first B2 quota slice).**
- **Implemented in source:** pure policy resolution, fail-closed task admission and durable per-attempt window allocations. A provider task captures its complete resolved authority, route match and narrowed envelope; started stories retain that authority for later tasks. Reservation atomically covers every captured fixed/rolling request, token, money and background-job window; unsent work releases it, known settlement records actual consumption, and uncertainty retains the conservative allocation.
- **Prepared, not implemented:** commercial account selection, operation-wide multi-attempt aggregation, player holds/recovery and billing.
- **Source routes (read-only, 2026-11-27):** schemas, funding modes and the effective-policy shape are in `packages/commerce/entitlements/src/policy.ts` (the funding-mode enum `sponsored | prepaid | on-demand` is a schema vocabulary, not a payment-provider qualification, and no subscription or payment processor is integrated); resolution is `resolveEffectiveUsagePolicy` in `packages/story-engine/src/storyteller/usage-policy-resolution.ts`; the disabled development preset (`development-disabled.v1`, `enabled: false`, route `openrouter:unconfigured`, prepaid, explicit resume) and baseline limits are in `usage-policy-defaults.ts` in the same folder. Existence of source is not live billing evidence.

## Inference Foundation E1

**Selected 2026-11-30; source and qualification NOT RUN.** [Guarded inference](inference.md) owns the new path; [entitlements contract](../../../packages/commerce/entitlements/CONTRACT.md) and the [`@offscreen/usage/budgets`](../../../packages/commerce/usage/README.md) export own independent platform/account/story budget definition revisions and the complete resolved plan; [usage contract](../../../packages/commerce/usage/CONTRACT.md) owns the authoritative financial transactions and physical records. Metering, provider expense, future product valuation, entitlement, overlapping budgets and funding are distinct. Shared budget identity survives grants; every applicable constraint reserves and settles atomically while actual supplier expense is recorded once. Existing V1 policy restrictions remain mandatory; no customer-credit tariff or payment engine in E1. Existing tables/authority remain, with new generic operations and attempts, exclusive supplier receipt claims and explicit fenced abandoned-envelope recovery. Unknown liability never disappears on grant change, deadline or window reset. Legacy paid writers must be disabled and isolated before the new lane can activate. No new paid entitlement, grant, price offer or spend permission. Later media, credit tariffs, promotions and prepaid lots require reviewed extensions before use; the stable accounting protocol must not encode business tier names.

The implemented and historical sections below describe the existing Storyteller path; they do not certify the new lane or supersede its selected contracts. Preserve current disabled preset and all legacy safety rules. The new route requires a separately authorized larger envelope and positive funded preflight, not reuse of an old smoke allowance.

## Who owns the boundary

| Boundary | Owner |
| --- | --- |
| Sessions, invitations, and membership | [Authentication and sessions](./identities-and-access.md#authentication-and-sessions) |
| Entitlement | This page, [Distinct authorities](#distinct-authorities) |
| Funding allowance | This page, [Distinct authorities](#distinct-authorities) |
| Task recipe | This page, [Distinct authorities](#distinct-authorities) |
| Usage window | This page, [Distinct authorities](#distinct-authorities) |
| Creative setting | [Settings with distinct meanings](../../product/storyteller/profiles-and-settings.md#settings-with-distinct-meanings) |
| Notification delivery | [Delivery flow](./notifications.md#delivery-flow) |
| Selected topology | [Runtime shape](./topology.md#runtime-shape) |
| Compatibility | [First hosted deployment](./deployment-and-compatibility.md#first-hosted-deployment) |

## Distinct authorities

An **entitlement profile** says which capabilities an account may use. A **usage window** limits consumption over real time. A **funding allowance** authorizes actual provider spending. A **task recipe** limits the work needed for one purpose. A **creative Storyteller profile** controls tone/pacing, not any of these permissions. More available funds do not automatically unlock a model, and an unlocked model does not imply permission to fill its context window.

A **funding balance** and a captured `story.usage_policy` are **not** entitlements. They may reserve or attest work already captured on a task; they do not replace current dispatch authority. **Current dispatch authority** is an independent disabled-by-default platform-policy row plus an owner grant keyed to the verified user, funding account, and run. `budget.dispatch` reloads both under the existing funding, run, attempt, and operation locks and rechecks them in the **same transaction** before `reserved` becomes `dispatched`. An empty database denies. A local mocked dispatch proved with synthetic grants is not operator-approved paid activation.

### Current dispatch authority

**OBS00-B provider-free custody (2026-11-20):** Independent current dispatch authority and an atomic `budget.dispatch` SQL recheck are [Done in source](../../../work/changes/archive/2026-11/observability/2026-11-15--obs00-live-provider-custody/CHANGE.md). That security capability does **not** authorize operator-approved paid activation, a production grant seed, or TURN04 live send.

A creative setting does not grant model budget or account entitlement. Creative settings stay on [Settings with distinct meanings](../../product/storyteller/profiles-and-settings.md#settings-with-distinct-meanings).

Compute effective policy on the server from versioned platform safety limits, verified account entitlements, payer/funding restrictions, user/account and story caps, task recipe and provider capability. Numeric ceilings intersect by taking the strictest applicable value; allowlists intersect; a disabled capability stays disabled. Cross-field validation then checks total input + generated/reasoning capacity, price bounds and required final-answer capacity. Remaining usage/funding is an additional admission check, not a reason to mutate the saved entitlement. Missing required configuration fails closed; zero is disabled, not unlimited. A subscription or entitlement profile is permission and quota, not proof that any payment provider charged or will charge anyone. Do not implement ambiguous precedence with object spreads.

Record contributing versions and limiting reasons in an effective-policy snapshot. Storyteller text, client-supplied tier names and canonical documents cannot change it. A model sees only its bounded work allowance and relevant capabilities, not account secrets or the whole commercial policy. Validate administrative configuration and audit changes without logging private story content.

## Configuration surface

Keep typed controls with units and allowed ranges; expose a modest player settings surface while retaining advanced operator configuration. Defaults and overrides are versioned data, not `if free/paid` branches in gameplay.

| Group | Independently configurable controls |
| --- | --- |
| Models | Exact permitted model/provider routes, default selected route, route price ceiling, supported reasoning mode; fallback disabled by default |
| Context | Total input tokens per request, serialized bytes, required/optional section allocations, recent-history and retrieved-evidence bounds; cumulative transmitted input per operation/window |
| Output | Total generated tokens per request/operation/window, reasoning allowance within route semantics, prose/record/patch size limits |
| Exploration | Enabled task purposes, rounds, reads, candidate/excerpt/retained-byte limits, query-work deadlines, optional callback discovery allowance |
| Recovery | Retry/repair attempts inside the same operation, backoff/deadline, explicit versus automatic recovery; uncertainty never retried automatically |
| Background work | Eligible narrative wake-ups per window, minimum interval, optional report/recap/summary/embedding allocations, concurrency and backlog/coalescing bounds |
| Money and throughput | Operation, story, run, account and platform microusd caps; input/output/request windows; maximum in-flight dispatches and bounded queue depth |
| Exhaustion | Pause affected story versus continue only already-authorized zero-inference routines; manual resume by default; whether separately funded on-demand use is permitted |

Use identifiable task purposes and independent allocations, not one vague “eagerness” number. For example, narrative surprise frequency is a creative/mechanical policy; permission to generate three optional narrated developments in a window is a resource limit. Exhausting that resource limit cannot erase an already committed hazard, redraw dice or make paid users mechanically luckier. A quality preference can request a recipe, but effective policy may deny it explicitly.

Keep soft targets and warning thresholds distinct from hard admission ceilings. A captured conserve policy can reduce optional callback exploration, shorten optional prose within the output contract, defer recaps or stop background extraction as allowance shrinks; it cannot remove required evidence, change committed outcomes or silently switch models. Dry-run estimates show expected range when evidence exists, conservative reservation, limiting dimensions and uncertainty. Do not advertise an exact number of remaining turns when their costs vary. Estimates inform choices; only reserved capacity authorizes dispatch.

Source document retention and context size are different. A lower-context account still has its saved history; it gets a smaller working set, not deleted memories. Drop optional texture/evidence before required state. If required truth cannot fit, report context overflow; waiting for a usage reset will not fix a per-request size limit. Token estimates and byte guards remain separately labelled; do not treat characters/4 as authoritative metering. All input includes instructions, schemas, tools, evidence and repeated prefixes, not just the player's sentence.

## Free, subscription and on-demand profiles

Represent free, several paid tiers and explicitly funded on-demand use as profile/grant data using the same resolver. Illustrative 20k and 50k input caps are supported design examples, not commercial promises or initial development defaults. A model advertising a larger capacity never overrides a smaller effective application cap. Use fake routes and synthetic profile grants to exercise these differences offline.

Do not encode product geometry such as `free | standard | premium` into gameplay or context assembly. Named commercial offerings map to versioned grants over independent dimensions, and advanced users may apply stricter personal limits or explicitly funded larger envelopes. The same resolver must support a minimal sponsored check and an unusually expensive high-context session without special-case branches. A million-token-capable route does not justify transmitting a million tokens; admission permits an envelope and the task recipe spends only evidence with measured expected value.

Free use needs a sponsor funding allocation and platform-wide ceiling: a per-user quota cannot protect the sponsor against many accounts. Paid entitlements likewise do not remove operator caps. Pin the payer; story ownership/membership changes cannot move an in-flight charge. Shared-party charging and actual checkout remain separate product work.

### Funding modes

Separate prepaid spending permission from subscription quota. Default on-demand overage is off. Enabling it requires explicit payer consent, an independently capped funded grant, eligible routes and a clear admission mode; running out of subscription quota cannot silently start charging a card or consuming another wallet. Initial POC does not support split-paying one operation or automatically switching funds. No auto-top-ups, billing integration, taxes or invented subscription prices in this feature.

### Policy changes mid-flight

Upgrades/downgrades/revocations take effect for future dispatches after a policy recheck. Capture the policy used for each attempt. A started request remains liable under its original funding identity; do not rebill it under a new tier. Unsent work can be cancelled/released or explicitly recaptured against a new policy; never alter a captured request silently. Toggling tiers does not reset usage, reservations or the current window anchor. A less restrictive tier still cannot auto-enable paid inference in development.

## Window accounting and admission

### Window definitions and the admission rule

Support explicitly configured fixed anchored windows and rolling windows in the same usage policy. Every definition names its metric, scope, duration, anchor when fixed, limit and version. Use authoritative server UTC time, half-open intervals and immutable dispatch timestamps; client clocks/timezones never grant quota. A fixed window has a known boundary. A rolling window regains capacity as older debits age out; expose the earliest estimated eligible time, not a fictitious global reset. Subscription billing periods, when introduced, require explicit entitlement grants rather than guessing a calendar month from a plan name.

All applicable windows must pass: a short burst limit can coexist with a daily budget and nonrenewing development cap. Reserve conservative input/output/money capacity before dispatch under the same serialized admission boundary as operation/run/account limits. Include all outstanding allocations, including ones originating before a reset, so unresolved work never disappears at a time boundary. Operation money is reserved once; window allocations reference it and do not create a second balance. A settlement that exceeds the attempt's reserved provider money or usage-window allocation stops the **liable funding account**, not every account in the database. Platform-scoped windows still block further admissions through their shared allocation ledger; a single account's billability defect is not a global operator shutdown. Settle actual usage once and release only known-unused capacity. A dispatched malformed or discarded answer still consumes usage. Refund known-unsent token/money allocations; retain an admitted-attempt counter where its separate purpose is preventing retry loops.

### Implemented allocation ledger

The implemented one-shot runtime persists one allocation per captured window and attempt under the existing global accounting lock. Fixed windows store their anchored half-open period; rolling windows retain their dispatch attribution time. Settled allocations count only in their applicable period, while reserved/dispatched/uncertain allocations continue to constrain admission across a boundary. Story-scoped windows currently require an existing story identity, so pre-story opening work must use applicable platform/account windows rather than silently minting a temporary story scope.

### Attribution, settlement and uncertainty

For quota attribution, use the persisted dispatch timestamp, not settlement time. Late settlement updates its original window/debit; unresolved reservations still constrain admission until resolved. Retransmitted context is fresh input usage. Define input usage as all provider input tokens including cached input; record cache savings separately in monetary usage. Normalize reasoning already included in completion rather than counting it twice. Required metering absent means unknown (unknown delivery or usage never refunds capacity automatically): retain the conservative allocation and stop further paid admission until reconciled, even if total monetary cost alone was reported. The dispatch claim that has to keep that stop is [Attempt custody and an unknown call](../storyteller/provider-boundary.md#attempt-custody-and-an-unknown-call).

### Later dispatch, concurrency and reset

At each later dispatch, recheck current entitlement, account stop flags and every current window; prior operation admission does not bypass newly exhausted windows or revoked access. A new window does not reset per-operation rounds, retries, token totals or lifetime/run funding. Expiring window counters is not funding replenishment. Outstanding uncertainty blocks automatic recovery across boundaries. Fix window configuration through an explicit versioned transition; do not grant a fresh full allowance merely by editing its duration or anchor.

Concurrent accounts, stories, workers and optional jobs share their applicable scope locks/counters. Failed admission creates no provider call. Coalesce duplicate wake-ups. Bound wake-up batches and dispatch concurrency after reset so queued stories do not stampede into a fresh allowance. No per-second polling, model call to ask whether quota returned, or loop that continually retries an impossible request.

## Hold and recovery semantics

Distinguish `window_exhausted`, `funding_exhausted`, `context_limit`, `route_not_allowed`, `policy_revoked` and `usage_uncertain`. Expose a safe limiting dimension, used/reserved/remaining values with units, policy version, optional eligibility time and allowed next action. An eligibility time is not a guarantee if other limits or reservations still bind. Do not show “resets soon” for funding exhaustion or unknown billing.

The initial conservative setting is **pause the affected story when a required Storyteller task cannot be admitted, then require explicit resume after recovery**. Preserve committed receipts and exact activity progress. Apply the existing clock hold/reanchor path at the blocking boundary; time spent waiting for quota is not banked for a catch-up burst, new labor or missed unattended danger. Manual pause, interaction hold and usage hold remain independent. Reading, inspection and pause controls remain available without inference.

Optional reports/maintenance can defer without pausing unrelated work. A configurable quiet-only policy may allow already-authorized zero-inference routines while allowance is exhausted, but never continue through a controlling interaction or fabricate a replacement story. This is not permission for the game to add activities the Storyteller did not authorize. Existing activity/chain bounds remain in force.

At window recovery, a durable version-fenced wake-up rechecks availability and marks the task eligible. Default recovery performs no model call until Resume. Explicit opt-in auto-resume may retry only previously admitted work after all limits, ownership, clock/scene fences and manual holds pass; it may not choose for the player or clear manual pause. Development never grants auto-live-resume. A saved successful result can be published under normal fences without paying again. Stale prepared work is cancelled/recaptured explicitly, not regenerated invisibly on a timer.

### Historical recovery evidence — September 2026

An explicit B2c repair was demonstrated using fake-provider paths and one live Sol opening. A billed, semantically invalid candidate retained its operation and exact evidence; one deliberate retry completed under its existing captured envelope (21,554 + 7,902 microusd, matched settlement), with exactly one published opening. See [full dated investigation in Git history](https://github.com/DenisSkulovic/offscreen-rpg/blob/07c2067b272023a6f45bae61cd0f2279cb8cd08a/docs/features/PARKED-2026-11-15.md#bounded-storyteller-effort-and-cost). This is dated **case evidence** from September 2026, not blanket permission for retries and not certification of current live billing or provider balances.

Separately, a stopped-account incident occurred after two fully settled requests despite no persisted uncertain liability. The identified duplicate/racing uncertainty callback could produce that shape and the stop scope was repaired; retained rows **do not prove causality**. If the symptom returns, capture durable account/operation/attempt-scoped stop provenance, not a guessed cause or global reset. September provider balances are not current.

## Conservative development preset and first paid gate

Always start offline. Implement the policies, window admission/holds and fake-provider failure evidence before a live run. Synthetic free/paid profiles and synthetic clock advances exercise commercial semantics without a payment processor or provider call. No subscription system is required to establish spending safety.

When the owner later explicitly authorizes the first paid smoke test, the proposed upper envelope is:

- One selected compatible route, one captured case, one request, one in-flight dispatch.
- At most 8,000 input tokens including framing/schema and 1,024 total generated tokens including billable reasoning. Disable reasoning when supported; otherwise its bounded semantics must fit or that route is ineligible.
- At most USD 0.01 (10,000 microusd) for both the operation and that initial run, further limited by verified remaining funding and applicable windows.
- No tools, exploration, repair/retry, fallback, standalone memory, embeddings, media, on-demand overage or auto-resume.

This is a proposed maximum, not authorization or a claim the current opening schema fits. Dry-run the exact packet; the existing byte-based conservative bound may reject a request whose estimated tokens appear to fit. Simplify optional context/schema or choose a smaller valid case; never waive the bound or silently raise caps. Live execution stays disabled if no meaningful case fits. Larger short-play evaluations need a separately captured, explicitly authorized envelope; a successful first call does not unlock them.

## Evidence required before live evaluation

Maintain manual QA for intersecting profiles, lower user overrides, model allowlists, oversize required context, window exhaustion, fixed/rolling recovery, concurrent last allowance, late settlement, uncertain usage across reset, profile downgrade, explicit on-demand consent, manual pause surviving reset, no clock catch-up and a reset backlog. Record no-call evidence for rejected/held work and actual usage certainty for injected responses. Offline tests establish enforcement only. They are not evidence of provider billing accuracy, live billing or narrative quality, and no such evidence is claimed on this page.

## Future provider billing evidence and reconciliation (planning only, 2026-11-22)

The existing policy/runtime distinction between **entitlements, usage windows, liable funding, task recipes and immutable dispatch attempts** remains authoritative. Known provider usage can settle an attempt once; missing required telemetry keeps conservative exposure and blocks further paid admission as documented above. **That is not evidence of a complete provider-billing reconciliation service.** Vendor-native usage, request-level usage details, account charges, delayed corrections, invoice/export aggregates, native-unit prices and unknown liabilities need an independent provenance and review process. [FIN01](../../../work/changes/backlog/policy-finance/2026-11-22--fin01-provider-usage-reconciliation-ledger/CHANGE.md) owns that future reconciliation while preserving the original funding ledger.

[FIN02](../../../work/changes/backlog/policy-finance/2026-11-22--fin02-provider-cost-adapter-contracts/CHANGE.md) proposes typed metering for OpenRouter token usage and future non-token suppliers such as image generation (not an approved image feature). [PROV01](../../../work/changes/backlog/policy-finance/2026-11-22--prov01-provider-health-outage-and-routing/CHANGE.md) addresses provider failure, rate limiting and model retirement without rewriting an already possibly-dispatched attempt; [FIN03](../../../work/changes/backlog/policy-finance/2026-11-22--fin03-internal-spend-controls-and-investigation/CHANGE.md) addresses privileged cost investigation and alerts, not an automatic player usage dashboard. Missing provider-level correlation can leave **explicit unmatched aggregate charges**, never a fabricated per-request amount. Document original native units/currency and exact monetary conversion/adjustment; avoid floating-point reconciliation and historical in-place edits.

All four are **Proposed future Changes**. Actual OpenRouter reporting APIs, price correction semantics and provider invoice granularity have **not been verified** for this future integration. No new dispatch money, refund, export, provider call, schema migration or release permission is granted by this note. The owner's rationale is in [November 22 minutes](../../../work/sessions/2026-11-22.md#14-external-provider-economics-usage-delayed-reconciliation-model-outages-and-multi-product-financial-integrity).
