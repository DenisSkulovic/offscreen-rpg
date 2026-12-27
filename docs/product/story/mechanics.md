# Mechanics

**Type:** story specification. **Owns:** what holds when a story enables a rules family: the authority of its rules over prose, checks and chance, abilities and possessions, and what participants see of the dice. **Does not own:** whether a story enables a rules family ([configuration](configuration.md)), how a choice continues the story ([options and choices](options-and-choices.md)), or what the story records about its entities ([worlds and entities](worlds-and-entities.md)).

## Purpose

A story may be told without any mechanics, or it may enable a rules family such as D&D, whose rules then decide what they govern ([vision](../foundations/vision.md#rules-the-story-enables-are-not-overridden-by-prose)). Everything in this document applies only to stories that enable a rules family. No rules family is built yet.

## Required behavior

### Rules families

- A story can enable one rules family. `(not built)`
- The first rules family is a D&D-style family based on the System Reference Document of the fifth edition: abilities, skills, checks against a difficulty, advantage and disadvantage, and hit points. It is a defined subset, not full Dungeons & Dragons. `(not built)`
- A rules family applies to each character as that character is. A being with no body has no use for strength, and a later change in the story, such as gaining a body, can give it what comes with that.

### What the rules decide

- Where a rules family governs something, such as whether an attempt succeeds, what a character can do, or what they hold and how much, its result stands. The Storyteller narrates that result; it never overrides, rerolls or quietly ignores it.
- Some attempts need no check: an ordinary action may simply succeed, and an impossible one never becomes possible through a lucky roll. A check is used where the outcome is uncertain and matters.
- What a character holds, and how much of a counted resource, is what the rules have settled. If a character with five coins pays three, they have two, whatever a later passage or recap says.
- An exchange settles both sides together: what one side gives, the other receives. It settles once, however often it is retried.

### What participants see

- A participant can see the record of each check that may be shown: what was attempted, the dice, the modifiers and difficulty they may know, the result and its effect.
- A check never shows what the participant's side does not know, such as a hidden enemy's strength or a trap's difficulty. That part is withheld from the visible record while the full record is kept.

## Invariants

- **Prose never settles what the rules govern.** A passage that says coins were paid, an item changed hands or a blow landed does not make it so unless the rules settled it.
- **Every roll counts once.** Reloading, retrying a continuation or replaying an animation never rolls again.
- **Unavailable means unavailable.** An ability a character does not currently have is not treated as weak or improvised around; it cannot be used until the story gives it back.
- **No hidden sheet.** A story that enables no rules family has no mechanics behind its narration: no hidden scores, rolls or inventories.

## Not required

- Full Dungeons & Dragons, or any rule not in the defined subset.
- A universal economy, currency, wage, profession, crafting or merchant system.
- Mechanics that depend on real elapsed time: an idea for later ([issue 168](https://github.com/DenisSkulovic/offscreen-rpg/issues/168)).
- Several rules families in one story, or switching a story's rules family after it began.
- The exact contents of a rules family: its own documents and content packages.
