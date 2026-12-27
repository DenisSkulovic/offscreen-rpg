# Operator investigation

**Type:** experience specification. **Owns:** how an operator investigates why a story turned out as it did, including inside the Storyteller's workspace. **Does not own:** what an operator may see ([operator authority](../policies/operator-authority.md)), the participant's journal ([journal and return](../experience/journal-and-return.md)), or the Library and workspace themselves ([library and workbench](../storyteller/library-and-workbench.md)).

## Purpose

When a passage is wrong, slow or costly, the people building Storyhand must be able to see what the Storyteller actually did: what it read, what it drafted, what it kept and what it cost.

## Required behavior

- An operator with the grant to do so can inspect everything about a story's writing: its published passages and Library at any point in its history, and the Storyteller's workspace for each passage, including research notes, drafts, proposals that were not published, the sources it read and the model work it ran.
- For each passage, the operator can see what the Storyteller did in order, what it cost, and where it failed if it did.
- Investigating never changes the story: it never continues it, republishes anything, rolls dice or spends a participant's allowance.

## Invariants

- **Looking never touches the story.** No investigation changes a story, its history or its participants' allowances.
- **Private text needs its own reason.** Reading a participant's private story or the Storyteller's workspace for it is recorded with the reason, under [operator authority](../policies/operator-authority.md).

## Not required

- Editing a story, its history or its Library from the investigation surface.
- Re-running a passage in an isolated copy, or the wider investigation and live-operations tooling: the back-office backlog idea ([issue 175](https://github.com/DenisSkulovic/offscreen-rpg/issues/175)).
