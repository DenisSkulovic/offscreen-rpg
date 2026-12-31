# Charges and spending

**Type:** product policy. **Owns:** what costs money, who it is charged to, the limits on spending, and what participants are promised about charges. **Does not own:** how a charge is shown at the moment of choosing ([reading and choosing](../experience/reading-and-choosing.md)), operators' commercial actions ([operator accounts and spending](../experience/operator-accounts-and-spending.md)), or how spending is accounted (the system requirements).

## Purpose

The Storyteller's work costs real money. Participants and the makers must be able to trust that spending stays within each account's allowance and limits and is never doubled.

## Required behavior

### What costs money

- The Storyteller's work costs money: setting up a story, writing a passage, the research behind it, and preparation it later discards.
- Reading, rereading history, moving around the product and leaving a story idle cost nothing. Nothing is charged while participants are away.

### Who pays and how much

- Each charge goes to the account that pays for the story. A participant's allowance is shared across all of their stories; no story has an allowance of its own.
- Each account has a spending limit, its allowance. An operator sets it ([operator accounts and spending](../experience/operator-accounts-and-spending.md)); a participant may lower their own limit but never raise it. The allowance is all that permits the Storyteller's paid work: an account with none can read what it has and starts nothing that costs money. The one thing that overrides it is a freeze.
- An account's allowance may be made of several limits at once: on all its spending, on one kind of usage, on one supplier or on one model, each over the account's whole life, a calendar day, week or month, or a recurring period. A recurring period starts with the first step taken after the previous one ended and lasts a fixed time; nothing renews while the account is idle. A step is taken only when every one of these limits can cover it, until the rules of [how far spending goes](#how-far-spending-goes) are built.
- A recurring period starts when a step is admitted, even if that step then fails.
- An operator can freeze spending, for one account or for everyone, and unfreeze it ([freezing spending](../experience/operator-accounts-and-spending.md#freezing-spending)). While frozen, no new paid work starts and a running step stops at its next call; a call already authorized may still be sent, and it finishes and is counted. A freeze stops scripted test play as well as ordinary stories: it is one rule for all writing. A participant is told that writing is paused and can try again after it is lifted; reading is unaffected.
- The platform may also set ceilings of its own, per kind of usage, supplier or model, over its whole life or calendar periods. None is required.
- When an allowance or limit cannot pay for the next step (once built: is used up), the step is not taken and the participant is told so ([reading and choosing](../experience/reading-and-choosing.md#states)). A one-time allowance is never presented as one that renews, and a renewing one never as one-time.

- Paying for Storyhand is [membership and payments](membership-and-payments.md). In its first increment a membership adds nothing to an allowance or a limit; a payment never raises a limit by itself.

- No paid step asks for a separate cost confirmation. Choosing an option, reading on, starting a story, asking for a setup or a first passage, or retrying is itself the participant's agreement, within their allowance and limit.
- Participant screens never show money amounts: no price, maximum or remaining allowance beside a story, a choice, a start or an illustration. Amounts are for operators ([operator accounts and spending](../experience/operator-accounts-and-spending.md)) and developer inspection.

### How far spending goes

These rules are the accepted target (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631)). Each replaces what says that a step must be covered before it starts.

- A step starts while less than the whole of every limit that counts for it is spent. What it could cost is not compared with what is left, and nothing is set aside for it. A story is read on to the last part of an allowance, not stopped with money left that no step could be sure to fit.
- An account has at most three passages being written at once, and apart from them at most three pictures being drawn. A fourth is refused and nothing is started. This bounds how far an account can go over a limit: by less than what those six may cost. On top of that can come a supplier's bill above the amount expected, a cost corrected upwards, a limit lowered while work runs, and the cost of a call that stayed unanswered so long that it no longer counted and became known later.
- A step that is running when a limit is reached is left alone. The Storyteller is not told and finishes the passage as it would have, because every passage has the same quality; only the next step is refused. A freeze is the operator's stop and still stops it.
- A participant whose allowance is spent is told that it is used up and that nothing was started.

## Invariants

- **Never charged twice.** One choice or one start is charged at most once, however often it is clicked, retried, reloaded or recovered after a lost connection.
- **Never far beyond the limit.** No step is taken once one of the account's limits, or a platform ceiling, is spent, and an account goes over by less than what three steps and three pictures may cost, apart from what [how far spending goes](#how-far-spending-goes) names on top (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631)). Until that is built: no step is taken that every one of the account's limits, and every platform ceiling, cannot cover.
- **An unknown cost is estimated.** When a step's exact cost is not stated, an estimate counts at once and may later be corrected. It is never treated as nothing, and a story never waits or stops for it.
- **Only accounts decide spending.** Nothing the Storyteller writes, no profile, guidance or Story Prompt, and no setting widens what may be spent.
- **Failed attempts count.** What the Storyteller's work cost counts against the allowance whether the step published a passage, failed or was cancelled. Work that was never sent costs nothing.

## Not required

- Tiers, automatic top-ups, or buying allowance ([membership and payments](membership-and-payments.md#not-required)).
- A separate allowance per story.
- Automatically continuing once an allowance is replenished: a design for later ([issue 173](https://github.com/DenisSkulovic/offscreen-rpg/issues/173)).
