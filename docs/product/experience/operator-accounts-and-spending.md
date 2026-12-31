# Operator accounts and spending

**Type:** experience specification. **Owns:** the operator surface for finding a participant's account, reading its allowance and spending, setting its spending limit, freezing spending, and changing its features. **Does not own:** the spending promises made to participants ([charges and spending](../policies/charges-and-spending.md)), or [operator authority](../policies/operator-authority.md).

## Purpose

An operator must be able to answer "why can't this participant continue?" and control how much a participant's stories may spend, including stopping it at once.

## Required behavior

### Finding an account

- An operator finds exactly the accounts their grant covers, and no others. Accounts outside the grant do not appear, not even as a count.
- An operator who has an account's reference can open that account by it.
- An operator whose grant covers every account's spending also sees the list of accounts that spend or may spend, in the order of what each spent today (a UTC day; what running work may still cost is not among it (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631)), and until that is built, money reserved for it is), the most first, each with that amount, whether it is frozen and what it may and did spend. The list names accounts by reference only, with no name or address.

### Reading spending

- For an account, the operator sees its allowance, what has been spent, how much of that is an estimate that may still change, what is still uncertain, and each of its spending limits: what it covers (all spending, a kind of usage, a supplier or a model), its period, what is spent and uncertain in the current period, what remains, and when the period ends.
- No amount is shown as held for running work, on a limit, in the spending by kind or in the list, because it decides nothing; what one running step holds is seen in that step's own report. What remains is never shown below zero, and spending a little over a limit is an ordinary figure, no alarm. (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631)) This replaces what the lines above say of uncertain amounts that running work holds; an estimate that may still change is still shown.
- The operator sees the account's spending by kind of usage, supplier and model, a page at a time.
- An account's ordinary stories and its scripted test play have separate allowances and spending. The operator always sees which one they are reading and changing. Scripted test play never spends real money.
- Delayed or unavailable figures are shown as delayed or unknown, never as zero.

### Setting the limit

- An operator can set an account's spending limit, as a recorded change with its reason. A user who has never had an allowance can be given one the same way.
- A first limit on an account that has already spent counts that spending in its current period from the moment it is set; nothing has to be prepared first. A recurring period that has not started yet has spent nothing.
- A limit that is removed and set again keeps its current period: removing and re-setting never gives an account a fresh allowance early. Spending made while it was removed counts, so removing a limit never hides it: a lifetime, daily, weekly or monthly limit counts everything spent in its period. A recurring period starts with a step taken under the limit, so it counts only the steps taken while the limit was there.
- A change shows its outcome as it actually is: saved, refused or unknown.
- A ceiling of the platform is set with a margin, because the running work of all accounts can go over it (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631)).

### Freezing spending

- An operator can freeze and unfreeze spending for one account and for the whole platform, each as a recorded change with its operator, time and reason. It takes one action and an ordinary confirmation with the reason, nothing more.
- While frozen, no new paid work starts and a running step stops at its next provider call. A call already authorized may still be sent; it finishes and is counted. This holds for scripted test play as well as for ordinary stories, so a freeze can be tried at no cost.
- The operator sees whether the account and the platform are frozen, and the last change of each.
- Freezing and unfreezing never wait for the spending figures: they can be done while the figures are slow or cannot be read, and the outcome is shown at once.

### Features

- For an account, the operator sees each feature, whether the account holds it, its configuration, and who last changed it, when and why ([access and entitlements](../policies/access-and-entitlements.md)). (not built, [issue 160](https://github.com/DenisSkulovic/offscreen-rpg/issues/160))
- An operator can grant or revoke a feature for an account, or change its configuration, as a recorded change with its reason. The change shows its outcome as it actually is: saved, refused or unknown. (not built, [issue 160](https://github.com/DenisSkulovic/offscreen-rpg/issues/160))

## Invariants

- **Only the targeted account changes.** Setting one account's limit never changes another's.
- **Features and money stay apart.** Granting or revoking a feature never changes a spending limit or spending, and setting a spending limit never grants a feature.
- **Limits never rewrite spending.** Changing a limit never alters what was already spent or recorded.
- **A freeze changes nothing else.** Freezing and unfreezing alter no limit, no spending and no feature; after an unfreeze the account spends within the same allowance.

## Not required

- Refunds, goodwill grants, offers or subscriptions: the back-office idea ([issue 175](https://github.com/DenisSkulovic/offscreen-rpg/issues/175)).
