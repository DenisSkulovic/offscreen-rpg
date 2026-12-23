# Story creation

**Type:** experience specification. **Owns:** the screens and states for beginning a story, from writing a Story Prompt to opening the first passage. **Does not own:** what a story's configuration is and what holds when it begins ([configuration](../story/configuration.md)), what a participant may adjust later ([profiles and settings](../storyteller/profiles-and-settings.md)), or what beginning a story may cost ([charges and spending](../policies/charges-and-spending.md)).

## Purpose

Beginning a story should take one step: play something ready-made, or say in your own words what you want. This document states what the participant sees and does on the way to the first passage.

## Required behavior

### Beginning

- Beginning a story needs one thing: a **Story Prompt**, from one word to several pages. A story preset can fill it with a ready-made prompt, which the participant then edits freely ([configuration](../story/configuration.md#beginning-a-story)).
- Beginning never asks for a title, a character, a profession, a rules family, a Storyteller profile, a mode, a review or creative settings before the first passage. A participant who wants to choose a Storyteller profile or attach library collections can do so, but never has to.
- Story presets and Storyteller profiles are each chosen in a window over the form, which lets the participant read about one before choosing it. Opening the window, looking around and closing it change nothing.
- The form holds one text, the Story Prompt. The Storyteller's instructions are read and edited in the Storyteller window, and the form says when they were edited.
- Library collections are attached and detached in a window over the form, each at once.
- In that window the participant can look inside a collection before attaching it: see which documents it holds and read any of them. Looking attaches nothing. `(not built)`
- Choosing a preset replaces the text in the field. When that would replace the participant's own words, the window says so before they choose.
- The form always shows which Storyteller will write the story and which collections are attached, and an attached collection can be removed there.
- The Story Prompt field accepts at least 24,000 characters ([configuration](../story/configuration.md#bounds)) and keeps the text exactly as typed.

### Drafts

- A participant can leave an unfinished Story Prompt and return to it later as a draft. A draft is a convenience, never a required step.

### Starting

- Submitting the Story Prompt starts the story once. The participant sees whether it is queued, being written, uncertain or failed.
- When the first passage is published, the participant sees an explicit **Open** for it. Opening is navigation, not a second confirmation.
- After a reload or a lost response, the screen shows the state of that same start. It never starts the story again by itself: there is one story and one charge, however the connection behaved.
- When the outcome is uncertain, the participant can check it again, or send that same start again, which can start it only once. Finding no record of it is not proof that it never happened: it may still arrive. Losing track of a start on this device is not proof either.
- When the first passage fails, the participant sees that it failed and can try again ([options and choices](../story/options-and-choices.md#continuing-a-story)). The Story Prompt is kept.

### Accessibility

- Creation forms are fully usable by keyboard and screen reader, and long Story Prompts stay readable and editable at narrow widths and with enlarged text.

## Invariants

- **One start, one story.** No click, retry, reload or lost response creates a second story or a second charge for the same start.
- **The prompts are kept.** A Story Prompt or an edited storyteller prompt is never shortened, rewritten or lost on its way to the Storyteller.

## Not required

- A setup wizard, a generated preview the participant must approve, or a separate Start after the first passage is ready.
- Creative settings of any kind: what the participant wants, including how freely the Storyteller invents, is said in words ([a profile and a story's direction](../storyteller/profiles-and-settings.md#a-profile-and-a-storys-direction)).
