# Profiles and settings

**Type:** Storyteller specification. **Owns:** Storyteller profiles and their lifecycle, how a profile combines with a story's direction, and what a participant may adjust during a story. **Does not own:** how a story's configuration is composed and what stays fixed ([configuration](../story/configuration.md)), what the Storyteller may decide ([role and authority](role-and-authority.md)), the participant's personal preferences ([settings](../experience/settings.md)), or spending limits ([charges and spending](../policies/charges-and-spending.md)).

## Purpose

A profile is the Storyteller's creative identity: its voice, taste and habits as a writer. A participant chooses one for a story and may switch it later, as one may switch the storyteller in a game. This document states what a profile is, how it combines with the story's own direction, and what a participant can change once the story is under way.

## Required behavior

### Profiles

- A profile has a name, a description, creative instructions in words, optional writing skills ([library and workbench](library-and-workbench.md#writing-skills-and-research-assistants)) `(not built)` and an optional portrait `(not built)`. It exists independently of any story.
- **Built-in** profiles are published by the team and are read-only to everyone else. **Custom** profiles belong to the accounts that own them.

Custom profiles have no screens yet: of the journeys below, only those of built-in profiles can be used. `(not built)`

| Journey             | Expected result                                                                                                                                                                                                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browse              | Built-ins, my profiles, profiles shared with me and public profiles. Private profiles, and counts of them, are never revealed to someone who cannot read them.                                                                                                                                                               |
| Create              | A new private profile. Its creator is its first owner, and its content is its first revision.                                                                                                                                                                                                                                |
| Edit                | A save submits the whole profile as the editor sees it. If someone else saved in between, the save is refused and the editor reloads; there is no last-writer-wins. Every accepted save is a new revision; saving unchanged content creates none.                                                                            |
| History and restore | Collaborators can read every retained revision. Restoring an old revision adds it as a new revision; history is never rewritten.                                                                                                                                                                                             |
| Collaborate         | Owners name other accounts as owner, editor or reader, change their roles or remove them. There may be several owners, but the last owner cannot leave or be demoted.                                                                                                                                                        |
| Make public         | An owner turns on read-only public access while looking at the current revision. If a newer revision was saved meanwhile, the change is refused, so an unseen edit is never published by accident. Public readers see only the current revision, never history. Turning public access off stops new public reads and copies. |
| Copy                | Anyone who can read a profile can copy a revision they can see into a new private profile of their own. The copy is independent: later changes to the original never affect it. Retrying the same copy returns the same copy.                                                                                                |
| Select for a story  | A participant selects a built-in or a custom profile they own. To use someone else's profile, they copy it first. The story keeps the exact revision selected.                                                                                                                                                               |
| Archive             | An owner archives a profile reversibly. It leaves lists, public reads, copying, editing and new selection; its owners can restore it with its revisions, collaborators and public setting intact.                                                                                                                            |
| Built-in update     | The team publishes a reviewed release as a new revision of the same built-in.                                                                                                                                                                                                                                                |

- **Sharing discloses history.** Naming a collaborator gives them every retained revision; naming an owner also gives full administration. The product says so before sharing. To share only the current content, a participant copies the profile and shares the copy.
- **Stories keep what they selected.** Later edits, archiving or sharing changes to a profile never change the revision a story uses. Adopting a newer revision is an explicit adjustment (below); there is no silent update.
- **Default.** A story begun without a choice uses the current revision of the built-in `novelist`. If it is unavailable, no other profile is substituted.

What happens to a profile when an account is deleted, or when [the law or safety](../policies/privacy-and-data.md#invariants) requires it to go, is decided in [privacy and data](../policies/privacy-and-data.md#when-an-account-is-deleted). `(not built)`

### A profile and a story's direction

- **The Storyteller is its instructions, and the story is its Story Prompt.** Those two texts are everything that shapes the writing, and both reach the Storyteller word for word. No hidden setting, tag, permission or default stands beside them, and nothing else may be added unless the participant can see it.
- The profile's instructions supply the Storyteller's voice, taste, rhythm and default initiative. The story's direction ([configuration](../story/configuration.md)) says what this story should be. Where they differ, the direction wins: a story that asks for no grand narrative gets none, whatever the profile's habit.
- **Editing for one story.** Choosing a profile for a story offers its instructions as that story's **storyteller prompt**, which the participant may rewrite freely before the story begins. A profile only fills the text; it never fixes it. An edited text belongs to that story alone: it changes no profile and no other story, and the story keeps exactly the text it was begun with.
- What the story has established, and what an enabled rules family settles, outrank both.
- Tone, themes, rhythm, initiative, how surprising developments are and how freely the Storyteller invents are expressed in words, in the profile's instructions and the story's direction. They are not separate settings. The Storyteller keeps them distinct as qualities: how often something unusual happens is not how severe it is, and initiative is neither ([creative behavior](creative-behavior.md)).

### Adjusting a story

- During a story, a participant can:
  - switch to another profile, or adopt a newer revision of the current one;
  - give the Storyteller a note of guidance, such as "more adventure for a while" or "back to quiet life", which shapes later passages without rewriting the Story Prompt.
- An adjustment governs the passages written after it ([configuration](../story/configuration.md#changing-the-configuration)). It never undoes what the story established: a quieter profile does not end a war already under way, and a comic one does not turn a debt into a joke.

## Invariants

- **A profile grants nothing.** A profile's text, portrait or skills, and a participant's guidance note, shape writing only. They never grant authority, access, tools or spending.
- **A story's profile never changes by itself.** Only an explicit adjustment changes which profile and revision a story uses.
- **Nothing hidden shapes the writing.** A participant can read everything creative the Storyteller is given beside the story itself, the Storyteller's instructions included.

## Not required

- A panel of sliders, or a single "creativity" or "eagerness" control.
- Tags with their own meanings, or settings for activity emphasis, pace or unattended risk: settings of that kind belonged to real-time life, an idea for later ([issue 168](https://github.com/DenisSkulovic/offscreen-rpg/issues/168)).
- Ratings, a marketplace, notifications about profiles, real-time co-editing or remotely linked images.
- Limits on models and spending: [charges and spending](../policies/charges-and-spending.md).
