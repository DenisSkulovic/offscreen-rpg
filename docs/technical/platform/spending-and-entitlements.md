# Commerce: entitlements, usage and spending

Source baseline: `07ff78b08d9a5d221d0484bbc8a9fa3451ac5aa0` (2026-12-03). [Commerce](../../../packages/commerce/README.md) contains two active workspaces and two README-only candidates. The old Storyteller implementation is retired; existing SQL records and financial obligations are not. This page preserves the cross-package financial rules. The detailed package contracts remain in force; this rewrite is not a financial cutover or a new commercial design.

## Distinct authorities

| Owner | Responsibility |
| --- | --- |
| [Entitlements](../../../packages/commerce/entitlements/CONTRACT.md) | Pure capability permission, restrictions, policy intersection |
| [Usage](../../../packages/commerce/usage/CONTRACT.md) | Provider expense, budgets, transactional reserves, dispatch, settlement and recovery |
| [Pricing](../../../packages/commerce/pricing/README.md) | Candidate: catalogue, tariffs, versioned offers and Stripe Price binding |
| [Billing](../../../packages/commerce/billing/README.md) | Candidate: customer payment, subscriptions, Checkout/Portal, invoices and webhooks |
| [Models](inference.md) | Trusted route, normalized metered facts and guarded provider transport |

Payments (customer money), future service credits (product allowance) and provider expense (supplier charge) are separate quantities. Credits, subscriptions and payments are not implemented. No tier names, offers, automatic top-ups or payment policies are selected here. A creative profile is not an entitlement; a balance is not permission; a capability grant is not unlimited funding. A task recipe can narrow authority, never expand it.

## Inference Foundation E1

The active `@offscreen/entitlements` package owns strict policy resolution. The `@offscreen/usage/budgets` export owns pure metric/window and allocation-plan semantics. `@offscreen/usage` owns physical inference operation, attempt, allocation, generation-claim and scope-authority records, and retains dependencies on historical funding/run/grant tables in `@offscreen/story-persistence`. No second wallet, fake generation or story identity, or reverse dependency is authorized. Physical ownership of legacy funding/run/attempt/allocation and grant/platform-policy schema changes is a later migration decision; preserve existing migrations and foreign-key meaning until then.

A server-admitted principal, real payer, exact purpose, route/price/policy versions, immutable intent, deadline and native execution identity are required. No prompt, tool result or client field may select funds or widen permission. Missing or ambiguous authority denies; a story-scoped restriction requires a real authorized story. Current independent platform/account/required story scope snapshots and inherited restrictions all apply, even when a snapshot is intentionally empty. An operation grant cannot replace them. Authorized operator publication uses expected-current revision checks and the shared financial lock; retain historical attribution. Recheck relevant grant, policy, budget and identity before dispatch.

## Window accounting and admission

Reserve every applicable fixed or rolling budget atomically. Overlapping budget allocations are independent constraint projections, not multiple supplier charges. Count actual provider expense once. Use versioned integer units and explicit known/unavailable observations. The operation envelope conserves `E = A + U + P` (actual, unallocated, pending) for each metric; child reservations partition the envelope without double-reserving funds. Known settlement records actual usage including overrun if observed, rather than clipping the bill to the reservation. Unsent work may release its reservation; uncertain exposure does not disappear with a reset, deadline, grant change or account closure.

Runtime `createUsageService` and operator `createUsageAdmin` are distinct protected roles. Their transactions use managed DB execution, transaction-local context, the common financial lock and protected-session checks. No external HTTP under a SQL lock. Only confirmed rolled-back, idempotent work may be retried under policy. An ambiguous commit requires reconciliation, not a guessed new send. Reserve, dispatch authorization and one-use in-process permit consumption are separate steps. The permit binds the exact attempt and wire; a replay or replacement cannot recreate send authority. Terminal results require settled compatible receipts. External generation identities are exclusive claims, not reusable credits.

## Hold and recovery semantics

A missing or uncertain provider result is not proof of no charge. Keep conservative allocations; retain immutable observations and reconcile only using trusted exact claims and compatible evidence. No automatic resend, speculative refund, clearing a stopped account, or forgiving liabilities because old source was deleted. Runtime and operator authority remain distinct; recovery must preserve historical accounting and reject conflicting identities. See [Usage README](../../../packages/commerce/usage/README.md) and its detailed contract for abandoned-operation and claimed-attempt recovery.

## Historical liability and paid activation

Story Engine retirement removed the old live writer source, not historical rows, deployed binaries, credentials or uncertainty. `usage/src/history/legacy-facts.ts` verifies historical liabilities and refuses unresolved reserved/dispatched/uncertain legacy exposure. `legacy-cutover.ts` plans exclusive lane transition under the shared lock. Keep these functions until a reviewed migration proves safe retirement. New funded activation requires independently established legacy disablement and quiescence, no usable old paid writers, complete accounting of settled/unknown history, protected database roles and explicit funded permission. Deleting source is insufficient proof. No mixed paid lanes or reset of historical balances is authorized.

## Evidence required before live evaluation

Use the package contracts and maintained qualification tooling for exact checks. Demonstrate complete scope-plan resolution, fail-closed role/grant admission, atomic reserve/settle, duplicate and concurrent attempts, dispatch/close races, commit ambiguity, generation claim exclusivity, receipt conservation and historical liabilities. Preserve provider-free normal tests; actual SQL/native/funded qualification needs separately authorized owned resources. This documentation change supplies no current runtime evidence and no paid activation.

Original [contract at the pre-reset revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/0be3a9fa17433dbe4de911ecfe58acd551a69e19/docs/technical/platform/spending-and-entitlements.md) retains historical Storyteller policy rationale; do not restore retired domain implementations from it.
