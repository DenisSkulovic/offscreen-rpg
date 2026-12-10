# Spending | live model calls during development

This is a personally funded project with a strict allowance. The rule covers paid or potentially billable calls to game model providers (OpenRouter) during development and play. [Usage policy](../../docs/technical/platform/spending-and-entitlements.md) owns account profiles, strictest-limit resolution, usage windows, and hold and recovery in the product itself.

## When live calls are allowed

- **Never in automated runs.** Automated tests, CI, startup, background demos and unattended loops keep live model calls disabled.
- **Allowed in deliberate development and in player-driven Story mode**, when the selected model and a finite operation ceiling are visible. Bounded paid calls are part of normal local development.
  - Once local structure is credible, prefer the shortest useful live experiment.
  - Provider-free rehearsal is a diagnostic tool. It is not a gate that may postpone real play indefinitely.
- **A saved API key is not authorization** for background or unattended work.

**Each development operation is finite:**

- one call at a time by default;
- the request and response evidence is captured;
- paid fallback is disabled unless deliberately selected;
- no automatic retry, model spraying or silent escalation.

**Choosing a model.** Prefer a cost-effective model that is expected to complete the contract. Do not require a weaker or free model to fail first.

**Each evaluation needs:**

- a falsifiable expectation;
- an inspected exact request;
- a visible per-run ceiling;
- expected information value from a meaningful preceding change.

Release one provider call at a time and reconcile it before the next. The following are not allowed:

- tool use;
- automatic retry;
- background inference;
- model spraying;
- overage;
- automatic resume.

Never widen limits because the current schema does not fit. Commercial profile fixtures enable no subscriptions or provider calls.

## Limits

| Limit                                    | Value                                                                                                                                        |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenRouter credit                        | USD 10 in total, deposited 2026-09-17 and intended to last at least a month. A ceiling, not a target; never replenished or reset by an agent |
| Deliberate development inference per day | At most USD 1.00 on any local calendar day. A ceiling, not a target or permission for unattended play                                        |

A recurring quota reset is not:

- replenished funding;
- authorization for a live run;
- permission to clear a manual or uncertain-billing hold.

Track actual consumption separately from the deposited amount. Never assume the balance is still USD 10.

**Storyteller exploration and canonical-memory work.** Application-assigned task recipes and one shared operation envelope must bound:

- cumulative input retransmission;
- output and reasoning;
- tools;
- repair;
- attributable maintenance.

None of the following are allowed:

- an independent subagent or queue budget;
- automatic model compaction;
- hidden paid retrieval;
- model escalation.

Cache savings are optional; account for cache-write premiums. These are requirements on the implementation, not claims that the current adapter already enforces each of them.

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

Paid evaluation requires all of the following in the implementation:

- explicit opt-in;
- a conservative per-run allowance;
- bounded input, output and attempts;
- persistent cumulative usage and reservations shared by all runs.

Verify current model pricing when you select a model, and stop when usage is uncertain or the allowance is unavailable. No automatic top-ups or monthly resets.
