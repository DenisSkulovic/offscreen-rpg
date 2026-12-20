# Access and entitlements

**Type:** product policy. **Owns:** which product features an account holds, how an operator grants and revokes them and sets a feature's configuration, and what participants are told when a feature stops them. **Does not own:** who may read or act on a story ([privacy and data](privacy-and-data.md) and the story pages), what costs money and the spending limits ([charges and spending](charges-and-spending.md)), or operators' authority ([operator authority](operator-authority.md)).

## Purpose

The Storyteller's work runs on real models whose cost the platform carries. The makers must be able to decide which accounts may use them and how much, and to stop an account that misuses them, without touching anyone's stories or money.

## Required behavior

### Features

- An account holds a feature or does not. A feature may also carry configuration for that account; no feature does today.
- An account holds a feature because an operator granted it, or because every account holds it by default. An operator can revoke a feature from one account, even one every account holds by default.
- **Live writing** lets the Storyteller write the account's passages with real models. No account holds it by default; an operator grants it. Without it, the participant can read everything they already have but cannot start a story or continue one.

### Operators

- An operator sees, for an account, each feature, whether it holds it, its configuration and who last changed it, when and why ([operator accounts and spending](../experience/operator-accounts-and-spending.md)).
- An operator grants or revokes one account's feature, or changes its configuration, as a recorded change with its reason. A change shows its outcome as it actually is: saved, refused or unknown.

### Participants

- When a feature stops a step, the step is not taken, the choice is not shown as accepted, and the participant is told which reason applies ([reading and choosing](../experience/reading-and-choosing.md#states)): live writing is not available on their account. It is not presented as a failure or as an exhausted allowance.

## Invariants

- **A feature is not money, and money is not a feature.** Holding a feature never pays for anything, and an allowance or a spending limit never grants a feature. A step needs both.
- **A feature is not capacity.** How much work the platform accepts at once, and how fast one participant may ask for it, is not a feature of an account.
- **A feature never opens a story.** Holding a feature never lets anyone read or act on a story that is not theirs.
- **Own data is never restricted.** Whatever features an account holds or loses, its participant can still read what they have, export it and delete it ([privacy and data](privacy-and-data.md)).
- **Losing a feature stops new work, not what is already under way.** A step the Storyteller has already sent when a feature is revoked finishes being accounted for as usual; nothing new starts from it.
- **Only the targeted account changes.** A change to one account's features never changes another's.
- **When in doubt, no.** If whether an account holds a feature cannot be established, the step is not taken.

## Not required

- Plans, tiers or buying features. A membership ([membership and payments](membership-and-payments.md)) grants no feature in its first increment.
- Releasing a product feature to some accounts only, or a different Storyteller model per account: added as features when the first one exists.
- Stopping an account from signing in at all.
