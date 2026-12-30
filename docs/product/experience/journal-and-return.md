# Journal and return

**Type:** experience specification. **Owns:** coming back to a story after a break, reading a story's history in the journal, and starting a fork from it. **Does not own:** what history is and what a fork inherits ([continuity and history](../story/continuity-and-history.md)), the current passage ([reading and choosing](reading-and-choosing.md)), or operators' investigation of a story ([operator investigation](operator-investigation.md)).

## Purpose

A participant may come back after a week, or after a hundred passages. They need to catch up quickly and to revisit what was written exactly as it was written.

## Required behavior

### Returning after a break

- A returning participant sees where the story stands now, with a focused recap of how it got there, and the current options clearly.
- A recap never delays options that are already available. If the recap is still being prepared, the participant can read and choose without it, and the recap says what stretch it covers.
- A recap explains; the original passages remain the story's record.
- Opening the list of stories marks nothing as read.

### The journal

- The journal is a separate, read-only view of the story's history: its published passages, newest first, each openable in its exact original text.
- From the journal, the participant can return to the current passage in one step, and their place in the journal is kept while they move between the two.
- A passage opened in the journal is shown with what it was published with ([continuity and history](../story/continuity-and-history.md#history)), never with the story's current styling or state.
- That includes the look of its scene and of its options, which still cannot be chosen ([presentation](reading-and-choosing.md#presentation)). (not built)
- The journal says how many illustrations a passage has. They are seen on the page of the passage. (not built)
- The journal, and the page of the passage, say of the passage that ended the story that the story ended there. `(not built)`
- The journal never offers an old passage's options as choices.
- The journal is honest about its reach. Where it can only load older passages step by step, it offers that, and it never presents a link it cannot follow or an index it does not have.
- A preview drawn from a passage's text is shown as a preview.

### Reading a long story

- A long story stays pleasant to revisit: a shorter overview over a detailed chronology, not hundreds of equally prominent entries. Quiet developments, relationships and ordinary stretches can matter as much as danger; significance is not measured in violence or surprise. `(not built)`
- A participant can search the history and follow links from people, places and threads to the passages about them. `(not built)`
- A generated summary never replaces the original passages, and nothing is dropped from history because it once seemed unimportant.

### Forks

- From a passage in the journal, the participant can start a fork as an explicit action ([continuity and history](../story/continuity-and-history.md#forks)). When the fork is ready, they see an explicit link to open it. `(not built)`
- Where a fork cannot be started from a passage, the participant is told so; nothing is started.

## Invariants

- **Reading history changes nothing.** Opening the journal, loading older passages and returning to the current passage never continue the story, write anything or spend anything.
- **Originals stay original.** The journal shows each passage exactly as published.

## Not required

- Chapters, or any division of history the story did not make.
- A replay of the story as it unfolded: a possible later feature, not part of the product yet.
