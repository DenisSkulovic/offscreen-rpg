# Story context

**Type:** experience specification. **Owns:** where a participant can look up the people, places, possessions and threads of their story while reading it. **Does not own:** which entities a story keeps track of ([worlds and entities](../story/worlds-and-entities.md)), what the participant's side knows ([knowledge and perspective](../story/knowledge-and-perspective.md)), or the Storyteller's supporting documents ([library and workbench](../storyteller/library-and-workbench.md)).

## Purpose

A long story accumulates people, places and promises. A participant can look them up when that helps, without the story turning into a dashboard.

## Required behavior

- From inside a story, a participant can open contextual details about the story's people and beings, places, possessions where the story tracks them, relationships and open threads, when the story has such details worth showing.
- What is shown is only what the published passages have told the participant, never what the Storyteller knows privately or has planned.
- What is shown fits the story. A story without a protagonist, body or possessions shows no empty character sheet or inventory, and a details view about "you" appears only where the story has someone it applies to.
- A map may appear when the story's places and routes make one useful; it never pretends to show more than the story has told.
- Each detail links to the passages it comes from.
- The participant can return to the current passage in one step, at the place they were reading.
- The story archive is reached from here ([library and workbench](../storyteller/library-and-workbench.md#what-participants-see)). `(not built)`

### States

- **Empty:** a story with nothing worth showing yet offers no empty panels.
- **Loading or error:** shown as such, never as "nothing known".

## Invariants

- **Looking is not steering.** Opening contextual details never continues the story, writes anything or spends anything.
- **No omniscience.** Contextual details never reveal more than the published passages told the participant.

## Not required

- A permanent map, character sheet, inventory panel or database of everything in the world.
- Editing story facts from contextual details.
