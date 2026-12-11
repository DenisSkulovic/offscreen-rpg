# Profiles and settings

**Type:** Storyteller specification. **Owns:** Storyteller profiles and their lifecycle, how a profile combines with a story's direction, how freely the Storyteller may invent, and what a participant may adjust during a story. **Does not own:** how a story's configuration is composed and what stays fixed ([configuration](../story/configuration.md)), what the Storyteller may decide ([role and authority](role-and-authority.md)), the participant's personal preferences ([settings](../experience/settings.md)), or spending limits ([charges and spending](../policies/charges-and-spending.md)).

## Purpose

A profile is the Storyteller's creative identity: its voice, taste and habits as a writer. A participant chooses one for a story and may switch it later, as one may switch the storyteller in a game. This document states what a profile is, how it combines with the story's own direction, and what a participant can change once the story is under way.

## Required behavior

### Profiles

- A profile has a name, a description, creative instructions in words, selected writing skills ([library and workbench](library-and-workbench.md)) and an optional portrait `(not built)`. It exists independently of any story.
- **Built-in** profiles are published by the team and are read-only to everyone else. **Custom** profiles belong to the accounts that own them.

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

> **Needs clarification:** what happens to profiles, their copies and their history on account closure, takedown or legal erasure. Until decided, nothing deletes a profile.

### A profile and a story's direction

- The profile supplies the Storyteller's voice, taste, rhythm and default initiative. The story's direction ([configuration](../story/configuration.md)) says what this story should be. Where they differ, the direction wins: a story that asks for no grand narrative gets none, whatever the profile's habit.
- What the story has established, and what an enabled rules family settles, outrank both.
- Tone, themes, rhythm, initiative and how surprising developments are, are expressed in words, in the profile's instructions and the story's direction. They are not separate settings. The Storyteller keeps them distinct as qualities: how often something unusual happens is not how severe it is, and initiative is neither ([creative behavior](creative-behavior.md)).

### Invention

- How freely the Storyteller may establish new material is a permission of the story, separate from its profile, tone or model. It covers five domains: characters and other beings; places and routes; groups and institutions; world elements such as species, artifacts, technology and magic; and history and cosmology.
- In each domain the permission is one of:
  - **Reference only:** use what the story's material and passages already provide; immediate sensory texture may be added, but no new reusable subject or world fact.
  - **Compatible additions:** minor, local additions that fit the material, such as a passing traveller or a roadside camp, without answering open questions about the world or redefining it.
  - **Broad invention:** substantial new material compatible with what the story has established.
- A prepared experience declares the most it permits in each domain. A story may be stricter, never broader. A story begun from a Story Prompt takes its invention permission from its direction; where the direction says nothing, the Storyteller may invent broadly.
- Something that falls into several domains must satisfy the permission of each.
- No permission lets the Storyteller contradict what is established or present what it remembers of an existing work as the story's own material ([role and authority](role-and-authority.md)).

### Adjusting a story

- During a story, a participant can:
  - switch to another profile, or adopt a newer revision of the current one;
  - give the Storyteller a note of guidance, such as "more adventure for a while" or "back to quiet life", which shapes later passages without rewriting the Story Prompt.
- A prepared experience can declare which of these adjustments it allows. The participant sees that before beginning.
- An adjustment governs the passages written after it ([configuration](../story/configuration.md#changing-the-configuration)). It never undoes what the story established: a quieter profile does not end a war already under way, and a comic one does not turn a debt into a joke.

## Invariants

- **A profile grants nothing.** A profile's text, portrait or skills, and a participant's guidance note, shape writing only. They never grant authority, access, tools or spending.
- **A story's profile never changes by itself.** Only an explicit adjustment changes which profile and revision a story uses.
- **Invention never rewrites the story.** Changing an invention permission governs what may be established from then on, never what already is.

## Not required

- A panel of sliders, or a single "creativity" or "eagerness" control.
- Tags with their own meanings, or settings for activity emphasis, pace or unattended risk: settings of that kind belonged to real-time life, a backlog idea (`work/backlog/real-time-life/`).
- Ratings, a marketplace, notifications about profiles, real-time co-editing or remotely linked images.
- Limits on models and spending: [charges and spending](../policies/charges-and-spending.md).
