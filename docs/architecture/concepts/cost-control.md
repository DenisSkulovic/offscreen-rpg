# Cost control

**View:** cross-cutting concept. **Concern:** how is money spent on model providers kept within every limit, charged once, and never lost track of when something fails?

**Requirements it satisfies:** [distinct authorities](../../system/platform/spending-and-entitlements.md#distinct-authorities), [selected provider-expense custody](../../system/platform/spending-and-entitlements.md#selected-provider-expense-custody), [window accounting and admission](../../system/platform/spending-and-entitlements.md#window-accounting-and-admission), [hold and recovery semantics](../../system/platform/spending-and-entitlements.md#hold-and-recovery-semantics), and the [Usage invariants](../../../packages/commerce/usage/REQUIREMENTS.md#invariants).

## How it works

- **One authority.** [usage](../../../packages/commerce/usage/README.md) is the only unit that decides whether a task may spend. Every other unit asks it, inside its own transaction.
- **Consent before spending.** Every command that can spend is preceded by a server-signed quote; the participant's command carries consent to it ([continuing a story](../runtime/continuing-a-story.md)).
- **Whole-task envelope.** Admitting a task opens one financial operation that holds the task's entire cap against every applicable limit at once: the account's allowance and the platform's lifetime and daily ceilings. If any limit lacks room, nothing is admitted.
- **One send per permit.** Each model call is reserved within the envelope, authorized as a one-use permit, sent once without retrying at the transport, and settled with its exact charge. No provider call runs inside a financial transaction.
- **Unknown is not zero.** A charge, effect or finality that is not known stays held against every limit until it is resolved by evidence, through protected operator recovery. Publication waits for clearance.
- **Lanes.** Live and scripted execution spend on separate lanes with separate policies, so scripted development never touches live money.
- **Failed steps.** The owner decided on 2026-12-10 that a step that fails without publishing costs the participant nothing; the platform bears that expense. This is not built: today every settled charge counts against the account (risks and debt (`../risks-and-debt.md`)).
