# Access and entitlements

**Type:** product policy. **Owns:** which product features an account holds, how an operator grants, limits and revokes them, and what participants are told when a feature stops them. **Does not own:** who may read or act on a story ([privacy and data](privacy-and-data.md) and the story pages), what costs money and the spending limits ([charges and spending](charges-and-spending.md)), or operators' authority ([operator authority](operator-authority.md)).

## Purpose

The Storyteller's work runs on real models whose cost the platform carries. The makers must be able to decide which accounts may use them and how much, and to stop an account that misuses them, without touching anyone's stories or money.

## Required behavior

### Features

- An account holds a feature or does not. Some features also have a daily limit.
- An account holds a feature because an operator granted it, or because every account holds it by default. An operator can revoke a feature from one account, even one every account holds by default.
- **Live writing** lets the Storyteller write the account's passages with real models. No account holds it by default; an operator grants it. Without it, the participant can read everything they already have but cannot start a story or continue one.
- **Daily steps** limits how many Storyteller steps an account can start in one day (a calendar day in the platform's time zone), whatever its allowance. Every account holds it with the same default limit; an operator can set a different limit for one account. A step that fails without publishing a passage does not count.

### Operators

- An operator sees, for an account, each feature, whether it holds it, its limit and what the account has used of it today, and who last changed it, when and why ([operator accounts and spending](../experience/operator-accounts-and-spending.md)).
- An operator grants, revokes or changes the limit of one account's feature as a recorded change with its reason. A change shows its outcome as it actually is: saved, refused or unknown.

### Participants

- When a feature stops a step, the step is not taken, the choice is not shown as accepted, and the participant is told which reason applies ([reading and choosing](../experience/reading-and-choosing.md#states)): live writing is not available on their account, or today's steps are used up and when they can continue. Neither is presented as a failure or as an exhausted allowance.

## Invariants

- **A feature is not money, and money is not a feature.** Holding a feature never pays for anything, and an allowance or a spending limit never grants a feature. A step needs both.
- **A feature never opens a story.** Holding a feature never lets anyone read or act on a story that is not theirs.
- **Own data is never restricted.** Whatever features an account holds or loses, its participant can still read what they have, export it and delete it ([privacy and data](privacy-and-data.md)).
- **Losing a feature stops new work, not what is already under way.** A step the Storyteller has already sent when a feature is revoked finishes being accounted for as usual; nothing new starts from it.
- **Only the targeted account changes.** A change to one account's features never changes another's.
- **When in doubt, no.** If whether an account holds a feature cannot be established, the step is not taken.

## Not required

- Plans, tiers, subscriptions or buying features ([charges and spending](charges-and-spending.md)).
- Releasing a product feature to some accounts only, or a different Storyteller model per account: added as features when the first one exists.
- Stopping an account from signing in at all.
