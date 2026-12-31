# Story creation

**Type:** experience specification. **Owns:** the screens and states for beginning a story, from writing a Story Prompt, through the setup, to opening the first passage. **Does not own:** what a story's configuration is, what its two stages are and what holds in each ([configuration](../story/configuration.md)), what a participant may adjust later ([profiles and settings](../storyteller/profiles-and-settings.md)), or what beginning a story may cost ([charges and spending](../policies/charges-and-spending.md)).

## Purpose

Beginning a story should ask little: play something ready-made, or say in your own words what you want. The participant then sees what the Storyteller made of it before the first passage is written. This document states what they see and do on the way there.

## Required behavior

### Beginning

- Beginning a story needs one thing: a **Story Prompt**, from one word to several pages. A starter can fill it with a ready-made prompt, which the participant then edits freely ([configuration](../story/configuration.md#beginning-a-story)).
- Beginning never asks for a title, a character, a profession, a rules family, a Storyteller profile, a mode, a review or creative settings before the first passage. A participant who wants to choose a Storyteller profile or attach library collections can do so, but never has to.
- Starters and Storyteller profiles are each chosen in a window over the form, which lets the participant read about one before choosing it. Opening the window, looking around and closing it change nothing.
- The form holds one text, the Story Prompt. The Storyteller's instructions are read and edited in the Storyteller window, and the form says when they were edited.
- Library collections are attached and detached in a window over the form, each at once.
- In that window the participant can look inside a collection before attaching it: see which documents it holds and read any of them. Looking attaches nothing.
- Choosing a starter replaces the text in the field. When that would replace the participant's own words, or an edited storyteller prompt, the window says so before they choose.
- The screens call these **starters**. `(not built)`
- The window says which starters have a prepared setup, and lets its documents be read before choosing. `(not built)`
- The form says when it holds a starter's setup, and lets the participant remove it. The setup stays when they change the Story Prompt. `(not built)`
- A starter whose Storyteller is out of use is shown and says why it cannot be chosen. A starter without a Storyteller leaves the chosen one. `(not built)`
- When a starter's setup is no longer offered at the moment of starting, the screen says so, reads the starters again and keeps everything typed and chosen. `(not built)`
- The form always shows which Storyteller will write the story and which collections are attached, and an attached collection can be removed there.
- The Story Prompt field accepts at least 24,000 characters ([configuration](../story/configuration.md#bounds)) and keeps the text exactly as typed.

### Drafts

- A participant can leave an unfinished Story Prompt and return to it later as a draft. A draft is a convenience, never a required step.

### Starting

- Submitting the Story Prompt starts the setup of the story once ([setup and first passage](../story/configuration.md#setup-and-first-passage)). The participant sees whether it is queued, being written, uncertain or failed.
- With a starter's prepared setup, starting leads straight to [the setup is ready](#the-setup-is-ready). The allowance and a pause of writing do not hold such a start back; they apply to the first passage. `(not built)`
- When the first passage is published, the participant sees an explicit **Open** for it. Opening is navigation, not a second confirmation.
- After a reload or a lost response, the screen shows the state of that same start. It never starts the story again by itself: there is one story and one charge, however the connection behaved.
- When the outcome is uncertain, the participant can check it again, or send that same start again, which can start it only once. Finding no record of it is not proof that it never happened: it may still arrive. Losing track of a start on this device is not proof either.
- When the setup or the first passage fails, the participant sees which of them failed and can try that one again ([options and choices](../story/options-and-choices.md#continuing-a-story)). The Story Prompt is kept.

### The setup is ready

- The page says that the setup is ready and that nothing goes on by itself. **Write the first passage** is its main action.
- The participant can open and read every document of the setup there. Reading is offered, never demanded.
- The participant can change the Story Prompt there. `(not built)`
- The participant can ask for another setup there. The page says that another setup uses the allowance and takes the place of this one.
- After a change of the Story Prompt, the page says that the setup was written for the earlier one, and offers three ways on: `(not built)`
  - **Keep this setup**
  - **Write a new setup**, which says that it uses the allowance
  - **Undo my change**
- Until one of them is chosen, **Write the first passage** cannot be pressed, and the reason stands beside it. While another setup is being written it cannot be pressed either. `(not built)`
- After a reload, or days later, the page shows the same state, with the same changes and the same open decision. `(not built)`

### Accessibility

- Creation forms are fully usable by keyboard and screen reader, and long Story Prompts stay readable and editable at narrow widths and with enlarged text.

## Invariants

- **One start, one story.** No click, retry, reload or lost response creates a second story or a second charge for the same start. The same holds for each request for a setup and for the first passage.
- **The prompts are kept.** A Story Prompt or an edited storyteller prompt is never shortened, rewritten or lost on its way to the Storyteller.

## Not required

- A setup wizard with steps and questions, or a separate Start after the first passage is ready.
- Editing the documents of the setup. The participant changes the Story Prompt and asks for another setup.
- Creative settings of any kind: what the participant wants, including how freely the Storyteller invents, is said in words ([a profile and a story's direction](../storyteller/profiles-and-settings.md#a-profile-and-a-storys-direction)).
