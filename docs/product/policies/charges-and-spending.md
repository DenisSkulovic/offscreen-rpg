# Charges and spending

**Type:** product policy. **Owns:** what costs money, who it is charged to, the limits on spending, and what participants are promised about charges. **Does not own:** how a charge is shown at the moment of choosing ([reading and choosing](../experience/reading-and-choosing.md)), operators' commercial actions ([operator accounts and spending](../experience/operator-accounts-and-spending.md)), or how spending is accounted (the system requirements).

## Purpose

The Storyteller's work costs real money. Participants and the makers must be able to trust that spending stays within what was agreed, is never doubled, and is never hidden.

## Required behavior

### What costs money

- The Storyteller's work costs money: writing a passage, the research behind it, and preparation it later discards.
- Reading, rereading history, moving around the product and leaving a story idle cost nothing. Nothing is charged while participants are away.

### Who pays and how much

- Each charge goes to the account that pays for the story. A participant's allowance is shared across all of their stories; no story has an allowance of its own.
- Each account has a spending limit. An operator sets it ([operator accounts and spending](../experience/operator-accounts-and-spending.md)); a participant may lower their own limit but never raise it.
- When an allowance or limit cannot pay for the next step, the step is not taken and the participant is told so ([reading and choosing](../experience/reading-and-choosing.md#states)). A one-time allowance is never presented as one that renews.

> **Needs clarification:** whether participants will be able to buy allowance, subscribe or pay in any other way. Payments are not a priority.

- No paid step asks for a separate cost confirmation. Choosing an option, reading on, starting a story or retrying is itself the participant's agreement, within their allowance and limit, and what is known of the step's maximum cost is shown with the control that takes it.

## Invariants

- **Never charged twice.** One choice or one start is charged at most once, however often it is clicked, retried, reloaded or recovered after a lost connection.
- **Never beyond the limit.** No step is taken that the account's allowance and limit cannot cover.
- **Uncertain stays uncertain.** When whether or how much a step cost is not yet known, it is treated as spent until it is known, shown as uncertain, and never resolved by charging or refunding blindly.
- **Only accounts decide spending.** Nothing the Storyteller writes, no profile, guidance or Story Prompt, and no setting widens what may be spent.
- **Failures are free.** A step that fails without publishing a passage costs the participant nothing: its expense is the platform's. Until it is known whether the step published, its cost is held against the allowance as uncertain.

## Not required

- Tiers, offers, automatic top-ups or a payment product.
- A separate allowance per story.
- Automatically continuing once an allowance is replenished: a backlog design (`work/backlog/usage-exhaustion-continuation/`).
