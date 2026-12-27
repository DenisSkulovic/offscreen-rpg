# Operator authority

**Type:** product policy. **Owns:** what holds for every operator action: how authority is granted, what an operator may see, and how actions are recorded. **Does not own:** participants' privacy promises ([privacy and data](../policies/privacy-and-data.md)), or the operator surfaces ([operator accounts and spending](../experience/operator-accounts-and-spending.md), [operator investigation](../experience/operator-investigation.md)).

## Purpose

Operators can reach every account and story. That power must stay bounded, attributable and honest, so participants can trust it and operators cannot cause harm by accident.

## Required behavior

### Authority comes from grants

- An operator can do only what a named grant allows: for which subjects, for what reason and within what limits. A job title, persona, workspace or case assignment grants nothing.
- Holding several grants gives their union, never a stronger power that none of them grants. Revoking a grant ends it at once, including for views already open.
- A link to a record never grants permission to open it, and search never reveals a record, or how many there are, to someone who cannot open it.

### What an operator sees

- Account metadata, private story text, raw model input and output, and secrets are separate kinds of information. Each needs its own grant.
- Seeing an account does not include its stories, a bulk export or raw model input.

### Acting

- Operators inspect before they change anything. Most questions need no change at all.
- Each action has one target, a stated effect, its risk or cost, and the grant that allows it. Nothing changes that the operator did not ask for.
- An operator is always themselves. Seeing what a participant sees never makes the operator that participant, and never carries an operator's change into a participant's session.
- The result of an action is shown as it actually is: done, failed, partly done or unknown. A request, an approval or a queued job is never shown as completion.
- A correction is a new, attributed action. It never deletes the record of the action it corrects.

## Invariants

- **Every action is attributed.** Every operator action, including every read of private story text, is recorded with who did it and why. No one can erase their own record.
- **No standing superuser.** No grant, role or combination of them opens everything.

## Not required

- Approval workflows, capability packages and a catalog of grants: part of the back-office backlog idea ([issue 175](https://github.com/DenisSkulovic/offscreen-rpg/issues/175)).
