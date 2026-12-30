# Stories home

**Type:** experience specification. **Owns:** where a signed-in participant chooses which story to return to: the home view, their list of stories, drafts, and stories without a first passage yet. **Does not own:** beginning a story ([story creation](story-creation.md)), reading a story ([reading and choosing](reading-and-choosing.md)), or returning after a break inside a story ([journal and return](journal-and-return.md)).

## Purpose

Opening Storyhand should feel like returning to a story ([vision](../foundations/vision.md#the-experience-is-a-story-not-a-console)). The stories home gets a participant back into the right story, or into a new one, with one obvious next step.

## Required behavior

### Home

- Home offers one dominant, honest next action:
  - **Continue** when the participant has exactly one story, it has its first passage and it has not ended;
  - **Read it** when their only story has ended; `(not built)`
  - how that story stands, and the way to it, when the only story has no first passage yet;
  - **My stories** when they have several;
  - **Resume the draft** or **Begin a story** when they have no story yet, depending on whether a draft exists.
- Home never enters a story by itself, and never claims to know which story was played last unless that is actually recorded.

### My stories

- My stories lists the participant's stories by title, with the Storyteller profile that writes each where it has a name, and an explicit **Open** for each, or **Read** for one that has ended `(not built)`.
- A story's name is the first words of its Story Prompt. A participant who administers the story can change it in My stories at any time. A name they chose stays, also when the Story Prompt is changed before the story begins; a name equal to those first words, or `Untitled story`, counts as not chosen. `Untitled story` stands where no words are left to name a story. A story from before stories were named keeps it until it is renamed or its Story Prompt changes.
- Drafts, stories that are being set up or wait for their first passage, stories still being started, playable stories and ended ones are shown as distinct things:

| State         | Meaning                                                                                                                                            |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draft         | An unfinished Story Prompt, kept for convenience. No passage has been written.                                                    |
| Being set up  | The setup is being written or has failed, or what became of it is not yet known. No passage has been written.                       |
| Set up        | The setup is ready, and the story waits for the participant to ask for the first passage.                                            |
| Being started | The first passage has been requested and is being written, or whether it was written is not yet known. It is neither a draft nor a playable story. |
| Playable      | The first passage has been published, and the story has not ended.                                                                                 |
| Ended         | The story has concluded. It can be opened and read, not continued.                                                                                 |

- A participant can recognize a story by its premise, its current situation, whether it is waiting on them and when they last took part. `(not built)`

### States

- **Loading, error or a partial list** is shown as such. It never proves that the participant has no stories or no drafts, and it never leads them into creating a story as if they had none.
- **Empty** is shown only when the participant verifiably has neither stories nor drafts, and it leads to beginning a story.

## Invariants

- **Opening is navigation.** Opening, listing or browsing stories never continues a story, starts a story or spends anything.
- **No invented rows.** The list never shows a story, draft or story being started that does not exist.

## Not required

- Internal concepts as places a participant visits: no views of runs, tasks, presets or the Storyteller's workspace.
- A table of status codes.
