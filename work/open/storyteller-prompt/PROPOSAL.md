# Per-story storyteller prompt

**State:** Exploring

**Type:** design proposal. **Standing:** candidate, awaiting independent allocation and design review. **Direction:** owner, 2026-12-21.

## Problem

The owner wants exactly two texts to shape a new story: the Story Prompt and a **storyteller prompt**. Selecting a Storyteller fills the second one, and the participant edits it freely ("The Novelist", then "and speaks like a pirate"). Presets fill text; they never fix it in place. Today a story can only name a profile revision, whose instructions nobody can adjust for one story without creating a custom profile.

## Target behavior

- The storyteller window shows the viewed profile's instructions. Select fills the storyteller prompt with them. The prompt is viewed and edited in that window, not on the main form; the form says whether it was edited.
- A story begun with an edited prompt keeps that exact text. Every passage is written under it instead of the profile's instructions. A story begun without one is written under its profile revision, as today.
- The chosen profile still supplies the name shown for the story, its writing skills and its creative defaults.
- The text shapes writing only. It grants no authority, access, tools or spending, and the Story Prompt outranks it where they differ, as it outranks a profile.
- A blank prompt is not a third state: it cannot be applied.
- Replacing an edited prompt by selecting a profile warns first, as presets do.

## Selected design

`story_configuration` gains one nullable text, `storyteller_prompt`. Null means the profile revision's own instructions. The web sends the text only when it differs from the chosen profile's, so an unedited choice stays a plain profile choice and existing stories need no backfill.

| Step        | Change                                                                                                                                               |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start       | `StartInput` gains optional `storytellerPrompt`, bounded as a profile's instructions are                                                             |
| Creation    | Stories validates, stores and includes it in the replay comparison (STY-4)                                                                           |
| Capture     | The configuration capture returns it; an attempt runs on the captured text (SP-52)                                                                   |
| Orientation | `composeOrientation` takes it in the step context and writes it in the profile section in place of the profile's body, still framed as creative data |
| Catalogue   | A selectable profile's instructions become readable, so the window can show and fill them                                                            |
| Database    | One migration: a nullable column and its bound check                                                                                                 |

## Allocation

| Responsibility                                                                   | Owner       | Covered by                                         | Rejected                                                                                                   |
| -------------------------------------------------------------------------------- | ----------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Keeping the story's storyteller prompt, its exactness, bound, replay and erasure | Stories     | Owns a story's configuration, beside the direction | Storyteller: it is a fact of one story, not of a profile. Story Play: it is configuration, not progression |
| Which text takes the profile's place in the writer's instructions                | Storyteller | STL-6, `composeOrientation`                        | Story Play: it would build instructions outside their owner                                                |
| Reading a selectable profile's instructions                                      | Storyteller | Owns profiles and their reads                      | Story Play: it only passes the catalogue on                                                                |
| Accepting it with a start and handing the captured text to the orientation       | Story Play  | SP-11, SP-52, SP-53                                | none                                                                                                       |
| Showing, filling and editing the text                                            | stories-web | STW-43                                             | none                                                                                                       |

## Alternatives

- **Create a hidden custom profile for each edited story.** No new column, but it fills the participant's profiles with throwaway copies and gives one story's text a sharing and revision lifecycle it does not need.
- **Append the text to the Story Prompt.** No backend change, but two texts become one, the participant could not remove what the profile says, and it takes from the Story Prompt's bound.
- **Copy the instructions into every story.** One rule with no null, but it duplicates every profile's text, needs a backfill, and hides whether the participant changed anything.

## Consequences

- Product: `configuration.md` says a story's direction is its Story Prompt and that a profile choice is an exact revision; both need the second text. `story-creation.md` and `profiles-and-settings.md` change with it.
- Adjusting a story (not built): switching the profile during a story clears the storyteller prompt, since the text replaced the previous profile's instructions.
- Privacy: one more private free text, in the configuration and in the creation receipt; both join the erasure list in the Stories requirements. Discovery and reader views never return it.
- Cost: bounded by the same limit as a profile's instructions, so the worst-case input does not grow.

## Open questions for review

1. Return the instructions with each catalogue item, or read them for the viewed profile only? Built-ins are about 1.7 KB each; a page of custom profiles at the limit may be large.
2. Does a creation receipt stored before this field still compare equal to the same request replayed after it?
3. Is the profile's name still honest in My stories once the text was edited?

## Verification

Stories: exact round trip, bound, replay and conflict. Storyteller: the orientation's bytes with and without the text. Story Play: a start stores it, and a later passage is written under it (scripted, durable). Web: fill, edit, warn, send only when edited. Migration: an existing story reads as null and is written as before.
