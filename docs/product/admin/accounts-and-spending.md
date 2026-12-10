# Accounts and spending

**Type:** experience specification. **Owns:** the operator surface for finding a participant's account, reading its allowance and spending, and setting its spending limit. **Does not own:** the spending promises made to participants (`../policies/charges-and-spending.md`), or operator authority (`authority.md`).

## Purpose

An operator must be able to answer "why can't this participant continue?" and control how much a participant's stories may spend.

## Required behavior

### Finding an account

- An operator finds exactly the accounts their grant covers, and no others. Accounts outside the grant do not appear, not even as a count.

### Reading spending

- For an account, the operator sees its allowance, what has been spent, what is still uncertain, and its spending limit.
- An account's ordinary stories and its scripted test play have separate allowances and spending. The operator always sees which one they are reading and changing. Scripted test play never spends real money.
- Delayed or unavailable figures are shown as delayed or unknown, never as zero.

### Setting the limit

- An operator can set an account's spending limit, as a recorded change with its reason.
- A limit cannot be set where the account's accounting is not ready for one, for example where spending exists but no allowance has been established yet. The change is refused and says so; nothing is saved. Once the account is ready, the operator sets the limit as a new change.
- A change shows its outcome as it actually is: saved, refused or unknown.

## Invariants

- **Only the targeted account changes.** Setting one account's limit never changes another's.
- **Limits never rewrite spending.** Changing a limit never alters what was already spent or recorded.

## Not required

- Refunds, goodwill grants, offers or subscriptions: the back-office backlog idea (`work/backlog/operator-back-office/`).
