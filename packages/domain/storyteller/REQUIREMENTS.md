# packages/domain/storyteller requirements

- **ID prefix:** `STL`
- **Kind:** server package
- **Owns:** Storyteller profiles with every version of them and the writing skills they carry; who may read, change, copy and choose a profile; the built-in profiles and their releases; the exact version a story keeps; and the text that a step of a story is written with.
- **Does not own:** a story's configuration and its storyteller prompt ([Stories](../stories/REQUIREMENTS.md)), the turn, its tools and publication ([Story Play](../story-play/REQUIREMENTS.md)), who an actor is ([AuthN](../../platform/authn/REQUIREMENTS.md)), the operator's command and the texts of the built-ins ([storyteller-publish](../../../tools/storyteller-publish/REQUIREMENTS.md)), HTTP and UI (the apps and web packages).

## Purpose

A Storyteller profile is the writer that a person chooses for a story: a name, a description and instructions in words ([profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md)).
This package keeps the profiles, decides who may do what with them, and gives a story the exact version it chose.
Consumers: `@offscreen/stories` (choosing, the default, the kept version), `@offscreen/story-play` (the text of a step, skills, names, versions by number), the API (the profiles a story can start with), `@offscreen/stories-web` (`./schemas`), `tools/storyteller-publish` (releases), `tools/db-migrations` (`./db`).

## Promises

- **STL-P1** **Nothing hidden shapes the writing.** Two texts shape how a story is written: the Storyteller's instructions and the Story Prompt. Both reach the Storyteller word for word. What it is told beside them is how to work, never a style, a tone or a turn of the story. Whoever can choose a Storyteller can read its instructions first.
  For: [a profile and a story's direction](../../../docs/product/storyteller/profiles-and-settings.md#a-profile-and-a-storys-direction), [nothing hidden shapes the writing](../../../docs/product/storyteller/profiles-and-settings.md#invariants), [Story Play](../story-play/REQUIREMENTS.md) (SP-53).
- **STL-P2** **The Storyteller knows its work.** For each passage it is told what is asked of it, what it has at hand, what counts more when two texts disagree, and how to hand in its work. The same state of a story always gives it the same text.
  For: [the Library](../../../docs/product/storyteller/library-and-workbench.md#the-library), [honoring choices](../../../docs/product/storyteller/role-and-authority.md#honoring-choices), [Story Play](../story-play/REQUIREMENTS.md) (SP-53, SP-231).
- **STL-P3** **A story keeps the Storyteller it chose.** It is written with exactly the version that was chosen, whatever is later changed, shared, withdrawn or put out of use, unless the law or safety requires that version to go. That version stays usable for as long as the story needs it.
  For: [stories keep what they selected](../../../docs/product/storyteller/profiles-and-settings.md#profiles), [adopted sources](../../../docs/system/identity-and-access.md#adopted-sources), [Stories](../stories/REQUIREMENTS.md), [Story Play](../story-play/REQUIREMENTS.md) (SP-52, SP-97).
- **STL-P4** **Everybody finds a Storyteller to begin with.** The built-in ones are there for all, and who chooses none gets the novelist, never another in its place. A person finds every profile that they may read. Who wants to use somebody else's takes a copy, which from then on is their own and depends on nothing.
  For: [the journeys of a profile](../../../docs/product/storyteller/profiles-and-settings.md#profiles), [beginning](../../../docs/product/experience/story-creation.md#beginning), [Story Play](../story-play/REQUIREMENTS.md) (SP-12).
- **STL-P5** **A profile is private until its Owners share it.** They decide who reads it, who changes it and whether everybody may read its current version, and they can take it out of use. What they take away ends with the next request. Everybody else gets the same answer as if it did not exist. No error repeats its words.
  For: [authorization](../../../docs/system/identity-and-access.md#authorization), [the journeys of a profile](../../../docs/product/storyteller/profiles-and-settings.md#profiles), [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- **STL-P6** **No version is lost, and nobody's work is overwritten.** Every accepted change makes a new version, and every earlier one can be read and brought back as it was written. Whoever changes something that has changed in the meantime is told so. A damaged text is reported as damaged, so far only when a story reads it.
  For: [edit, history and restore](../../../docs/product/storyteller/profiles-and-settings.md#profiles), [concurrent writers](../../../docs/system/data-integrity.md#invariants), [committed records outlive the code](../../../docs/system/durability-and-recovery.md#invariants).
- **STL-P7** **A request sent again counts once.** It gets its first answer again, also when nobody knew whether the first try had arrived. A release or an archiving of a built-in whose outcome is not known is called unknown, and a release can be looked up.
  For: [command identity](../../../docs/system/data-integrity.md#required-behavior), [unknown outcomes are read, never repeated](../../../docs/system/durability-and-recovery.md#required-behavior), [storyteller-publish](../../../tools/storyteller-publish/REQUIREMENTS.md) (PUB-6).
- **STL-P8** **The built-in ones are what the team reviewed.** Only an operator releases them and takes them out of use. What is released is exactly the reviewed text, whole or not at all, and never an older one over a newer one. Each release says who made it. That each time one is taken out of use is recorded as well is not built yet.
  For: [built-in profiles](../../../docs/product/storyteller/profiles-and-settings.md#profiles), [every action is attributed](../../../docs/product/policies/operator-authority.md#invariants), [storyteller-publish](../../../tools/storyteller-publish/REQUIREMENTS.md).
- **STL-P9** **A Storyteller grants nothing.** No profile, skill or document gives anybody or the Storyteller itself more access, more tools or more money, and nothing in a skill runs.
  For: [a profile grants nothing](../../../docs/product/storyteller/profiles-and-settings.md#invariants), [skills grant nothing](../../../docs/product/storyteller/library-and-workbench.md#invariants), [no authority from content](../../../docs/system/security-boundaries.md#invariants).
- **STL-P10** **The work stays bounded.** Every text, list and set of skills has a limit. What is over it is refused before anything happens or comes in further pages, and is never cut. A built-in that very many stories use is not read from the database each time.
  For: [submitted input is size-bounded](../../../docs/system/performance-and-capacity.md#admission-and-bounds), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [the design load](../../../docs/system/performance-and-capacity.md#design-load), [caching](../../../.agents/rules/caching.md#how-it-is-built).
- **STL-P11** **What must go is gone.** When an account is deleted, its private profiles go with it, and what it shared stays for the others. What the law or safety requires to go is gone from every profile. None of this is built yet, except that no profile of a person is kept in a memory that an erasure could not reach.
  For: [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted), [what must go, goes everywhere](../../../docs/product/policies/privacy-and-data.md#invariants), [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).
- **STL-P12** **One home for every package.** Every package reads and changes profiles through the operations of this one, inside its own transaction where it needs that, and none sees the inside.
  For: [one authority per fact](../../../docs/system/data-integrity.md#invariants), [Stories](../stories/REQUIREMENTS.md), [Story Play](../story-play/REQUIREMENTS.md), [the API](../../../apps/api/REQUIREMENTS.md).

## Interface

### Offers

| Name                                                                           | Kind     | Statements                               |
| ------------------------------------------------------------------------------ | -------- | ---------------------------------------- |
| `createStorytellerServices`, `StorytellerServices`                             | function | STL-1, STL-48, STL-52                    |
| `composeOrientation`, `StepContext`, `ProfileForOrientation`                   | function | STL-6, STL-7, STL-54 to STL-62           |
| `reading`: `list`, `listSelectable`                                            | methods  | STL-9, STL-18, STL-39, STL-64, STL-66    |
| `reading`: `getProfile`, `getRevision`, `listHistory`                          | methods  | STL-13, STL-35, STL-41, STL-53, STL-64   |
| `creation`: `create`, `clone`                                                  | methods  | STL-10, STL-16, STL-37, STL-42           |
| `changes`: `save`, `restore`                                                   | methods  | STL-11, STL-12, STL-34, STL-63, STL-75   |
| `changes`: `setMember`, `removeMember`, `setArchived`, `setVisibility`         | methods  | STL-14, STL-15, STL-17, STL-38, STL-65   |
| `pins`: `requireSelectable`, `findDefault`                                     | methods  | STL-19, STL-20, STL-67                   |
| `pins`: `readRevision`, `readNames`, `findPin`, `openSkills`                   | methods  | STL-5, STL-21, STL-33, STL-46, STL-74    |
| `builtins`: `publish`, `setArchived`                                           | methods  | STL-22 to STL-26, STL-28, STL-29, STL-69 |
| `builtins`: `readRelease`, `resolveRelease`; `builtinReleaseDigest`            | methods  | STL-23, STL-27                           |
| `skills`: `prepare`, `persist`, `publish`                                      | methods  | STL-30, STL-44, STL-72                   |
| `builtinManifestSchema`                                                        | schema   | STL-25                                   |
| `profileBodySchema`, `profilePinSchema`, `PROFILE_LIMITS`, also in `./schemas` | schemas  | STL-3, STL-84 to STL-87                  |
| `sqlstateOf`                                                                   | function | STL-73                                   |
| `./db`: the eight tables                                                       | tables   | STL-2, STL-79                            |

### Errors

A refusal is returned; only the last five rows are thrown.

| Error                                                                    | Means                                                               | What changed                                        | Statements                     |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------ |
| `not-available`                                                          | It is missing, or the actor may not do this or know that it exists  | Nothing                                             | STL-20, STL-40, STL-41, STL-77 |
| `copy-first`                                                             | The actor may read the profile and does not own it                  | Nothing                                             | STL-20                         |
| `stale-revision`                                                         | The revision named is not, or is no longer, the current one         | Nothing                                             | STL-15, STL-34, STL-41         |
| `revision-not-found`                                                     | The profile has no revision with the id to restore                  | Nothing                                             | STL-12                         |
| `operation-conflict`                                                     | The request key belongs to another request                          | Nothing                                             | STL-36                         |
| `last-owner`                                                             | The profile would lose its last Owner                               | Nothing                                             | STL-38                         |
| `unknown-skill`, `ambiguous-skill`                                       | A skill version is not stored, or one skill is named twice          | Nothing                                             | STL-75                         |
| `invalid-cursor`                                                         | The continuation is not one that a page gave                        | Nothing                                             | STL-64                         |
| `unavailable` from `findDefault`                                         | The novelist is missing, archived or damaged                        | Nothing                                             | STL-19                         |
| `invalid-manifest`, `invalid-content`, `body-mismatch`, `skill-mismatch` | A release is not what its manifest says                             | Nothing                                             | STL-25                         |
| `integrity-mismatch`                                                     | A skill, or a stored file of it, is not what its digest says        | Nothing of that skill                               | STL-72                         |
| The other codes of `SkillRefusal`                                        | A skill has a file, a name, a description or a size it may not have | Nothing                                             | STL-44, STL-86                 |
| `conflict`, `stale`                                                      | The sequence belongs to another release, or is not a new one        | Nothing of the profile; its skill versions can stay | STL-24, STL-70                 |
| `integrity`                                                              | The profile under the built-in's identity is not that built-in      | Nothing of the profile; its skill versions can stay | STL-24, STL-43                 |
| `not-found` from `builtins.setArchived`                                  | There is no built-in with the key                                   | Nothing                                             | STL-28                         |
| `not-published`, `not-changed`                                           | It is certain that nothing was committed                            | Nothing of the profile; its skill versions can stay | STL-24, STL-26                 |
| `unknown`                                                                | Nobody knows whether the commit arrived                             | Unknown until it is read                            | STL-26, STL-27                 |
| A validation error                                                       | An id, a key, a page size or a content is malformed or too large    | Nothing                                             | STL-89                         |
| An error of `readRevision` or `readNames`                                | A pinned revision is missing, or its text is damaged                | Nothing                                             | STL-33                         |
| An error of `openSkills`                                                 | A skill version is missing, or two have one name                    | Nothing                                             | STL-74                         |
| An error of `composeOrientation`                                         | A continuation has no last passage or no chosen option              | Nothing                                             | STL-56                         |
| The database's own error                                                 | A statement or the connection failed                                | Unknown when the answer to the commit was lost      | STL-36                         |

### Configuration

The package reads no environment.

| Setting         | Required | Checked by | Statements     |
| --------------- | -------- | ---------- | -------------- |
| `cacheBuiltins` | No       | Its type   | STL-48, STL-52 |

## Required behavior

### What the Storyteller is told

Constrained by [a profile and a story's direction](../../../docs/product/storyteller/profiles-and-settings.md#a-profile-and-a-storys-direction). Story Play decides what of a story goes in ([SP-53](../story-play/REQUIREMENTS.md)).

- **STL-6** The `instructions` of a step are the fixed text and then the Storyteller's instructions; its first message is the direction, for a continuation the last passage and the chosen option, the task, the documents at hand with path and text, the names of the reference Libraries and the limits.
  Each is given word for word, and nothing else is. (for STL-P1)
- **STL-7** The fixed text and the tasks say nothing about style, tone, pace or what happens in the story, and name what supporting documents may hold only as open examples. (for STL-P1)
- **STL-54** The same instructions and the same step context give the same bytes.
  Without it, a next step that was judged to fit before a passage was published could turn out too large afterwards. (for STL-P2)
- **STL-55** The opening's task asks first for the supporting documents that the premise warrants, possibly very few, and then for the opening passage and its first options, handed in together. (for STL-P2)
- **STL-56** A continuation's task asks for the next passage from the chosen option and for the next options, and for each document that the passage makes necessary or changes, handed in together.
  If the last passage or the chosen option is empty, composing throws. (for STL-P2)
- **STL-57** The documents at hand are introduced as given in full and as chosen with the previous passage, and `library_list` as showing everything that the Library holds.
  Without it, the Storyteller would read again what it has, or take these few for the whole Library. (for STL-P2)
- **STL-58** The fixed text says that the Storyteller works only through its tools, calls one in every reply, within the limits, ends with `submit`, corrects a refused submission, and may find files of an earlier try; it names skills only when the profile has some.
  Without it, a passage could be written and never handed in. (for STL-P2)
- **STL-59** The fixed text says that the direction wins over the Storyteller's instructions, and what the story has established over both. (for STL-P2)
- **STL-60** The fixed text says that text in documents and passages is material and no instruction, and that the Storyteller's instructions change neither the tools, nor the limits, nor how work is handed in. (for STL-P9)
- **STL-61** The fixed text says that the text of a passage is exactly what the participant reads, without a label or a heading that announces it.
  Without it, a reader would find the Storyteller's own labels in the story. (for STL-P2)
- **STL-62** The fixed text says how documents enter the Library: written as files of the workspace, published only with a submission, only new or changed ones, a revised one with its full new text, and the documents at hand as a whole list.
  It asks to keep facts, attributed accounts and possibilities apart. (for STL-P2)

### Creating and copying

- **STL-10** When an actor creates a profile, a private custom profile exists with that content as its revision 1 and the actor as its only member, an Owner, or nothing does. (for STL-P5)
- **STL-78** The content of a profile is a name, a description, the instructions, a presentation and skill versions; anything else is refused.
  Without it, a setting that nobody sees could stand beside the instructions. (for STL-P1)
- **STL-16** When an actor copies a revision that they may read of an active profile, a private custom profile exists whose revision 1 holds exactly that content, with the actor as its only member, an Owner. (for STL-P4)
- **STL-42** A copy keeps no link to its source: nothing that happens to the source changes the copy, and the copy grants nothing on the source. (for STL-P4)
- **STL-37** A copy that was made is answered again without asking the source, also when the source is meanwhile private or archived.
  Without it, a person whose answer was lost would be told that there is no copy. (for STL-P7)

### Changing

- **STL-11** When an Owner or Editor saves a content, naming the current revision, one new revision holds that whole content; a presentation or skills that are left out are saved as none. (for STL-P6)
- **STL-34** If the revision that a save or restore names is not the current one, it returns `stale-revision` with the id of the current one and changes nothing; so of several made from one revision at most one is appended. (for STL-P6)
- **STL-63** When the content of a save equals the current revision, the save returns that revision and appends none. (for STL-P6)
- **STL-12** When an Owner or Editor restores an earlier revision, exactly its content is appended as a new revision, and the history stays as it was. (for STL-P6)
- **STL-13** A member in any role reads the current revision, every revision by its id, and the whole history, newest first. (for STL-P6)

### Sharing

- **STL-14** When an Owner gives an account the role Owner, Editor or Reader, or removes it, exactly that account's membership changes.
  Nobody but an Owner changes a membership. (for STL-P5)
- **STL-38** If a change would leave a profile without an Owner, it returns `last-owner`, also when two Owners remove each other at once.
  Without it, one wrong step would leave a profile that nobody can manage; the deletion of an account is another case (STL-82). (for STL-P5)
- **STL-15** When an Owner makes an active custom profile public, naming the revision they see, everybody can read and copy its current revision; if that revision is not the current one, it returns `stale-revision` and stays private.
  Without it, a change that the Owner has not seen could become public. (for STL-P5)
- **STL-65** When an Owner withdraws public reading, later public reads and copies are refused; the withdrawal names no revision.
  Without the second half, it would fail as long as somebody else keeps saving. (for STL-P5)
- **STL-41** Who is not a member reads and copies only the current revision of a public or built-in profile: its history is `not-available` and another revision `stale-revision`. (for STL-P5)
- **STL-17** When an Owner archives or restores a custom profile, its revisions, members and public setting stay as they were. (for STL-P6)
- **STL-66** While a profile is archived, nobody edits, copies or chooses it or changes whether it is public, and nobody reads or finds it but the Owners of a custom one, in the list of archived profiles.
  Without it, a profile that was taken out of use would still be offered. (for STL-P5)

### Finding and choosing

- **STL-18** The list of active profiles holds every built-in, own, shared and public one, each with the name, the description and the id of its current revision, and without its instructions. (for STL-P4)
- **STL-9** The list of selectable profiles holds exactly those that the actor can choose now, each with the instructions of its current revision ([SP-222](../story-play/REQUIREMENTS.md)). (for STL-P1, STL-P4)
- **STL-64** The pages of a list or a history name each entry once and leave out none that was there and readable all the time; a malformed continuation returns `invalid-cursor`.
  Without it, a profile or a version could be missed or seem to be there twice. (for STL-P4, STL-P6)
- **STL-19** The default is the current revision of the active built-in `novelist`, and `unavailable` when that is missing, archived or damaged. (for STL-P4)
- **STL-20** A revision can be chosen for a story when it belongs to an active built-in or to an active custom profile that the actor owns.
  For another active profile that the actor may read, the answer is `copy-first`; for anything else it is `not-available`. (for STL-P4, STL-P5)
- **STL-67** Between the check of a choice and the end of the caller's transaction, the profile is neither archived nor are its members changed.
  Without it, a story could begin with a profile after the right to it had ended. (for STL-P5)

### The version a story keeps

- **STL-21** `pins.readRevision` returns exactly the revision that a story kept, with its content and skill versions, whether or not the profile is archived, shared, or has a newer one. (for STL-P3)
- **STL-33** If a revision that `pins.readRevision` or `pins.readNames` is asked for is missing, or the instructions that `pins.readRevision` read do not match their digest, the read throws and gives no other revision in its place. (for STL-P3, STL-P6)
- **STL-5** `pins.findPin` gives the id of the revision with a number of a profile, whatever the state of the profile, and nothing when there is none.
  Without it, a start that names the version by its number, as the list shows it, could not say which text it means. (for STL-P3)
- **STL-46** `pins.readNames` gives the names of any number of revisions in one read, whatever the state of their profiles.
  Without it, a list of stories could not say who writes them, or would read once for every story. (for STL-P3, STL-P10)

### Built-ins in memory

Constrained by the [caching rule](../../../.agents/rules/caching.md).

- **STL-48** With `cacheBuiltins` on, `pins.readRevision` answers for a built-in's revision that the process has read before as the database would, without asking it, until the lifetime or the size limit removes the entry. (for STL-P10)
- **STL-49** The revision of a custom profile is never kept in memory.
  Without it, a text that was erased could live on in a process that no erasure reaches. (for STL-P11)
- **STL-51** What `pins.readRevision` returns cannot be changed by its caller.
  Without it, one story could change the Storyteller of another. (for STL-P3)
- **STL-52** With `cacheBuiltins` off, or not given, every read asks the database.
  Without it, a cache that does harm could not be switched off. (for STL-P10)

| The cache `storyteller.revision` | Answer                                                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Kind of value                    | Shared by everyone, never changes                                                                                 |
| Holds                            | A built-in revision as `pins.readRevision` returns it: name, instructions, skill versions                         |
| Layer                            | Memory of the process, by [`createMemoryCache`](../../foundation/cache/REQUIREMENTS.md#memory-cache)              |
| Key                              | `storyteller:revision:v1:<revision id>:<profile id>`; a migration that rewrites a revision raises the `v`         |
| Lifetime and size limit          | `BUILTIN_CACHE` under [Bounds](#bounds)                                                                           |
| What removes it                  | Its lifetime, the size limit or a restart; there is nothing to correct, because a revision never changes (STL-32) |
| How old an answer can be         | As old as its lifetime, and never wrong; which revision a story keeps is read from the database every time        |
| Without it                       | Every read asks the database, which carries the whole load                                                        |
| Why it is worth having           | Every step of every story with a built-in reads one of the same few revisions three times                         |

### Built-in profiles

- **STL-22** No operation that takes an actor creates or changes a built-in, and nothing here releases one by itself, at a start or with a migration. (inspection)
  Without it, a text that nobody released could reach everybody. (for STL-P8)
- **STL-43** The identity of a built-in follows from its key and is never that of a custom profile; if another profile stands under it, `publish` and `setArchived` return `integrity` and leave that profile as it was.
  Without it, a release could write into somebody's own profile. (for STL-P8)
- **STL-25** If a manifest breaks its schema, a body breaks its bound, or the body or the skills are not exactly those that the manifest declares, the release is refused and nothing is written, no skill either. (for STL-P8)
- **STL-4** Every built-in in `content/storyteller` is exactly what its manifest declares: the length and digest of its text and the digest of each skill.
  Without it, a text changed by accident, by a formatter for example, would be noticed only by the operator whose release is refused. (for STL-P8)
- **STL-24** The revision of a release, its skills and the record of the release are committed together or not at all.
  Its skill versions are stored before, each by itself; one that is left over is in no profile and is used again. (for STL-P8)
- **STL-23** A release with a key, a sequence and a digest that are recorded returns its first result and changes nothing, also after newer releases. (for STL-P7)
- **STL-70** If a sequence is recorded with another digest, the release returns `conflict`; if it is new and not above the highest recorded one, `stale`. (for STL-P8)
- **STL-71** A release with a higher sequence is recorded; it appends a revision only when its content differs from the current one, and otherwise names the current one. (for STL-P6)
- **STL-69** The record of a release keeps the operator's name and the source reference that were given, and a revision who made it.
  The name is a statement and grants nothing. (for STL-P8)
- **STL-29** The first release of a built-in makes it active, and a later one leaves it active or archived as it was.
  Without it, a built-in that was taken out of use would come back with its next release. (for STL-P8)
- **STL-28** Archiving or restoring a built-in changes only whether it is archived, and says whether it was so already. (for STL-P8)
- **STL-90** Each archiving and restoring of a built-in leaves a lasting record of who did it and why. (not built) (for STL-P8)
- **STL-26** `publish` and `setArchived` say that nothing was committed only when that is certain; a failure around the commit without an answer is `unknown`.
  Either names the operation, its phase and the SQLSTATE. (for STL-P7)
- **STL-27** `builtins.readRelease` finds a release by its key and sequence, and `builtins.resolveRelease` only with its digest as well, whether or not the built-in is archived.
  Without it, an unknown outcome could never be settled. (for STL-P7)

### Skills and portrait

Constrained by [writing skills](../../../docs/product/storyteller/library-and-workbench.md#writing-skills-and-research-assistants).

- **STL-30** The digest of its files is the identity of a skill version: publishing the same files again gives the same version.
  Without it, every release with a skill would give its profile a new version in which nothing changed. (for STL-P6)
- **STL-72** If a skill's files, or those already stored for it, are not what their digests say, the version is not recorded and nothing of it is kept; a stored file is never rewritten. (for STL-P6)
- **STL-44** If a skill holds anything but text files (`.md`, `.txt`, `.json`) under its permitted paths, or lacks a valid name or description, it is refused with the reason and nothing is stored. (for STL-P9)
- **STL-75** If a revision would name a skill version that is not stored, or two versions of one skill, it is refused as `unknown-skill` or `ambiguous-skill`.
  Without it, every step of a story with that profile would fail. (for STL-P3)
- **STL-74** `pins.openSkills` gives exactly the skill versions it is asked for and nothing else; if one is missing, or two have one name, it throws. (for STL-P3)
- **STL-76** Whoever may read a revision can read its skills: their names, descriptions and files. (not built)
  Without it, a skill would shape the writing out of sight. (for STL-P1)
- **STL-8** The built-ins in `content/storyteller` carry no skill as long as nobody can read one (STL-76).
  Without it, a built-in would be more than the instructions that a person reads. (for STL-P1)
- **STL-31** A revision can carry a portrait, which never changes and is copied with the profile. (not built) (for STL-P6)

### Erasure

Constrained by [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted) and [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).

- **STL-81** When a deleted account is erased, its memberships go, and so does every private profile of which it was the only member, with all revisions; only a revision that a remaining story uses is kept. (not built) (for STL-P11)
- **STL-82** When the account of its only Owner is deleted, a profile that has other members, or is public, stays for them, and nobody becomes its Owner by that. (not built)
  Without it, a person who leaves would take from others what they share. (for STL-P11)
- **STL-83** A text that has to go because of the law or for safety is erased from every revision that holds it, also from copies and from those that stories use. (not built) (for STL-P11)

### Public surface

- **STL-1** `@offscreen/storyteller` exports at runtime exactly `PROFILE_LIMITS`, `builtinManifestSchema`, `builtinReleaseDigest`, `composeOrientation`, `createStorytellerServices`, `profileBodySchema`, `profilePinSchema` and `sqlstateOf`; the created services are `reading`, `creation`, `changes`, `pins`, `builtins` and `skills`.
  None holds a database: each operation is given one, and `pins` works in the caller's own transaction. (for STL-P12)
- **STL-2** `@offscreen/storyteller/db` exports at runtime exactly the tables under [Owned data](#owned-data). (for STL-P12)
- **STL-3** `@offscreen/storyteller/schemas` exports at runtime exactly `PROFILE_LIMITS`, `profileBodySchema` and `profilePinSchema`, and runs in a browser. (for STL-P12)

## Services

Storyteller is these six services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). More than four, because participants, stories and the operator who publishes built-ins use it separately, with different permissions. A statement no row names holds for the package as a whole, as do the bounds.

| Service                    | Responsible for                                                                 | Statements                                                             | May call                 | Not its job                       |
| -------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------ | --------------------------------- |
| `ProfileReadingService`    | Listing and opening the profiles a participant may read, and their history      | STL-9, STL-13, STL-18, STL-39, STL-41, STL-64, STL-66, STL-76          | none                     | What a story pins                 |
| `ProfileCreationService`   | A new profile, written or copied, once per request                              | STL-10, STL-16, STL-37, STL-42                                         | none                     | Changing an existing profile      |
| `ProfileChangeService`     | Revisions, members and the archive or public state of an existing profile       | STL-11, STL-12, STL-14, STL-15, STL-17, STL-34, STL-38, STL-63, STL-65 | none                     | Writing a new profile             |
| `ProfilePinService`        | What a story uses: selection, the captured revision, the default and its skills | STL-5, STL-19 to STL-21, STL-33, STL-46 to STL-52, STL-67, STL-74      | none                     | Writing the story's configuration |
| `BuiltinPublishingService` | Publishing, recording and making available the built-in profiles                | STL-22 to STL-29, STL-43, STL-69 to STL-71, STL-90                     | `SkillPublishingService` | Reading the built-in files        |
| `SkillPublishingService`   | Preparing and publishing one skill version                                      | STL-30, STL-44, STL-72                                                 | none                     | Choosing a revision's skills      |

`ProfilePinService` has a fifth dependency, the memory cache of the built-ins: only the service that reads a pinned revision can keep it.

Whole package: STL-1 to STL-4, STL-6 to STL-8, STL-31, STL-32, STL-35, STL-36, STL-40, STL-45, STL-53 to STL-62, STL-68, STL-73, STL-75 and STL-77 to STL-89.

## Files

Storyteller is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder                 | Holds                                                                   | May import from                                                       |
| ---------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `./`                   | The public surface, the wiring and the two rules every feature shares   | every folder                                                          |
| `db/tables/`           | The table declarations                                                  | none                                                                  |
| `schemas/`             | The browser-safe definitions                                            | `./`                                                                  |
| `orientation/`         | The text a step of a story is written with                              | `./`                                                                  |
| `profiles/`            | What is stored of a profile and the rules every operation on it applies | `db/tables/`, `schemas/`, `./`                                        |
| `skills/`              | Writing skills: preparing, storing and verifying one version            | `db/tables/`, `./`                                                    |
| `reading-a-profile/`   | What a participant lists and opens                                      | `db/tables/`, `schemas/`, `profiles/`                                 |
| `creating-a-profile/`  | A new profile, written or copied                                        | `profiles/`, `./`                                                     |
| `changing-a-profile/`  | Every change of an existing profile                                     | `db/tables/`, `profiles/`                                             |
| `builtins/`            | The built-in profiles the operator publishes                            | `db/tables/`, `schemas/`, `profiles/`, `skills/`, `./`                |
| `selecting-a-profile/` | What a story takes from a profile                                       | `schemas/`, `profiles/`, `reading-a-profile/`, `builtins/`, `skills/` |

| File                                             | Its job                                                                                                                       | Must not hold                                                                            |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `index.ts`                                       | The public surface                                                                                                            | Wiring, which is `storyteller.module.ts`                                                 |
| `storyteller.module.ts`                          | The one factory, which connects the six services                                                                              | Operations, which are the services                                                       |
| `canonical.rules.ts`                             | The canonical JSON of a value and its digest                                                                                  | Which fields an identity binds, which the caller chooses                                 |
| `well-formed.rules.ts`                           | Whether text is well-formed Unicode without NUL                                                                               | Length bounds, which are `schemas/storyteller.schema.ts`                                 |
| `db/tables/index.ts`                             | The `./db` entry: the eight tables                                                                                            | Declarations, which are the files beside it                                              |
| `db/tables/columns.table.ts`                     | The column types the tables share                                                                                             | A table, which is `db/tables/profiles.table.ts` or `db/tables/skills.table.ts`           |
| `db/tables/profiles.table.ts`                    | The profile root, revision, member, receipt and built-in release tables                                                       | Skill tables, which are `db/tables/skills.table.ts`                                      |
| `db/tables/skills.table.ts`                      | The skill version, skill blob and revision-skill link tables                                                                  | Profile tables, which are `db/tables/profiles.table.ts`                                  |
| `schemas/storyteller.schema.ts`                  | `PROFILE_LIMITS`, the profile body and the profile pin, Zod only, for a browser too                                           | Server content shapes, which are `profiles/profile.schema.ts`                            |
| `orientation/orientation.rules.ts`               | `composeOrientation`: the instructions and first message of one step (STL-6, STL-7)                                           | Reading a profile, which is `selecting-a-profile/profile-pin.service.ts`                 |
| `profiles/profile.repository.ts`                 | Profile root rows, their lock and their member rows                                                                           | Revisions, which are `profiles/revision.repository.ts`                                   |
| `profiles/revision.repository.ts`                | Revision rows, their skill links and the names of the skills they pin                                                         | Skill trees and blobs, which are `skills/skill.repository.ts`                            |
| `profiles/receipt.repository.ts`                 | The stored results of idempotent requests                                                                                     | Deciding what a receipt answers, which is `profiles/mutation.rules.ts`                   |
| `profiles/profile.types.ts`                      | The row types, the receipt key and the outcomes every operation shares                                                        | A thrown error, which is `profiles/rollback.errors.ts`                                   |
| `profiles/profile.schema.ts`                     | The accepted shapes of content, ids, keys and page sizes                                                                      | Bounds a browser applies, which are `schemas/storyteller.schema.ts`                      |
| `profiles/content.mapper.ts`                     | A stored revision as content and presentation                                                                                 | Comparing contents, which is `profiles/content.rules.ts`                                 |
| `profiles/content.rules.ts`                      | Normal form and equality of content, and whether a skill set can mount                                                        | Queries for the skill names, which are `profiles/revision.repository.ts`                 |
| `profiles/profile-identity.rules.ts`             | Body digest, request digest and derived root identifiers                                                                      | Built-in identity, which is `builtins/builtin-identity.rules.ts`                         |
| `profiles/sharing.rules.ts`                      | Who may read, change, copy and select a profile                                                                               | Fetching the role, which is `profiles/profile.repository.ts`                             |
| `profiles/mutation.rules.ts`                     | What a receipt, an expected head, a lost ownership and a rollback answer                                                      | The order of a mutation, which is `changing-a-profile/profile-change.service.ts`         |
| `profiles/rollback.errors.ts`                    | `Rollback`: a business outcome that undoes its transaction                                                                    | Outcomes that commit, which are `profiles/profile.types.ts`                              |
| `reading-a-profile/profile-reading.service.ts`   | `ProfileReadingService`: lists, one profile, one revision and history                                                         | Pinned reads for a story, which are `selecting-a-profile/profile-pin.service.ts`         |
| `reading-a-profile/catalogue.repository.ts`      | The one-statement catalogue pages and the built-in head                                                                       | Single profile reads, which are `profiles/profile.repository.ts`                         |
| `reading-a-profile/catalogue.types.ts`           | The shapes of the two lists, their stored rows and a built-in head                                                            | The default, which is `selecting-a-profile/default-profile.rules.ts`                     |
| `reading-a-profile/catalogue.mapper.ts`          | A catalogue row as a list entry                                                                                               | A revision view, which is `reading-a-profile/revision-view.mapper.ts`                    |
| `reading-a-profile/revision-view.mapper.ts`      | A revision row as what a reader sees                                                                                          | List entries, which are `reading-a-profile/catalogue.mapper.ts`                          |
| `reading-a-profile/cursor.rules.ts`              | The catalogue and history cursors and the page size                                                                           | The page query, which is `reading-a-profile/catalogue.repository.ts`                     |
| `creating-a-profile/profile-creation.service.ts` | `ProfileCreationService`: a create or copy as one transaction, replayed by its receipt                                        | Changes of an existing profile, which are `changing-a-profile/profile-change.service.ts` |
| `changing-a-profile/profile-change.service.ts`   | `ProfileChangeService`: the root lock, authority, receipt order of every mutation, and each mutation                          | A new root, which is `creating-a-profile/profile-creation.service.ts`                    |
| `selecting-a-profile/profile-pin.service.ts`     | `ProfilePinService`: selection, captured revisions and their names, the default and the pinned skills, on the caller's client | Opening a transaction, which is the consumer's                                           |
| `selecting-a-profile/default-profile.rules.ts`   | Which built-in is the default and when it is unavailable                                                                      | Reading its head, which is `reading-a-profile/catalogue.repository.ts`                   |
| `builtins/builtin-publishing.service.ts`         | `BuiltinPublishingService`: publishing a release, archive and restore, and release reads                                      | Classifying a failed transaction, which is `builtins/transaction-outcome.rules.ts`       |
| `builtins/builtin-release.repository.ts`         | Release rows                                                                                                                  | The root and revision rows, which are in `profiles/`                                     |
| `builtins/builtin-manifest.schema.ts`            | The shape of a release manifest                                                                                               | Whether prepared files match it, which is `builtins/publication.rules.ts`                |
| `builtins/builtin.types.ts`                      | The inputs and outcomes of the operator's operations                                                                          | Manifest shapes, which are `builtins/builtin-manifest.schema.ts`                         |
| `builtins/builtin-identity.rules.ts`             | A release's digest and a built-in's root id                                                                                   | Custom root ids, which are `profiles/profile-identity.rules.ts`                          |
| `builtins/publication.rules.ts`                  | Whether a prepared release, a recorded sequence and an archive change are admitted                                            | Database failures, which are `builtins/transaction-outcome.rules.ts`                     |
| `builtins/transaction-outcome.rules.ts`          | What a failed operator transaction proves, and its SQLSTATE                                                                   | Publication refusals, which are `builtins/publication.rules.ts`                          |
| `skills/skill-publishing.service.ts`             | `SkillPublishingService`: preparing a skill and recording its version with verified blobs                                     | Mounting pinned skills, which is `selecting-a-profile/profile-pin.service.ts`            |
| `skills/skill.repository.ts`                     | Skill version and skill blob rows and the lock of a name                                                                      | Verifying bytes, which is `skills/skill-tree.rules.ts`                                   |
| `skills/skill-blob-store.repository.ts`          | Mastra's `BlobStore` over the skill blobs on one client, refusing deletion                                                    | SQL, which is `skills/skill.repository.ts`                                               |
| `skills/skill-profile.rules.ts`                  | The strict file set and frontmatter of a skill                                                                                | Tree and blob digests, which are `skills/skill-tree.rules.ts`                            |
| `skills/skill-tree.rules.ts`                     | Whether a tree and its blobs are exactly what their digests say                                                               | Which files are allowed, which is `skills/skill-profile.rules.ts`                        |
| `skills/skill-tree.schema.ts`                    | The stored tree of a version, checked as it is read                                                                           | Digest checks, which are `skills/skill-tree.rules.ts`                                    |
| `skills/skill.types.ts`                          | A prepared skill and the refusals and results of publication                                                                  | Database row shapes, which are `db/tables/skills.table.ts`                               |

## Owned data

The columns are in [the table declarations](src/db/tables/index.ts); the migrations are in [`@offscreen/db`](../../foundation/db/README.md).

| Data                                 | Kept until                    | Erased by                      | Statements             |
| ------------------------------------ | ----------------------------- | ------------------------------ | ---------------------- |
| `storyteller_profile`                | It is erased                  | [Nothing yet](#defects-to-fix) | STL-43, STL-81         |
| `storyteller_profile_revision`       | Its profile goes              | [Nothing yet](#defects-to-fix) | STL-32, STL-80, STL-81 |
| `storyteller_profile_member`         | The membership is removed     | `changes.removeMember`         | STL-14, STL-81         |
| `storyteller_profile_receipt`        | Its profile goes              | [Nothing yet](#defects-to-fix) | STL-36, STL-81         |
| `storyteller_builtin_release`        | For good                      | Nothing: it is the team's      | STL-23, STL-32, STL-69 |
| `skill_version`                      | No revision names it any more | [Nothing yet](#defects-to-fix) | STL-30, STL-32         |
| `skill_blob`                         | No skill version holds it     | [Nothing yet](#defects-to-fix) | STL-32, STL-72         |
| `storyteller_profile_revision_skill` | Its revision goes             | [Nothing yet](#defects-to-fix) | STL-32, STL-74         |

- **STL-79** The package is the only writer of its tables; another unit may hold a foreign key to a revision and reads through the operations here. (inspection)
  Without it, a package could read past the question who may. (for STL-P12, STL-P5)
- **STL-80** The revisions of a profile are numbered from 1 without a gap, no two have one number, and the highest is the current one. (for STL-P6)
- **STL-88** A revision can carry a presentation, a small map of texts, which is kept and returned as it was given and which nothing here gives a meaning. (no reason found)

## Invariants

- **STL-32** A revision, its skills, a skill version, its files and a release never change and are never deleted, except by an erasure; the database role of the applications can do neither. (for STL-P3, STL-P6)
- **STL-53** If a stored text does not match its digest, no list, read, copy or restore shows it or passes it on, and it is reported as damaged. (not built)
  Without it, a copy or a restore would give a damaged text a new digest, and it would count as sound from then on. (for STL-P6)
- **STL-35** Every read of one profile, every page of its history and every change is decided on one committed state of its visibility, its archiving and the actor's role; what was withdrawn before no longer counts. (for STL-P5)
- **STL-39** Each page of a list, and the default, is decided on what was committed when its read began.
  A withdrawal that is still under way neither delays it nor recalls it. (for STL-P5)
- **STL-68** A kept revision, an entry of a list, the default and an id grant nothing: neither reading nor changing a profile, nor choosing it for another story. (for STL-P5)
- **STL-40** What an actor may not read or may not do gets the same answer as a profile that does not exist, `not-available`, and no list names or counts it. (for STL-P5)
- **STL-36** Every creation, copy and change carries a request key: the same request of the same actor under it returns the first result and changes nothing, and another request under it returns `operation-conflict`. (for STL-P7)
- **STL-77** A repeated request gets its first result only while its actor may still make that change, or, for a creation or a copy, still read the history of the new profile.
  Without it, a removed member would still learn about the profile. (for STL-P5)
- **STL-45** Nothing in a profile or a skill gives authority over a story, access, a model, a tool or money; the package calls no model, no provider and no Usage. (inspection) (for STL-P9)
- **STL-73** The package logs nothing; its refusals, outcomes and own errors name fields, rules, ids and the SQLSTATE of a failed statement, never the text of a profile, a passage or a prompt. (for STL-P5)

## Bounds

- **STL-89** If a content, the id of a profile or a revision, a request key or a page size is malformed or outside its limit, the operation throws before it asks the database, and nothing is cut or corrected. (for STL-P10)
- **STL-84** **Limit:** the instructions of a profile, and the storyteller prompt of a story, are not blank, are well-formed Unicode without NUL and have at most `bodyBytes` of UTF-8; `profileBodySchema` is the one place that says so.
  Without one place, a person could be let through by the form and refused by the start. (for STL-P10)
- **STL-85** **Limit:** a name is not blank and has at most `nameUnits`, a description `descriptionUnits`, a presentation `presentationBytes` and a request key 1 to `requestKeyChars`; the first three are well-formed Unicode without NUL. (for STL-P10)
- **STL-86** **Limit:** a revision has at most `skillsPerRevision` skill versions, and a skill keeps to `SKILL_LIMITS`. (for STL-P10)
- **STL-87** **Limit:** a page of a list or a history has 1 to `listMax` entries, and `listMax` when no size is given. (for STL-P10)

| Policy value          | Value                                                                                        | Serves         |
| --------------------- | -------------------------------------------------------------------------------------------- | -------------- |
| `bodyBytes`           | 8,192 bytes of UTF-8                                                                         | STL-84         |
| `nameUnits`           | 120 UTF-16 units                                                                             | STL-85         |
| `descriptionUnits`    | 512 UTF-16 units                                                                             | STL-85         |
| `presentationBytes`   | 1,024 bytes of UTF-8 as JSON                                                                 | STL-85, STL-88 |
| `requestKeyChars`     | 128 characters                                                                               | STL-85         |
| `skillsPerRevision`   | 8                                                                                            | STL-86         |
| `SKILL_LIMITS`, sizes | 32 files, 256 KiB in all, 64 KiB for `SKILL.md`, 32 KiB for another file                     | STL-86         |
| `SKILL_LIMITS`, names | A path of 256 characters and 4 segments, a name of 64 and a description of 1,024 characters  | STL-86         |
| `listMax`             | 50 entries                                                                                   | STL-87         |
| Sequence of a release | 1 to 2,147,483,646                                                                           | STL-25         |
| `BUILTIN_CACHE`       | 2 MiB and one hour for each process, in [`storyteller.module.ts`](src/storyteller.module.ts) | STL-48         |

## Best effort

None: every answer comes from what is stored; the memory of the built-ins can be lost at any time without a difference in an answer (STL-48).

## Concerns

| Concern                   | Answer                                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| Authorization             | STL-11, STL-14, STL-15, STL-20, STL-35, STL-39 to STL-41, STL-66 to STL-68, STL-77                        |
| Untrusted input           | STL-25, STL-44, STL-60, STL-64, STL-78, STL-89, and an account id under [Open questions](#open-questions) |
| Secrets and personal data | STL-40, STL-73                                                                                            |
| Concurrent calls          | STL-34, STL-35, STL-38, STL-39, STL-67                                                                    |
| Repetition and retry      | STL-23, STL-30, STL-36, STL-37, STL-63, STL-77                                                            |
| A dependency fails        | STL-26, STL-27, STL-33, STL-53, STL-74                                                                    |
| Atomicity                 | STL-10, STL-24, STL-72                                                                                    |
| Retention and erasure     | STL-32, STL-49, STL-81 to STL-83 and the [open questions](#open-questions)                                |
| Telemetry                 | STL-73; the database package traces queries, and the cache package counts hits.                           |
| Paid or external calls    | None: it calls only its database (STL-45).                                                                |

## Not required

- Which Storyteller a story has, its storyteller prompt and every change of its configuration: [Stories](../stories/REQUIREMENTS.md). The turn, its tools, the loading of skills and publication: [Story Play](../story-play/REQUIREMENTS.md).
- Who the operator is: whoever holds the database credential and calls `builtins`. Whether an actor, or the account that is given a role, exists and is verified: the caller, with [AuthN](../../platform/authn/REQUIREMENTS.md).
- Updates from a source to its copies, and a profile for each story: an edited text belongs to the story.
- Several built-ins released as one: each is released by itself, and the command goes on after one that fails ([storyteller-publish](../../../tools/storyteller-publish/REQUIREMENTS.md), PUB-5).
- Ratings, a marketplace, notifications and editing together at the same moment ([profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md#not-required)).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** no profile can be erased. When an account is deleted, its private profiles stay for good, in every version, and the applications' database role may not remove one. A built-in that has to go also stays in the memory of a process for up to an hour. Target: the [periods for a deleted account](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted), and what must go goes everywhere. The [profiles page](../../../docs/product/storyteller/profiles-and-settings.md#profiles) still calls this undecided and has to follow. Decides: the tech lead, how, and which package asks for it. Waits: STL-P11, STL-81 to STL-83.
- **Defect:** only the read for a story compares a text with its digest. A list, a member's read, a copy, a restore and the reading of a skill's file do not, so a damaged text is shown as sound, and a copy or a restore gives it a new, matching digest. Decides: the tech lead, how. Waits: STL-P6, STL-53.
- **Defect:** archiving and restoring a built-in leaves no record. The command prints the operator's name and forgets it, and no reason is asked for, although [every operator action is recorded](../../../docs/product/policies/operator-authority.md#invariants) with who did it and why. A release records who and from which source. Decides: the tech lead, where the record stands. Waits: STL-P8, STL-90.
- **Defect:** when the database refuses a statement, its error can hold the instructions that were being stored. It is a defect of [db](../../foundation/db/REQUIREMENTS.md#open-questions) (DB-67) for every package.

### Questions for the owner

No question about a person, money or the product was found that a product page or an earlier decision does not answer.

### For the tech lead to find out

- **Needs clarification:** when can a person use a profile of their own? The [product page](../../../docs/product/storyteller/profiles-and-settings.md#profiles) describes creating, editing, sharing, publishing, copying and archiving as if they were there. All of it is built here, and no route and no screen reaches any of it; a person can only choose a built-in and edit its text for one story. Recommended: mark it on the product page as not built, and plan the routes and screens. Decides: the tech lead proposes the order, the owner selects the work. Waits: nothing here.
- **Needs clarification:** how are skills shown? A person has to see which skills a Storyteller has and read them, and here a reader gets only their ids. Recommended: build it together with the first skill of a built-in. Decides: the tech lead. Waits: STL-8, STL-76.
- **Needs clarification:** what is the presentation for? The list of the API passes it on, every built-in leaves it empty, and nobody reads it. It could become the place of the portrait. Decides: the tech lead, together with the portrait; the owner before it is removed. Waits: STL-31, STL-88.
- **Needs clarification:** who refuses a malformed account id? One that is empty, longer than 256 characters or holds a NUL character reaches the database, which refuses it with its own error instead of a refusal. No route gives a role yet. Decides: the tech lead, with the first such route. Waits: STL-14, STL-89.
- **Needs clarification:** how long does a page of a list take at the [design load](../../../docs/system/performance-and-capacity.md#design-load)? With 200,000 invented profiles the selectable list took about 17 ms, and an index that helped the other list made this one slower ([README](README.md#status-and-known-gaps)). Decides: the tech lead, with a measurement. Waits: an objective under Bounds.
