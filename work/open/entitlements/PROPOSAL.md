# ENT-PRD-01 | Entitlements: what an account may use

**Type:** product-level requirements proposal for the owner. **Standing:** draft, awaiting the owner's decisions below. Written 2026-12-10 against `main` f9f7541ab. Nothing here is a requirement until the owner approves it; approved items are written into the product pages named below, then into the Entitlements requirement set ([component requirements epic](../component-requirements/EPIC.md)).

## Problem

Storyhand needs one place that answers *"is this account entitled to use this, right now?"* Today nobody owns that question:

- `@offscreen/entitlements` holds a pure evaluator (`resolveEligibility`) that owns no data and expects a grant that nothing can create. It has no consumer ([risks and debt](../../../docs/architecture/risks-and-debt.md)).
- The permission facts that do exist live in the money ledger, Usage:
  - `usage_account.enabled` is an on/off switch for the whole account; a disabled account refuses with `payer_disabled` ([USG-1, USG-13, USG-20](../../../packages/commerce/usage/REQUIREMENTS.md)).
  - Whether an account may write with real models is expressed as *whether it has a `live` lifetime limit*: without one, opening refuses with `limit_missing` (USG-10). Permission is encoded as money configuration, which the system rules forbid: an allowance never establishes capability permission ([identity and access](../../../docs/system/identity-and-access.md#authorization), [financial integrity](../../../docs/system/financial-integrity.md)).
- There is no operator restriction (the [admin stakeholders](../../../docs/product/admin/stakeholders.md) need to "tell apart an account restriction" from an exhausted allowance), and no non-money usage limit.

## The boundary

| Question                                                                        | Owner            | Basis                                                                                                                        |
| ------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Is this account entitled to this capability now, and is it restricted?         | **Entitlements** | Conventional SaaS entitlements boundary: separate from billing and from metering                                             |
| May this user act on this story, collection or profile?                         | The owning domain | [Resource authorization](../../../docs/system/identity-and-access.md#authorization) stays with the resource owner           |
| Can this account afford it, and what did it cost?                               | Usage            | [Usage requirements](../../../packages/commerce/usage/REQUIREMENTS.md)                                                       |
| Who is this?                                                                    | AuthN            | [AuthN](../../../packages/platform/authn/README.md)                                                                          |
| What may this operator see or change?                                           | Admin            | [Operator authority](../../../docs/product/admin/authority.md)                                                               |

A paid step is admitted only when all three independent answers say yes: the domain authorizes the resource, Entitlements permits the capability, and Usage has headroom. None substitutes for another.

## Proposed product requirements

Each item gives a recommendation. **Adopt** means: write it into the product pages and build it. **Defer** means: record it with the trigger that would bring it back.

### P1. Account standing — recommend **adopt**

- Every account has a standing: **active**, **restricted** (no new paid Storyteller work) or **suspended** (no new story activity at all).
- An operator changes an account's standing as a recorded change with its reason. Lifting a restriction is a recorded change too.
- A participant whose account is restricted or suspended is told so, distinctly from an exhausted allowance or a failure.
- An operator sees the standing, who set it, when and why, distinctly from allowance and spending.
- Replaces Usage's `enabled` flag as the permission fact; Usage keeps only whether the account can pay.

Pages: [accounts and spending](../../../docs/product/admin/accounts-and-spending.md) (operator action), [reading and choosing states](../../../docs/product/experience/reading-and-choosing.md#states) (what the participant sees), a new policy page *Access and entitlements* in `docs/product/policies/`.

### P2. Live writing access — recommend **adopt**

- Writing with real models (live) is an entitlement an operator grants to an account. Scripted test play does not need it.
- A new account starts without live access (fail closed, as Usage accounts are created disabled today). Owner question Q1 below decides whether that stays the default.
- The amount an account may spend stays a Usage limit. A live limit no longer implies permission, and permission no longer needs a limit to be set first.

Pages: the new policy page; [accounts and spending](../../../docs/product/admin/accounts-and-spending.md).

### P3. Non-money usage limits — recommend **adopt, with policy values chosen at build**

- Per account, a bound on Storyteller steps over a rolling window, and on steps in flight at once, independent of the allowance. It protects the platform and the provider account from runaway or abusive use even when money remains.
- Reaching such a limit refuses the next step and says when it can continue; it never charges and never loses the participant's choice.
- Platform-wide default values, overridable per account by an operator. The numbers are policy (owner question Q3).
- Counts come from facts Usage and Story Play already record; no second counter ledger.

Every hosted LLM product carries request and concurrency limits separate from billing; today the only concurrency bound is Usage's global one-live-operation restriction ([USG-50](../../../packages/commerce/usage/REQUIREMENTS.md)), which is a temporary safety measure, not a product limit.

### P4. Feature availability per account — recommend **defer**

Turning a product feature on for some accounts (early access, operator-only tools). Trigger: the first feature the owner wants to release to some accounts only. The P1–P3 model (a capability per account, set by an operator) extends to it without redesign.

### P5. Model or quality level per account — recommend **defer**

Letting some accounts use a different Storyteller model. Today one route is configured for all writing ([Story Play route policy](../../../packages/domain/story-play/src/writing/route-policy.ts)). Trigger: a second route offered to participants.

### P6. Plans, tiers, subscriptions, purchased access — **out of scope**

Already excluded by [charges and spending](../../../docs/product/policies/charges-and-spending.md#not-required). Entitlements are set by operators, not bought. If payments come later, a plan becomes one more source of the same entitlements.

## Invariants (proposed for the policy page)

- **Entitlement is not funding, and funding is not entitlement.** Being entitled never pays for anything; an allowance or limit never entitles. (Already a system rule; the policy page states it for participants and operators.)
- **Entitlement never grants access to a story or document.** The resource's owner decides that.
- **Fail closed.** If an account's entitlements cannot be read, the step is refused, never admitted.
- **A restriction never takes away a participant's own data.** Reading published stories, exporting and deleting one's data stay available under any standing ([privacy and data](../../../docs/product/policies/privacy-and-data.md)).
- **Losing an entitlement stops new work, not accounting.** A step already sent to the provider when the restriction lands is settled and recorded as usual; no new step, retry or publication follows ([financial integrity](../../../docs/system/financial-integrity.md#required-behavior)).
- **Every change is recorded** with the operator, the time and the reason, and never rewrites past spending or attribution.

## What this would change (estimate, not a plan)

| Area                                     | Change                                                                                                   |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `docs/product/policies/`                 | New *Access and entitlements* page; edits to accounts-and-spending and reading-and-choosing states       |
| `packages/commerce/entitlements`         | Rewritten: owns account standing, live access and non-money limits (tables via migrations), one check called inside the consumer's transaction, operator writes. The current pure evaluator and its tests are replaced, since no consumer can supply its grants |
| `packages/commerce/usage`                | `enabled` and `payer_disabled` leave Usage (a requirements change to USG-1, USG-2, USG-13, USG-20); limits stay |
| `packages/domain/story-play`             | Step admission calls the Entitlements check beside Usage's headroom check                                |
| `packages/domain/admin`, `packages/web/admin` | Operator view and change of standing, live access and limit overrides                              |
| `docs/system`                            | Identity and access names Entitlements as the owner of capability permission                             |

Order: product pages → Entitlements requirement set and failing specification tests → Usage requirements change → build → consumers. Collides with the open Usage, Story Play and Admin requirement issues in the [epic](../component-requirements/EPIC.md); Entitlements goes first among them, because the others need to link to it.

## Owner decisions

- **D1.** Adopt P1 (account standing: active, restricted, suspended)?
- **D2.** Adopt P2 (live writing as an operator-granted entitlement)?
- **D3.** Adopt P3 (per-account step-rate and in-flight limits)?
- **D4.** Defer P4 and P5 with the triggers above?

Questions only the owner can answer:

- **Q1.** Does a new account get live writing automatically, or only when an operator grants it? Recommendation: only when granted, while payments are not a product feature.
- **Q2.** Does *suspended* also block reading the account's own stories? Recommendation: no; it blocks new activity only (invariant above).
- **Q3.** Starting values for P3, or should the build propose them from measured use? Recommendation: build proposes, owner approves.
