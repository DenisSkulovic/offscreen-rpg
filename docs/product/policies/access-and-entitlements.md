# Access and entitlements

**Type:** product policy. **Owns:** which product features an account holds, how an operator grants and revokes them and sets a feature's configuration, and what participants are told when a feature stops them. **Does not own:** who may read or act on a story ([privacy and data](privacy-and-data.md) and the story pages), what costs money and the spending limits ([charges and spending](charges-and-spending.md)), or operators' authority ([operator authority](operator-authority.md)).

## Purpose

The makers must be able to decide which accounts hold a product feature, and to withdraw one, without touching anyone's stories or money. Who may spend on real models is not a feature: the account's allowance alone decides it ([charges and spending](charges-and-spending.md#who-pays-and-how-much)).

## Required behavior

### Features

- An account holds a feature or does not. A feature may also carry configuration for that account; no feature does today.
- An account holds a feature because an operator granted it, or because every account holds it by default. An operator can revoke a feature from one account, even one every account holds by default. (not built, [issue 160](https://github.com/DenisSkulovic/offscreen-rpg/issues/160))
- There is no feature yet. A feature is added together with the first step that asks for it.

### Operators

- An operator sees, for an account, each feature, whether it holds it, its configuration and who last changed it, when and why ([operator accounts and spending](../experience/operator-accounts-and-spending.md)). (not built, [issue 160](https://github.com/DenisSkulovic/offscreen-rpg/issues/160))
- An operator grants or revokes one account's feature, or changes its configuration, as a recorded change with its reason. A change shows its outcome as it actually is: saved, refused or unknown. (not built, [issue 160](https://github.com/DenisSkulovic/offscreen-rpg/issues/160))

### Participants

- When a feature stops a step, the step is not taken, the choice is not shown as accepted, and the participant is told which reason applies ([reading and choosing](../experience/reading-and-choosing.md#states)). It is not presented as a failure or as an exhausted allowance. (not built, [issue 160](https://github.com/DenisSkulovic/offscreen-rpg/issues/160))

## Invariants

- **A feature is not money, and money is not a feature.** Holding a feature never pays for anything, and an allowance or a spending limit never grants a feature. A step that asks for a feature needs both.
- **A feature is not capacity.** How much work the platform accepts at once, and how fast one participant may ask for it, is not a feature of an account.
- **A feature never opens a story.** Holding a feature never lets anyone read or act on a story that is not theirs.
- **Own data is never restricted.** Whatever features an account holds or loses, its participant can still read what they have, export it and delete it ([privacy and data](privacy-and-data.md)).
- **Losing a feature stops new work, not what is already under way.** A step the Storyteller has already sent when a feature is revoked finishes being accounted for as usual; nothing new starts from it.
- **Only the targeted account changes.** A change to one account's features never changes another's.
- **When in doubt, no.** Where a step asks for a feature and whether the account holds it cannot be established, the step is not taken.

## Not required

- Plans, tiers or buying features. A membership ([membership and payments](membership-and-payments.md)) grants no feature in its first increment.
- Releasing a product feature to some accounts only, or a different Storyteller model per account: added as features when the first one exists.
- Stopping an account from signing in at all.
