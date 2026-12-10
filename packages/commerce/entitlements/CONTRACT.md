# Entitlements requirements

The component requirements of `@offscreen/entitlements`, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). The boundary with authorization is owned by [identity and access](../../../docs/system/identity-and-access.md#authorization). The allowance belongs to the account.

Marker conventions:

- `(not built)` marks a statement that is required but not realized.
- Values labelled **policy** are selected choices, not permanent product requirements.

Money is not stated here: Usage's [requirement set](../usage/REQUIREMENTS.md) owns it. What is built and proven, and what is not, is recorded in the [README](README.md).

## Purpose

Entitlements answers whether a beneficiary's account is permitted to use a capability, and interprets restrictive policy into a narrowed, attributable permission. That policy comes from the platform, the account, the account's grant and, when applicable, the story being acted on.

Consumer: the future trusted composer of independently persisted account-grant eligibility, if production entitlement integration is selected. No composer evaluates it today.

## Required behavior

**Account eligibility.**

A trusted composer supplies the following inputs:

- the exact account and beneficiary;
- the capability and the route with its version;
- the purpose and the resource: either a real story or explicitly no story;
- the complete current versioned platform and account authority;
- the story's restrictions when the resource is a story;
- the approved account-level grant;
- an explicit decision time.

The evaluation behaves as follows:

- **Eligible.** The result is eligible only when all of these hold:
  - the platform and the account both positively enable the capability, and both allow the route;
  - the grant names exactly this account, beneficiary and capability;
  - the grant is enabled, carries no revocation and has not expired at the decision time.

  Expiry at exactly the decision time counts as expired. When the grant itself narrows the purpose or the resource, the request must match.

- **Restrictions narrow.** Every restriction from the platform, the account, the story and the grant applies conjunctively, and each can only narrow:
  - route lists intersect;
  - a disabled flag denies;
  - a purpose or resource restriction that does not match denies;
  - a route list that intersects to nothing denies.

  There is no fallback, default grant or default policy.

- **Missing authority.** An explicitly empty restriction list is a valid statement that nothing is restricted. A missing platform, account or required story snapshot is missing authority and refuses. A non-story request must not carry a story snapshot.
- **Failing closed.** Unavailable authority answers `unavailable`. Each of the following answers a typed denial:
  - stale authority;
  - a malformed request, authority or time;
  - an unknown field;
  - an unsupported capability, schema version or restriction kind;
  - a snapshot keyed to another account or story;
  - a grant for another subject.
- **Evidence.** An eligible result carries deterministic evidence:
  - the exact request binding and the decision time;
  - the platform, account and story revision vector;
  - the grant's identity, revision, issuer and approval;
  - the explicit operation-grant facts;
  - the earliest relevant expiry.

  It also carries the effective restrictions, each with the scope or grant it came from. Identical inputs produce identical results.

- **What eligibility does not do.** Eligibility describes permission only. It never grants access to a resource, funding, a reservation or a physical send.

**Operation-bound grants are excluded.**

- Evaluation accepts only the explicit facts that policy requires no operation grant and that none applies.
- Each of the following refuses, including a grant that appears to match:
  - a required grant, whether present or absent;
  - any applicable grant;
  - an unexpected grant;
  - missing, unknown, contradictory or task-specific grant facts.
- An operation grant is never converted into an account grant, ignored, or used to satisfy another scope.
- Supporting operation grants needs a separately selected, real, stable admitted task identity and its complete binding. Nothing selects that today.

**Current sponsored authorization (selected composition).** In ordinary sponsored development story writing, positive capability is authorized by the server under the current composition, not by an account grant: an authenticated participant writes under database-backed access, allowance, route and operational controls. Within one finance transaction, Story Play's admission (`packages/domain/story-play/src/writing/usage.ts`) requires all of the following:

- an authenticated actor who is the beneficiary;
- current story participation with the capability, which is the domain's resource authorization;
- a uniquely resolved, enabled payer account for that actor;
- the server-approved route, version, provider, model and price for the purpose;
- the current applicable Usage platform and account policy revisions, the account's sponsored allowance, and headroom under every rule;
- Usage's operational restrictions and financial safeguards: lane state, holds, envelope and permit.

This path does not evaluate the account-grant eligibility described above.

The sponsored-allowance shape check is Usage's, and so are its exact rule shape and refusals ([Usage requirements](../usage/REQUIREMENTS.md#required-behavior)). It confirms that a Usage-held allowance exists; it is not an independently persisted capability entitlement.

None of this authorizes production use; production integration remains separately gated.

**Persisted account eligibility** (not selected). This applies only if actual production entitlement integration is selected. In that case Entitlements would own the current capability policy, the account grants, the restriction semantics and their durable writes:

- each grant is bound to a real account, beneficiary and capability, with any narrower purpose or resource;
- each grant records its enabled state, revocation, expiry, issuing approval and revision;
- writers serialize on the stable platform and account anchors;
- resource restrictions stay owned by the resource's owner, and Entitlements interprets them without mirroring them.

No persistence, issuance or operator route exists.

**Not selected: production entitlement integration and its issuance model.** It is open whether production adds independently persisted account-grant eligibility to the current composition, and how grants would be issued.

- The current composition is not extended with grant persistence because of this question.
- The accepted future eligibility model is not removed either.

**Shared nonfinancial admission** `(not built)`.

- Entitlements owns the meaning of shared non-money limits (requests, input and generated tokens, background jobs) over fixed or rolling windows, independently for each platform, account and story scope.
- An admission subject to such a limit counts each authoritative fact once:
  - known actual quantities;
  - conservative outstanding bounds;
  - Usage's physical-attempt and observation facts;
  - the owning domain's job-admission facts.

  It refuses when the next upper bound would exceed the limit.

- No second counter ledger is created.
- No current admission path carries such a limit.
- An admission that would depend on an inherited quantitative restriction with no proven enforcement refuses, and funded integration that needs it stays disabled. The restriction is never dropped or reinterpreted.

## Invariants

- **Narrowing only.**
  - A restriction can never widen a higher-level permission, and a grant can never unlock a capability or route the platform or account does not allow.
  - A task recipe can narrow authority but never expand it.
- **Fail closed.** Missing, stale, unavailable, unknown, malformed, contradictory or unsupported applicable authority never admits.
- **Exact binding.** Eligibility never transfers between subjects or bindings: wrong account, beneficiary, story, route, version or purpose refuses.
- **Permission is not funding, and funding is not permission.**
  - An eligible result never admits spend.
  - An allowance, balance, sponsored rule or captured policy snapshot never establishes capability permission.
  - A capability grant is never unlimited funding.
- **Expiry and revocation.**
  - Expiry or revocation committed before a new authorization (an admission, a reservation or a dispatch authorization) refuses it.
  - An authorization committed first that is still valid and bounded may permit its one already-authorized physical effect, under Usage's one-use permit contract and the [financial integrity's ordering of revocation against dispatch](../../../docs/system/financial-integrity.md#required-behavior). No new authorization, retry, replacement or publication follows from it.
  - Losing permission never erases incurred liability, outstanding exposure or original attribution. Original liability remains settleable under Usage.
- **Historical conservation.**
  - Legitimate revisions are allowed through the rule's owner. For money, Usage's [policy revisions](../usage/REQUIREMENTS.md#required-behavior) may lower or raise a stable rule's limit and may add independent rules. A lowered limit refuses further admission and never erases consumption.
  - Forbidden: reusing a rule identity with a different meaning, reinterpreting a changed selector, unit or window in place, or resetting consumption through a new grant, revision or identity.
  - Changes never rewrite original attribution or free outstanding exposure.
  - Unknown quantities are never zero.
- **Monetary scope.** Money is scoped to the platform and the account. A story carries resource restrictions and is where expense is attributed. It never has its own monetary allowance.
- **Retirement.** Source and data are retired separately.
  - **Source-only retirement** of a module or export is permitted once all of the following hold:
    - its tracked executable consumers, current recovery dependencies and supported compatibility dependencies have been eliminated or accounted for;
    - its exact source and semantics remain reachable in Git.
  - **Separately gated, each in its own right:**
    - retiring historical data;
    - abandoning an applicable historical restriction (allowed only after every one is mapped exactly to current enforcement, with none dropped);
    - a financial cutover;
    - releasing outstanding liability (requires its exclusive custody).

    Source retirement establishes none of these.

  - Unknown deployed state from earlier schemas remains an explicit limitation. Nothing here asserts that such records do not exist.
  - Deleting source never deletes records or the obligations they carry. Every financial, native and funded activation gate stays in force.

- **Explicit inputs.** Evaluation reads no clock, database or network. Current authority and the decision time come from the trusted composer, which owns their completeness.

## Bounds

Selected validation and interface limits (**policy**, changeable through this package with evidence; not product requirements):

| Value                                                       | Limit                                              |
| ----------------------------------------------------------- | -------------------------------------------------- |
| Supported capabilities                                      | `text.generate` only; any other capability refuses |
| Routes per allowlist; restrictions per list                 | at most 20 each, unique by identity                |
| Identifier tokens (route, version, purpose, restriction ID) | lowercase `[a-z0-9][a-z0-9._:-]`, 1–100 characters |
| Opaque identifiers (beneficiary, story, issuer, approval)   | 1–200 characters                                   |
| Revisions                                                   | decimal, 1–18 digits, no leading zero              |
| Times                                                       | ISO-8601 UTC with milliseconds                     |

No performance objective is selected. Evaluation is in-memory over bounded input, and no consequential unknown is recorded.

## Not required

- Authentication belongs to [AuthN](../../platform/authn/README.md). Resource authorization and domain command eligibility belong to the owning domain ([resource authorization](../../../docs/system/identity-and-access.md#authorization)).
- Usage alone owns the following ([requirement set](../usage/REQUIREMENTS.md)):
  - monetary allowances, accounting, reservations, settlement, holds, recovery and supplier expense;
  - physical dispatch permission;
  - the choice of funding mode.
- Logical task limits belong to LLM execution and the owning domain. Exact wire, route and privacy bounds belong to [Models](../../ai/models/CONTRACT.md).
- Pricing, payments, subscriptions, service credits, tiers, offers and grant issuance products are out of scope; see [Pricing](../pricing/README.md) and [Billing](../billing/README.md).
- Operation-bound or task-bound grants are not selected.
- None of the following exists: a policy DSL, a universal policy registry or ACL, a default grant, or a second counter ledger.
- Other modalities (image, video, audio, local computation) are each admitted only with a real consumer's rules and proven enforcement. A representable unit or classification admits nothing.
