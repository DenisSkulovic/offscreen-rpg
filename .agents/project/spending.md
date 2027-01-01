# Spending | live model calls during development

**Owns:** when a paid or potentially billable call to a model provider (OpenRouter) may be made during development and play, what an evaluation run may do and spend, the development limits, accounting after every action, and custody of the development credential. **Does not own:** what the product guarantees about spending ([financial integrity](../../docs/system/financial-integrity.md), [charges and spending](../../docs/product/policies/charges-and-spending.md)), or account profiles, limits, usage windows, holds and recovery in the product ([Usage requirements](../../packages/commerce/usage/REQUIREMENTS.md)).

This is a personally funded project with a strict allowance.

## When a live call is allowed

- **Never in an automated run.** Automated tests, CI, schedules, startup, background demos and unattended loops keep live model calls disabled.
- **Otherwise only on the owner's yes for that run.** The yes names the run and its ceiling, and covers nothing else: a repetition, a second model or a higher ceiling needs a new one.
- **Nothing else is a yes:** not a saved API key, an earlier yes, a green check or an allowance that is left.

What a person starts on the product's own screens is permitted by that account's allowance ([charges and spending](../../docs/product/policies/charges-and-spending.md)) and needs no further yes here; on the development credential it still counts against the [limits](#limits) and is accounted for. An agent or a script that operates the product needs the yes.

**Each development operation is finite:**

- one call at a time by default;
- the request and response evidence is captured;
- paid fallback is disabled unless the yes names it;
- no automatic retry, model spraying or silent escalation.

**Choosing a model.** Prefer a cost-effective model that is expected to complete the contract. Do not require a weaker or free model to fail first.

## An evaluation run

An [evaluation run](../../docs/system/privacy-and-data-lifecycle.md#invariants) with a real model is a live call like any other and needs the yes. What it must contain to show anything is in [evaluation](../stacks/llm/evaluation.md#a-run).

- **The agent may use its tools,** because it cannot work without them.
- **Its ceiling is the allowance of the account it runs under,** which is set to no more than the ceiling that the yes names. Every call goes through the admitted path of [Usage](../../packages/commerce/usage/REQUIREMENTS.md), and the [limits](#limits) below hold beside it.
- **Before the first paid evaluation run** the readiness list in [issue 777](https://github.com/DenisSkulovic/offscreen-rpg/issues/777) is met, and each of its points is shown to the owner with its evidence.

**Each evaluation needs:**

- a falsifiable expectation;
- an inspected exact request;
- a visible per-run ceiling;
- expected information value from a meaningful preceding change.

Provider calls go out one at a time, and each is settled in Usage before the next; inside one permitted run the system does this, without a new yes for each call. The following are not allowed:

- automatic retry;
- background inference;
- model spraying;
- overage;
- automatic resume.

Never widen limits because the current schema does not fit. Commercial profile fixtures enable no subscriptions or provider calls.

## Limits

| Limit                                    | Value                                                                                                 |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| OpenRouter credit                        | USD 10 in total. A ceiling, not a target; never replenished or reset by an agent                      |
| Deliberate development inference per day | At most USD 1.00 on any local calendar day. A ceiling, not a target or permission for unattended play |

A recurring quota reset is not:

- replenished funding;
- authorization for a live run;
- permission to clear a manual or uncertain-billing hold.

Track actual consumption separately from the deposited amount. Never assume the balance is still USD 10.

**Storyteller exploration and canonical-memory work** is bounded by the guarantees of [financial integrity](../../docs/system/financial-integrity.md): one task is one financial operation, every send goes through the admitted path, and cumulative work comes from one admitted allowance.

## Accounting after every action

**Classify every action** as one of:

- no provider call;
- verified-free provider call;
- billable with verified usage;
- potentially billable with unknown usage.

A `:free` label or a router name is not proof: verify current zero pricing and the reported charge. Missing telemetry is never zero spend. A test name, a free label or a missing API response is not proof of zero spend either; review the call path before running a command.

**Reconcile every provider attempt** before issuing more provider work. This includes errors, cancellations and retries. Compare the attempt's reported charge with the persistent ledger or reservation. A paid attempt is also reconciled against the remaining paid allowance. Account for concurrent runs and provider reporting delays, and keep conservative reservations until they settle. Record the latest verified balance or usage with its timestamp when available; never a guessed balance.

**Stop immediately**:

- all further provider work, if a supposedly free call reports a nonzero or ambiguous charge;
- all further paid work, on any of these:
  - an unexpected charge;
  - missing or ambiguous accounting;
  - an unexplained balance change;
  - a breached allowance;
  - a likely overrun.

Tell the owner prominently what is known, what is uncertain and what stopped. Never retry, switch models, raise limits or top up to work around it. Safe local work without model calls may continue.

**Report spend in every final work report.**

- Distinguish no call from verified-free inference.
- Report cumulative paid usage when known, and say when it is not verified by the provider.

## The credential

The key is stored locally in the ignored `.env.openrouter`.

- Never print it, commit it, put it in browser code or copy it into documentation.
- Its presence enables nothing.

What the implementation must enforce for paid evaluation is stated in [financial integrity](../../docs/system/financial-integrity.md) and the [Usage requirements](../../packages/commerce/usage/REQUIREMENTS.md). Verify current model pricing when you select a model, and stop when usage is uncertain or the allowance is unavailable. No automatic top-ups or monthly resets.
