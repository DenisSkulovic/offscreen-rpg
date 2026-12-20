# Story creation

**Type:** experience specification. **Owns:** the screens and states for beginning a story, from choosing a prepared experience or writing a Story Prompt to opening the first passage. **Does not own:** what a story's configuration is and what holds when it begins ([configuration](../story/configuration.md)), what a prepared experience lets a participant adjust later ([profiles and settings](../storyteller/profiles-and-settings.md)), or what beginning a story may cost ([charges and spending](../policies/charges-and-spending.md)).

## Purpose

Beginning a story should take one step: play something ready-made, or say in your own words what you want. This document states what the participant sees and does on the way to the first passage.

## Required behavior

### Two paths

| Path                | Primary action                                             | Optional                                                                   |
| ------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| Prepared experience | **Play**                                                   | **Customize**, showing only what that experience lets a participant change |
| Own story           | Write one **Story Prompt**, from one word to several pages | Nothing else is needed                                                     |

- Neither path asks for a title, a character, a profession, a rules family, a Storyteller profile, a mode or a review before the first passage. A participant who wants to choose a Storyteller profile or enable a rules family can do so, but never has to.
- Before Play, a prepared experience shows what it fixes for the whole story and which adjustments it allows during the story.
- The Story Prompt field accepts at least 24,000 characters ([configuration](../story/configuration.md#bounds)) and keeps the text exactly as typed.

### Drafts

- A participant can leave an unfinished Story Prompt or customization and return to it later as a draft. A draft is a convenience, never a required step.

### Starting

- Pressing Play or submitting a Story Prompt starts the story once. The participant sees whether it is queued, being written, uncertain or failed.
- When the first passage is published, the participant sees an explicit **Open** for it. Opening is navigation, not a second confirmation.
- After a reload or a lost response, the screen shows the state of that same start. It never starts the story again by itself: there is one story and one charge, however the connection behaved.
- When the outcome is uncertain, the participant can check it again, or send that same start again, which can start it only once. Finding no record of it is not proof that it never happened: it may still arrive. Losing track of a start on this device is not proof either.
- When the first passage fails, the participant sees that it failed and can try again ([options and choices](../story/options-and-choices.md#continuing-a-story)). The Story Prompt is kept.

### Accessibility

- Creation forms are fully usable by keyboard and screen reader, and long Story Prompts stay readable and editable at narrow widths and with enlarged text.

## Invariants

- **One start, one story.** No click, retry, reload or lost response creates a second story or a second charge for the same start.
- **The prompt is kept.** A Story Prompt is never shortened, rewritten or lost on its way to the Storyteller.

## Not required

- A setup wizard, a generated preview the participant must approve, or a separate Start after the first passage is ready.
- Rebuilding a prepared experience piece by piece.
