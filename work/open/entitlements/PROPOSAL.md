# ENT-PRD-01 | Entitlements: what an account may use

**State:** Baselined

**Type:** product-level requirements proposal. **Standing:** decided 2026-12-10 by the tech lead under the owner's delegation ("refer to industry standards and make your own judgement"), against `main` f9f7541ab. Written into the product policy [access and entitlements](../../../docs/product/policies/access-and-entitlements.md) and the [Entitlements requirements](../../../packages/commerce/entitlements/CONTRACT.md) (ENT-REQ-02), and built there. Next: Story Play and Admin consume it, then `enabled` leaves Usage.

## Problem

Storyhand needs one place that answers _"is this account entitled to use this, right now?"_ Today nobody owns that question:

- `@offscreen/entitlements` holds a pure evaluator (`resolveEligibility`) that owns no data and expects a grant that nothing can create. It has no consumer ([risks and debt](../../../docs/architecture/risks-and-debt.md)).
- The permission facts that do exist live in the money ledger, Usage:
  - `usage_account.enabled` is an on/off switch for the whole account; a disabled account refuses with `payer_disabled` ([USG-1, USG-13, USG-20](../../../packages/commerce/usage/REQUIREMENTS.md)).
  - Whether an account may write with real models is expressed as _whether it has a `live` lifetime limit_: without one, opening refuses with `limit_missing` (USG-10). Permission is encoded as money configuration, which the system rules forbid: an allowance never establishes capability permission ([identity and access](../../../docs/system/identity-and-access.md#authorization), [financial integrity](../../../docs/system/financial-integrity.md)).
- There is no operator restriction (the [admin stakeholders](../../../docs/product/foundations/stakeholders.md#operator) need to "tell apart an account restriction" from an exhausted allowance), and no non-money usage limit.

## Industry practice

| Practice                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | What it establishes here                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [Stripe Entitlements](https://docs.stripe.com/billing/entitlements): a catalog of **features**; a customer's **active entitlements** are the features they currently hold; the application checks them for authorization and stores them locally for fast resolution                                                                                                                                                                                                                                    | A feature catalog and a per-account set of held features, checked by the application, owned in our own store                                |
| [Stigg](https://www.stigg.io/blog-posts/the-engineers-guide-to-entitlements-what-they-are-and-why-your-current-setup-isnt-enough), [Schematic](https://schematichq.com/pricing-resources/entitlements-api), [Ordway](https://ordwaylabs.com/blog/saas-entitlements/): entitlements are a service separate from billing and from metering; features are **boolean** (access) or **metered** (a limit compared against consumption that metering records); feature flags are a different tool for rollout | Entitlements separate from Usage; metered limits read Usage's facts instead of keeping a second counter; rollout flags are not entitlements |
| [OpenAI rate limits and usage tiers](https://developers.openai.com/api/docs/guides/rate-limits): per-organization request and token limits per window, separate from and in addition to spend limits                                                                                                                                                                                                                                                                                                    | A per-account limit on Storyteller steps per window is an entitlement, independent of the allowance                                         |
| Identity providers (Auth0 _blocked_ users, Okta _suspended_ users): a ban that stops sign-in is an identity state, not a feature                                                                                                                                                                                                                                                                                                                                                                        | Stopping sign-in belongs to AuthN, not Entitlements                                                                                         |
| GDPR Articles 15 and 20: a person's right to access and port their data is not conditional on their account standing                                                                                                                                                                                                                                                                                                                                                                                    | Reading, exporting and deleting one's own data are never entitlements and cannot be restricted                                              |

## The boundary

| Question                                                              | Owner             | Basis                                                                                                             |
| --------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| Does this account currently hold this feature, and within what limit? | **Entitlements**  | The practice above                                                                                                |
| May this user act on this story, collection or profile?               | The owning domain | [Resource authorization](../../../docs/system/identity-and-access.md#authorization) stays with the resource owner |
| Can this account afford it, and what did it cost?                     | Usage             | [Usage requirements](../../../packages/commerce/usage/REQUIREMENTS.md)                                            |
| Who is this, and may they sign in at all?                             | AuthN             | [AuthN](../../../packages/platform/authn/README.md)                                                               |
| What may this operator see or change?                                 | Admin             | [Operator authority](../../../docs/product/policies/operator-authority.md)                                        |

A paid step is admitted only when the domain authorizes the resource, Entitlements finds the feature held and within its limit, and Usage has headroom. None substitutes for another.

## Decisions

### D1. Features held per account, granted and revoked by operators — adopted

- Entitlements keeps a catalog of named features. A feature is **boolean** (held or not) or **metered** (held up to a limit per window).
- An account holds a feature when an operator granted it to that account, or when the feature is held by every account by default. An operator can revoke a feature from one account, which overrides the default.
- Every grant, revocation and limit change is recorded with the operator, the time and the reason, and never rewrites past spending or attribution.
- A feature is added to the catalog only with a real consumer that checks it. There are no plans or tiers; if payments arrive, a plan becomes one more source of the same grants ([charges and spending](../../../docs/product/policies/charges-and-spending.md#not-required)).

_Changed from the draft:_ the draft's three-state account standing (active, restricted, suspended) is dropped. Restricting an account is revoking its features, which is the conventional model and needs no second concept. A ban that stops sign-in belongs to AuthN and is not selected now.

### D2. Live writing is the first boolean feature, granted by an operator — adopted

- Writing with real models requires the account to hold _live writing_. It is not held by default: an operator grants it. This is the usual arrangement for a product in closed access whose model costs the platform pays, and it keeps today's fail-closed behavior (Usage accounts are created disabled).
- Scripted test play spends no real money and is not gated by an entitlement; Usage's scripted limits bound it.
- The spending limit stays Usage's. Holding live writing never sets a limit, and a limit never grants live writing.
- `usage_account.enabled` and `payer_disabled` leave Usage: Usage answers only whether the account can pay.
- Revisit the default when participants can pay or a free allowance becomes a product policy.

### D3. Storyteller steps per day is the first metered feature — adopted

- Each account may start at most a limited number of Storyteller steps per day (Usage's calendar day in the platform time zone, so the participant can be told exactly when they can continue), whatever its allowance. Reaching it refuses the next step and tells the participant when they can continue; nothing is charged and the participant's choice is not lost.
- A platform default applies to every account; an operator may set a different limit for one account.
- The count is read from the operations Usage already records for the account; there is no second counter ledger.
- The default value is **policy**: the build proposes it from the step counts of real sessions, and it is recorded beside the requirement.
- A per-account bound on steps in flight at once is not adopted now: Usage already allows at most one live operation at a time across the platform ([USG-50](../../../packages/commerce/usage/REQUIREMENTS.md)). Revisit when USG-50 is lifted.

### D4. Deferred — no feature without a consumer

- **Releasing a product feature to some accounts only** (early access, operator-only tools): D1 already covers it as a boolean feature. Added when the first such feature exists.
- **A different Storyteller model per account:** one route serves all writing today ([writer routes](../../../packages/domain/story-play/src/schemas/writer-routes.ts)). Added when a second route is offered.

## Invariants (for the product policy page)

- **Holding a feature is not funding, and funding is not a feature.** Being entitled never pays for anything; an allowance or limit never entitles.
- **A feature never grants access to a story or document.** The resource's owner decides that.
- **Fail closed.** If an account's entitlements cannot be read, the step is refused, never admitted.
- **Own data is never an entitlement.** Reading one's published stories, exporting and deleting one's data stay available whatever features an account holds ([privacy and data](../../../docs/product/policies/privacy-and-data.md)).
- **Losing a feature stops new work, not accounting.** A step already sent to the provider when the feature is revoked is settled and recorded as usual; no new step, retry or publication follows ([financial integrity](../../../docs/system/financial-integrity.md#required-behavior)).
- **The participant is told which reason applies:** no live writing, daily step limit reached, or allowance used up, each distinct from a failure.

## What this changes

| Area                                          | Change                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/product/policies/`                      | New _Access and entitlements_ policy page; edits to [accounts and spending](../../../docs/product/experience/operator-accounts-and-spending.md) and the [reading and choosing states](../../../docs/product/experience/reading-and-choosing.md#states)                                                                          |
| `docs/system/identity-and-access.md`          | Names Entitlements as the owner of feature permission                                                                                                                                                                                                                                                                           |
| `packages/commerce/entitlements`              | Rewritten: owns the catalog, grants, revocations, limits and their change record (tables via migrations); one check called inside the consumer's transaction; operator writes. The pure evaluator and its tests are replaced: no consumer can supply its grants, and its model (grants carried in each request) is not this one |
| `packages/commerce/usage`                     | Requirements change: `enabled` and `payer_disabled` removed from USG-1, USG-2, USG-13 and USG-20; a read of an account's operation count per window for D3                                                                                                                                                                      |
| `packages/domain/story-play`                  | Step admission checks live writing and the daily step limit beside Usage's headroom                                                                                                                                                                                                                                             |
| `packages/domain/admin`, `packages/web/admin` | Operators see and change an account's features and limits, with reasons                                                                                                                                                                                                                                                         |
| Provisioning and fixtures                     | Wherever accounts are enabled today, live writing is granted instead                                                                                                                                                                                                                                                            |

Order: product pages → Entitlements requirement set and failing specification tests → Usage requirements change → build Entitlements → Story Play and Admin consume it → remove `enabled` from Usage. Entitlements goes first among the open Usage, Story Play and Admin requirement issues, because they link to it.
