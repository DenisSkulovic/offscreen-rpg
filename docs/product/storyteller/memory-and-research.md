# Memory and research

**Type:** Storyteller specification. **Owns:** how the Storyteller researches before it writes, how it tells what is true now from what is history, how it records what the story comes to depend on, and what holds across forks. **Does not own:** what the Library and workspace are ([library and workbench](library-and-workbench.md)), what a story treats as established ([continuity and history](../story/continuity-and-history.md)), what characters know ([knowledge and perspective](../story/knowledge-and-perspective.md)), or what research may cost ([charges and spending](../policies/charges-and-spending.md)).

## Purpose

The Storyteller stays true to a long story by working from the story's own durable sources, as an author works from manuscripts and notes, not from a remembered conversation ([vision](../foundations/vision.md#the-storyteller-is-an-investigative-author)). This document states how it finds what it needs and what its findings may be trusted for.

## Required behavior

### Working from the story's sources

- The Storyteller writes each passage from the story's Library ([library and workbench](library-and-workbench.md)). Nothing that exists only in a model's conversation counts as part of the story, and a story continues correctly after any restart.
- It begins from a small orientation and investigates as the passage needs: it browses and searches the Library, reads exact sources, compares versions and consults the history. It may hand a separable question, such as reconciling an old promise or checking a draft for continuity, to a research assistant, which returns evidence and drafts, never canon; the Storyteller decides what to keep.
- How much to research is the Storyteller's choice. A simple continuation may need almost none; a callback across a long history may need a deep look.
- It never pours the whole Library into a passage's work.

### Current truth and history

- The Storyteller works from what is true now. When a fact has changed, it uses the current version; earlier versions stay readable as history, not as competing facts.
- Exact matters, such as what a character holds or how a roll came out, come from the story's exact record, never from a summary or a recollection.
- A search result is a lead, not a fact. A paraphrase or a similar name is not a remembered fact, and finding nothing does not prove the story holds nothing.
- When its sources do not support a recollection, the Storyteller does not invent one.

### Recording what the story depends on

- When a person, place, thing or piece of lore becomes something the story keeps track of ([worlds and entities](../story/worlds-and-entities.md)), the Storyteller records it in the same publication as the passage that made it matter. A record describes; it does not by itself give anyone abilities, possessions or a will of their own.
- The material the Storyteller is working with stays at hand across successive passages, so a story that spends five passages in the same tavern does not rediscover the tavern each time. A name appearing in prose does not by itself put a record at hand.
- A record keeps its identity: a renamed record is the same record, and a removed one is gone, never replaced by one with a similar name.

### Forks

- In a fork, the Storyteller knows only what was established up to the fork's starting passage. Nothing established later in the story it came from, or in another fork, reaches it ([continuity and history](../story/continuity-and-history.md#forks)).
- Stories begun from the same prepared experience share its material, not each other's developments.

### Exploration is not recall

- When a passage merits it, the Storyteller may explore for new connections: an echo of an earlier scene, a contrast, a dormant thread, a consequence. What it finds this way is a proposal, never something history already established.
- Exploration is optional. Without it, a passage is still grounded in the story's sources. A story that asks for no grand narrative never acquires a secret arc because exploration found a tempting one.

## Invariants

- **Sources, not conversation.** What the Storyteller relies on is in the story's Library or record, never only in a model's memory.
- **Leads are not facts.** Search results, summaries, paraphrases and the Storyteller's own explorations never become established by being found.
- **Nothing crosses a fork.** No fact, record or private note passes between a story and its forks after they part.
- **Better research, same truth.** A stronger model or a deeper investigation may find more, but never a different or more favorable truth, and never treats what a model remembers of an existing work as the story's material.

## Not required

- A fixed number of research steps, model calls or assistants per passage, or a standing assistant for each character.
- Storing the Storyteller's private reasoning.
- Search that understands meaning rather than words, and how search works at all: the system requirements.
- What research may cost: [charges and spending](../policies/charges-and-spending.md).
