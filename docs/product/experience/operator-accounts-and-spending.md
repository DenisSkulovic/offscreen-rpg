# Operator accounts and spending

**Type:** experience specification. **Owns:** the operator surface for finding a participant's account, reading its allowance and spending, setting its spending limit, and changing its features. **Does not own:** the spending promises made to participants ([charges and spending](../policies/charges-and-spending.md)), or [operator authority](../policies/operator-authority.md).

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
- A first limit on an account that has already spent counts that spending from the moment it is set; nothing has to be prepared first.
- A change shows its outcome as it actually is: saved, refused or unknown.

### Features

- For an account, the operator sees each feature, whether the account holds it, its limit and today's use, and who last changed it, when and why ([access and entitlements](../policies/access-and-entitlements.md)).
- An operator can grant or revoke a feature for an account, or set its limit, as a recorded change with its reason. The change shows its outcome as it actually is: saved, refused or unknown.

## Invariants

- **Only the targeted account changes.** Setting one account's limit never changes another's.
- **Features and money stay apart.** Granting or revoking a feature never changes a limit or spending, and setting a limit never grants a feature.
- **Limits never rewrite spending.** Changing a limit never alters what was already spent or recorded.

## Not required

- Refunds, goodwill grants, offers or subscriptions: the back-office backlog idea (`work/backlog/operator-back-office/`).
