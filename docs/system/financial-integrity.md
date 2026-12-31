# Financial integrity

**Type:** system requirements. **Owns:** the guarantees every unit must keep about provider spending: who pays, admission before a send, one send per authorization, exact settlement, estimated expense and liability. **Does not own:** Usage's own accounting, windows and administration ([Usage requirements](../../packages/commerce/usage/REQUIREMENTS.md)), what participants are promised ([charges and spending](../product/policies/charges-and-spending.md)), or resource authorization ([identity and access](identity-and-access.md)).

## Purpose

The Storyteller's work costs real money. Every provider charge must stay within what the paying account and the platform allow, be counted exactly once, and be recorded as soon as its call ends: as the supplier states it, or as an estimate marked as one until the supplier's figure corrects it. Usage is the sole authority over provider expense; these guarantees bind the units around it that compose, execute and report funded work. [Cost control](../architecture/concepts/cost-control.md) shows how they are met.

## Required behavior

**Who pays.** Constrained by [who pays and how much](../product/policies/charges-and-spending.md#who-pays-and-how-much).

- Spending belongs to an account. An account's allowance and limit are shared across all its stories and other eligible activities. A story attributes expense and names the authorized resource; it is never a budget.
- The server resolves the payer as the actor's single payer account. None or several refuses.
- Nothing the Storyteller writes, no prompt, model output, tool result, profile, Story Prompt, setting or client field selects the payer, the amount or the limit, or widens what may be spent ([only accounts decide spending](../product/policies/charges-and-spending.md#invariants)).
- The account's allowance is what permits spending: without one nothing is admitted. A platform ceiling is optional; one that is set applies to every admission independently of any account's allowance. Either may be limited as a whole and per kind of usage, supplier or model.
- A frozen account, or a frozen platform, admits, reserves and authorizes nothing; a send authorized before the freeze may still be made and is settled ([USG-70, USG-196](../../packages/commerce/usage/REQUIREMENTS.md#freezing-spending)).
- Scripted and live spending have separate limits. Neither reads, consumes or stands in for the other, and scripted spending never spends real money ([reading spending](../product/experience/operator-accounts-and-spending.md#reading-spending)).

**Admission.**

- One stable application task is one financial operation, whatever retries, replays, steps or physical sends happen inside it. A fresh attempt the participant explicitly consents to after a conclusively resolved failure is a new task with its own maximum, fixed when it is admitted, and its own limit check ([never charged twice](../product/policies/charges-and-spending.md#invariants)).
- Before any provider send, the task's whole cap, split into one allocation per route it may use, is held against every applicable account and platform limit of every matching scope at once. If the account has no allowance, any limit lacks room, or any required fact is missing, stale or ambiguous, nothing is admitted and nothing is sent. This holds until the next three bullets are built.
- One task is admitted while what is spent is less than every applicable account and platform limit of every scope of its routes, the account's allowance among them. What the task could cost is not compared with what is left, and nothing is held against a limit. The task's cap and the amount of each send still bound it. A required fact that is missing, stale or ambiguous refuses as before. (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631))
- An account has at most three tasks of one mode and purpose that can still cost something. That count, not a held amount, bounds how far an account and the platform can go over a limit. (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631))
- A task that runs when a limit is reached is neither stopped nor told; only the next admission is refused. A freeze still stops it. A writer that is told to hurry would write a worse passage. (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631))
- Paid admission checks the authenticated actor, the resource authorization, the payer, the approved route and the applicable allowance and limits. Permission to use a capability is not funding, and an allowance authorizes no action on any story or resource.
- The amount held for a send is derived from the exact final request, the approved immutable price and conservative maxima, rounded up.

**Dispatch.**

- Each physical provider send is authorized individually, immediately before it happens, and at most once. A duplicate request, restart, readback or lost acknowledgement never authorizes a second send of the same attempt.
- Authorization is bound to the exact execution that was admitted. A replacement or duplicate execution inherits no permission and never closes or releases another execution's operation.
- The committed dispatch authorization is the revocation cutoff: a revocation committed first refuses the send; an authorization committed first allows only its one send.
- Every provider call goes through the guarded, admitted path, including a nominally free route. No client or model can invoke a provider directly.
- A send is authorized only within the allocation admitted for its exact route: no allocation lends to another and no route stands in for another. A route that differs between admission and execution is refused before the send.
- The supplier a send is attributed to is the supplier that bills it. A configuration that names another supplier stops execution before any send.

**Settlement and delivery.**

- A known charge is recorded once, at the exact supplier amount, matched by the supplier's durable identity for the effect where it gives one.
- A result is delivered or published only after Usage reports the operation financially clear: none of its calls is still reserved or authorized. An estimate that may still be corrected does not hold a result back. A financial record never reconstructs a missing result and never grants regeneration or publication.
- An account's allowance bears every operation's expense, whether the operation published its result, failed or was cancelled, and the platform's ceilings count it too. A call that was never sent costs nothing. An expense the supplier's answer does not state is recorded at once against both as an estimate, marked as one, and is corrected when the supplier's figure is read; where the supplier gives no such figure, the estimate is final ([failed attempts count](../product/policies/charges-and-spending.md#invariants)).

**Refusals and recovery.**

- A call whose execution ended without stating its cost is settled at the amount held for it, as an estimate. Recovery never resends, delivers a result or resets a limit. Correcting a supplier invoice needs a separately approved adjustment; there are no refunds.
- A cost that is unusual (above its held amount, contradicting a recorded one, or naming another call's identity) is logged as a warning for an operator and holds back no attempt, operation, account or mode. Independent tasks spend concurrently in either mode, within their limits.
- A refusal of funded work, for an allowance or a limit, is typed, is never a reason to resend, and never promises an automatic resumption.
- Live spending is possible exactly when the deployment has a live route, the paying account has live allowance left, and neither that account nor the platform is frozen; no other approval, activation or feature permits or refuses it. Automated tests and CI never call a paid provider, and a test result is not a price, a charge or a receipt.

**Customer payments.** Constrained by [membership and payments](../product/policies/membership-and-payments.md). [Billing](../../packages/commerce/billing/REQUIREMENTS.md) owns them.

- Payments go through Stripe's hosted pages only. No unit receives, stores or logs card or payment-method details.
- Every payment-service mutation whose outcome can be lost (a timeout, a crash, a lost response) has a stable operation identity and an idempotency key committed before it is sent. A retry of that operation sends the same request with the same key; a new key is used only for a new operation, never because an earlier request timed out.
- A payment-service event is accepted only with a valid signature over the exact bytes received, and is stored durably before it is acknowledged. Its effect is decided from the payment service's current objects, read by id, never from the event's payload or arrival order, and a repeated or late event never repeats or reverses an effect.
- A browser's return from a payment page grants nothing. Only the payment service's own objects make an account a member.
- The account a payment belongs to is the authenticated actor, and a payment-service object belongs to an account only through Billing's own customer mapping. The offer and price come from the server's configuration, never from the client.
- No payment-service call runs inside a database transaction.
- While payments are in test mode, a test-mode key, object or event never funds live spending, and a live-mode one is refused.
- Customer payments, the participant's allowance and supplier expense are distinct quantities. Billing never changes a Usage limit, meter or operation, nor an Entitlements feature; a later handoff that does is specified with its consumer.

## Invariants

- **Never far beyond the limit.** Concurrent admissions, however they interleave, never let what is spent pass an account or platform limit by as much as the caps of the tasks that could still cost something when it was reached; a supplier's bill above its amount, an upward correction, a lowered limit and the late settlement of a call that no longer counted come on top (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631)). Until that is built, concurrent admissions never together allocate more than any account or platform limit allows ([never far beyond the limit](../product/policies/charges-and-spending.md#invariants)).
- **Unknown is never zero.** An unknown amount is recorded as an estimate at the known quantities or the original conservative exposure, marked as one and never presented as the supplier's figure. Absent, not found, expired or missing metering is not zero. Nothing is charged or refunded blindly, and an uncertain expense never becomes a safe retry without reconciliation ([an unknown cost is estimated](../product/policies/charges-and-spending.md#invariants), [unknown outcomes](durability-and-recovery.md#required-behavior)).
- **Exact amounts.** Money is exact decimal, never floating point and never clipped; each charge is rounded up individually to the accounting unit.
- **Counted once.** Each supplier charge is counted exactly once against every applicable limit. A charge above its held amount is booked in full. The scope and window a charge was counted under, including the recurring period it was admitted in, stay attributed to it across later limit changes, retirement and reactivation, and retiring and reactivating a limit never resets a period that has not ended. Until admission by what is spent is built (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631)), each conservative amount held for an outstanding attempt is counted exactly once too, and a period ending never releases it.
- **Expense is independent of the result.** A known charge stays a charge when the result is invalid, cancelled or abandoned, or the participant logs out or loses access. A figure that conflicts with one the supplier already reported never refunds; the first stays and the conflict is logged.
- **Liabilities survive.** Charges, holds and liabilities survive cancellation, failure, revocation, loss of access, story erasure, limit changes and retirement of the code that incurred them. Settling after access is lost grants no reads, retry, task ownership or publication. Records of an earlier implementation are never imported by guess, replayed, reset or deleted, and funded execution is not enabled while any of its liabilities is unaccounted for.
- **Distinct quantities.** Supplier expense, the participant's allowance and any customer valuation are separate quantities. A cost estimate from telemetry is diagnostic, never a charge ([derived data is never authority](data-integrity.md#invariants)). A story's fictional resources never represent or draw on real spending.

## Bounds

- **Limit:** a task never spends beyond its admitted cap, except a supplier overrun, which is booked in full.
- **Limit:** cumulative input and output tokens for a writing task, and the reserve kept for its final step, come from one admitted allowance. A monetary limit never replaces these work limits. Agents enforces the allowance by summing the usage each step reports; an unreported count is charged as everything the step was offered ([Agents bounds](../../packages/ai/agents/REQUIREMENTS.md#bounds)).

## Not required

- Per-story budgets, allowances or spending limits.
- Tiers, top-ups, credit purchases or refunds ([membership and payments](../product/policies/membership-and-payments.md#not-required)).
- Continuing automatically once an allowance is replenished: put off ([issue 173](https://github.com/DenisSkulovic/offscreen-rpg/issues/173)).
- The mechanism of admission, dispatch authorization and settlement (locks, transaction composition, roles, tables): Usage's design and [cost control](../architecture/concepts/cost-control.md).
- Usage's windows, arithmetic and administration: [Usage requirements](../../packages/commerce/usage/REQUIREMENTS.md).
