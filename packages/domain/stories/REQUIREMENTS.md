# packages/domain/stories requirements

- **ID prefix:** `STY`
- **Kind:** server package
- **Owns:** a story's lasting identity and name, who may administer, read and play it, its settings with every earlier revision of them, the exact versions of the profile and the collections it uses, the record that keeps a repeated request from counting twice, and unfinished Story Prompts.
- **Does not own:** writing, publishing and reading passages ([Story Play](../story-play/REQUIREMENTS.md)), profiles ([Storyteller](../storyteller/REQUIREMENTS.md)), documents and who may use a collection ([Document Collections](../../platform/document-collections/REQUIREMENTS.md)), money ([Usage](../../commerce/usage/REQUIREMENTS.md)), or sign-in ([AuthN](../../platform/authn/REQUIREMENTS.md)).

## Purpose

Stories keeps what a story is, apart from what happens in it: whose it is, the text it began with, and what it is written from.
Story Play begins every story through it, and asks it who may read or play and which settings a passage is written with.
Consumers: `@offscreen/story-play` (everything but the member changes and the adjustments, which nobody calls yet), the API (`AuthorityDenied`), `@offscreen/stories-web` and `@offscreen/content-packages` (the limits in `./schemas`), `tools/db-migrations` (`./db`).

## Promises

- **STY-P1** **All of it or nothing.** A new story or an adjustment is saved whole or not at all, and an adjustment never overwrites another that it did not know of.
  For: [commits](../../../docs/system/data-integrity.md#invariants), [Story Play](../story-play/REQUIREMENTS.md) (SP-15).
- **STY-P2** **One start, one story.** A start or an adjustment that is sent again counts once, and gets its first answer again, also when nobody knew whether the first try had arrived.
  For: [one start, one story](../../../docs/product/experience/story-creation.md#invariants), [command identity](../../../docs/system/data-integrity.md#required-behavior), [Story Play](../story-play/REQUIREMENTS.md) (SP-16, SP-18).
- **STY-P3** **The words are kept.** A Story Prompt and an edited storyteller prompt are kept and handed on exactly as they were written, to the last character. A text that cannot be kept so is refused, not repaired.
  For: [the prompts are kept](../../../docs/product/experience/story-creation.md#invariants), [Story Play](../story-play/REQUIREMENTS.md) (SP-17).
- **STY-P4** **Nothing hidden shapes a story.** A story's settings hold what its participants wrote or chose, and nothing else that would change the writing.
  For: [nothing hidden shapes the writing](../../../docs/product/storyteller/profiles-and-settings.md#invariants).
- **STY-P5** **A story stays what it was begun as.** It takes in a profile and collections as they are at that moment, if the person may use them, and keeps exactly those. Only an adjustment changes that, and only for the passages begun after it. The one exception is a source that has to go because of the law or for safety. That the Story Prompt and the collections cannot be adjusted is not enforced yet.
  For: [changing the configuration](../../../docs/product/story/configuration.md#changing-the-configuration), [stories keep what they selected](../../../docs/product/storyteller/profiles-and-settings.md#profiles), [adopted sources](../../../docs/system/identity-and-access.md#adopted-sources).
- **STY-P6** **Only for those who take part.** Only a member can read or play a story, as far as their rights go. A right that is taken away ends at once. For everybody else the story does not exist.
  For: [story membership](../../../docs/system/identity-and-access.md#story-membership), [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [Story Play](../story-play/REQUIREMENTS.md) (SP-33, SP-99).
- **STY-P7** **A person finds what they began.** The list shows a person's own stories by name, which they can change, and no others, and says which have ended. An unfinished Story Prompt waits as a draft, for that person alone. Endings and drafts are not built yet.
  For: [my stories](../../../docs/product/experience/stories-home.md#my-stories), [drafts](../../../docs/product/experience/story-creation.md#drafts), [Story Play](../story-play/REQUIREMENTS.md) (SP-90, SP-97), [Stories Web](../../web/stories/REQUIREMENTS.md) (STW-35, STW-36).
- **STY-P8** **What must go is gone.** When a story is erased, none of its words stay here, and nothing brings them back. A story that others take part in stays for them. Erasing is not built yet.
  For: [erasure reaches every copy](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted).
- **STY-P10** **Large requests are refused, not cut.** Every text, list and page has a limit, and what is over it is refused before anything happens.
  For: [submitted input is size-bounded](../../../docs/system/performance-and-capacity.md#admission-and-bounds), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [a Story Prompt's length](../../../docs/product/story/configuration.md#bounds).
- **STY-P11** **Other parts of Storyhand can rely on it.** The parts that write and show stories learn here all they need to know of a story, and are told plainly when a request was refused and when stored data is damaged.
  For: [one authority per fact](../../../docs/system/data-integrity.md#invariants), [Story Play](../story-play/REQUIREMENTS.md) (SP-39, SP-176), [Storyteller](../storyteller/REQUIREMENTS.md) (STL-6, STL-21).

## Interface

### Offers

| Name                                                                             | Kind     | Statements                                     |
| -------------------------------------------------------------------------------- | -------- | ---------------------------------------------- |
| `createStoryServices`, `StoryServices`                                           | function | STY-1                                          |
| `creation`: `create`, `createInTransaction`                                      | methods  | STY-5, STY-11 to STY-17, STY-29                |
| `receipts.readCreation`                                                          | method   | STY-4                                          |
| `configurations.save`                                                            | method   | STY-10, STY-18, STY-19, STY-32, STY-55, STY-56 |
| `configurations.changeDirection`                                                 | method   | STY-74 to STY-76                               |
| `captures.readForAdmission`                                                      | method   | STY-23, STY-71                                 |
| `members.requireCurrent`                                                         | method   | STY-25, STY-61                                 |
| `members`: `setCapabilities`, `remove`                                           | methods  | STY-26, STY-60                                 |
| `stories`: `readTitle`, `readLibraryId`, `readConfigurationRevision`, `lockRoot` | methods  | STY-6, STY-7, STY-41                           |
| `naming.rename`                                                                  | method   | STY-79                                         |
| `toStoryScope`                                                                   | function | STY-72                                         |
| `stories.listForMember`                                                          | method   | STY-28, STY-63                                 |
| `./schemas`: the limits, the title of an unnamed story, the check of a new title | values   | STY-3, STY-68                                  |
| `./db`: the five tables, their value lists and two limits                        | tables   | STY-2, STY-57                                  |

### Errors

| Error                                            | Means                                                                                       | What changed                              | Statements            |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------- | ----------------------------------------- | --------------------- |
| `invalid-input` with issues                      | A field or the actor is malformed or beyond its limit                                       | Nothing                                   | STY-62                |
| `not-available`, for a creation with its subject | The profile or a collection cannot be used, or the actor may not know that the story exists | Nothing                                   | STY-5, STY-31, STY-44 |
| `copy-first`                                     | The profile is somebody else's and has to be copied first                                   | Nothing                                   | STY-15                |
| `operation-conflict`                             | The client key belongs to another request                                                   | Nothing                                   | STY-52                |
| `stale-revision` with the current one            | The settings have been adjusted in the meantime                                             | Nothing                                   | STY-32                |
| `stale-title` with the current one               | The story has been renamed in the meantime                                                  | Nothing                                   | STY-79                |
| `last-admin`                                     | The change would leave nobody who administers the story                                     | Nothing                                   | STY-60                |
| `invalid-cursor`                                 | The place in the list is malformed or somebody else's                                       | Nothing: a read                           | STY-63                |
| `StoryCreationRefused`, thrown with its outcome  | A creation was refused after it had begun to write                                          | Nothing                                   | STY-14                |
| `AuthorityDenied`, thrown                        | The person may not read, or may not play                                                    | Nothing                                   | STY-25                |
| A plain error                                    | What is stored does not fit together                                                        | Nothing                                   | STY-58                |
| The database's own error                         | A statement or the connection failed                                                        | Unknown when the commit's answer was lost | STY-17, STY-29        |

### Configuration

None: the package reads no setting; its database arrives with each call, and a host may hand it Storyteller's `pins` (STY-1).

## Required behavior

### Beginning a story

- **STY-11** When a signed-in person begins a story, they give a client key, a profile (an exact revision or `default`), a direction (the Story Prompt), the ids of reference collections, which may be none, and optionally a storyteller prompt.
  The answer names the story and its first configuration revision. (for STY-P1)
- **STY-77** A new story's title is the first words of its direction, without control characters or the Markdown marks of headings, quotes, lists, emphasis and code.
  It ends after the last whole word within [its length](#bounds); a longer first word is cut.
  If nothing visible is left, it is `Untitled story`.
  Without it, stories look alike. (for STY-P7)
- **STY-13** When a creation succeeds, the story, its creator as a member who may administer, read and play it, its first configuration, its own Library and the record of the request exist together.
  Otherwise none of them does, whether the transaction is the package's own or the caller's. (for STY-P1)
- **STY-14** If a creation inside a caller's transaction is refused before it has written anything, the refusal is returned.
  If it is refused later, `StoryCreationRefused` is thrown, and nothing it wrote can be committed, even when the caller catches the error. (for STY-P1)
- **STY-15** If the profile revision is one the actor may not newly select ([STL-20](../storyteller/REQUIREMENTS.md#required-behavior)), it is refused: `copy-first` for another person's custom profile, `not-available` for anything else.
  Without it, a story could be written with a private profile of somebody else. (for STY-P5)
- **STY-16** When a story is created, `default` means the current default profile revision, and each reference collection means its current edition ([DC-101](../../platform/document-collections/REQUIREMENTS.md#adoption)).
  The configuration keeps those exact versions. (for STY-P5)
- **STY-5** If the profile, the default included, or a reference collection is not available, the creation is refused as `not-available`, naming the `profile`, or the `reference` with its position in the request.
  Nothing takes its place ([default](../../../docs/product/storyteller/profiles-and-settings.md#profiles)). (for STY-P5, STY-P11)
- **STY-12** A story keeps the text it was begun with, and not which preset or template offered it: no origin is stored or compared.
  Without it, a hidden origin would stand beside the texts that shape the story. (for STY-P4)
- **STY-72** A story's Library is a managed collection of the scope `story:<story id>`, and `toStoryScope` names that scope for whoever acts on the Library.
  Without it, a change of the Library would be refused as another's. (for STY-P11)

### A request sent again

- **STY-17** However often one actor sends a creation under one client key, also at the same moment or after a lost answer, there is one story, always with the same id. (for STY-P2)
- **STY-29** When an actor who still may (STY-31) repeats a creation or a save under its client key, they get the first story and revision again, marked as replayed, and nothing changes.
  Neither a newer default, edition or revision nor a lost right to a source prevents that.
  The same key of another actor, or for the other action, is another request. (for STY-P2)
- **STY-30** Whether a request is the same is decided by one fingerprint of the whole request as the caller made it, with its action and actor.
  Which versions Stories resolved from it is not compared.
  Without it, a newer default profile would turn a repeated start into a conflict. (for STY-P2)
- **STY-52** If a client key arrives again with a different request, the answer is `operation-conflict` and nothing changes, also when the two run at the same moment. (for STY-P2)
- **STY-31** A repeated creation is answered only to a current member, and a repeated save only to a current administrator.
  Anybody else gets `not-available`, which names no subject and does not say that there was a conflict. (for STY-P6)
- **STY-4** When a caller gives an actor and a client key, `readCreation` answers `replayed` with the story if the actor began one under that key and is still a member, and otherwise `none`.
  It resolves and writes nothing. (for STY-P2)
- **STY-53** A request recorded in the present format, or in a later one, keeps its answer after any change to how requests are compared: what replayed still replays, and what conflicted still conflicts. (for STY-P2)
- **STY-73** The record of a request keeps none of its text: no title, direction, storyteller prompt or name of a reference.
  Of the text of a request it keeps only the client key, and the fingerprint.
  Without it, an erasure would have to reach a second copy of the words. (for STY-P8)

### A story's settings

- **STY-8** A configuration holds the direction, the exact profile revision, the storyteller prompt if one was written, the references, the note of STY-55 and, once there are any, the [rules family](../../../docs/product/story/configuration.md#the-storys-direction).
  Nothing else in it shapes the writing, and a request that carries any other creative field is refused. (for STY-P4)
- **STY-71** When the text of a reference had to go because of the law or for safety, every revision that holds the reference reports that its source was removed ([what must go](../../../docs/product/policies/privacy-and-data.md#invariants)). (not built) (for STY-P5, STY-P8)
- **STY-9** The storyteller prompt is the text that stands in place of the instructions of the story's profile, for this story alone.
  Without one, the profile's own instructions stand. (for STY-P4)
- **STY-21** Each reference has a name that the server chose, which is safe in a path, unique within its revision, and the same for as long as the reference is carried.
  Without it, the Storyteller could take one collection for another. (for STY-P11)
- **STY-45** A reference stays at its exact edition, never moves to a newer one by itself, and is carried forward by a save without asking its source, except for STY-71.
  It gives no right to the collection, to attach it again, or to use its edition in another story. (for STY-P5)

### Adjusting a story

- **STY-18** When a current administrator saves an adjustment, naming a client key and the revision it is based on, it becomes the story's next revision and the current one.
  It counts only for work admitted after it; earlier work keeps its revision.
  A story always has exactly one current revision, which is one of its own. (for STY-P5)
- **STY-32** If the revision a save is based on is no longer the current one, the save returns `stale-revision` with the current one and changes nothing.
  Of several saves based on one revision, at most one succeeds. (for STY-P1)
- **STY-19** A save that keeps the profile revision does not ask Storyteller about it.
  Another revision is admitted only if the actor may select it now, as at creation. (for STY-P5)
- **STY-10** When a save keeps the profile, in the same or a newer revision, the storyteller prompt is carried forward unchanged.
  When it chooses another profile, the storyteller prompt is dropped. (for STY-P5)
- **STY-56** A save changes only the profile and the note of STY-55.
  If it names a direction or references other than those of the revision it is based on, it is refused and changes nothing; the direction changes only by STY-74. (not built) (for STY-P5)
- **STY-55** When a participant gives the Storyteller a note of guidance, the next revision keeps it word for word, and the direction stays as it was ([adjusting a story](../../../docs/product/storyteller/profiles-and-settings.md#adjusting-a-story)). (not built) (for STY-P3, STY-P5)

### Changing the Story Prompt before the story begins

- **STY-74** A caller that holds the story's lock can save another Story Prompt in its own transaction, naming the revision it is based on; it becomes the next revision, with all else unchanged.
  Whether the actor may, and whether the story has begun, [Story Play](../story-play/REQUIREMENTS.md) has decided under that lock. (for STY-P1, STY-P5)
- **STY-76** A Story Prompt that a creation would refuse is refused here as well, and nothing changes. (for STY-P3, STY-P10)
- **STY-75** If the current revision already has exactly that Story Prompt, that revision is the answer, whichever one was named, and nothing changes; otherwise STY-32 applies.
  Without it, a change sent again after a lost answer would be told that it is out of date. (for STY-P2)

- **STY-78** When STY-74 saves another Story Prompt, a title equal to what STY-77 gives the earlier one, or `Untitled story`, gives way to that of the new one, also if a person typed it: it counts as not chosen.
  Any other title stays.
  Without it, a story would be named after a replaced text, or lose a chosen name. (for STY-P7)

### A story's name

- **STY-79** A current administrator can give a story another title, naming the one they saw.
  It is kept trimmed; if it then shows nothing, is too long, broken or more than one line, the answer is `invalid-input`.
  If the story has neither title, the answer is `stale-title` with the current one.
  It waits for the story's lock (STY-41). (for STY-P6, STY-P7)

### The settings a passage is written with

- **STY-23** When Story Play has locked a story, it gets the current revision, or an earlier one unchanged by later adjustments: the direction, the profile revision with its instructions and exact skill versions, the storyteller prompt or none, the story's Library, and each reference with its name, collection, edition and both together as `<collection id>@<edition>`. (for STY-P5, STY-P11)

### Who takes part

- **STY-25** To administer, to read and to play are three separate rights of a member; none includes another ([story membership](../../../docs/system/identity-and-access.md#story-membership)).
  If a person is no member, or lacks the right to `read` or to `play` that is asked for, the check throws `AuthorityDenied`, a class that its consumers recognize, the same for both. (for STY-P6)
- **STY-26** A current administrator can set the three rights of a member, and can remove a member. (for STY-P6)
- **STY-60** If a change that a member makes would leave the story without an administrator, it returns `last-admin` and changes nothing.
  Without it, one mistaken change would leave nobody who can take a right away. (for STY-P6)
- **STY-27** Until people can be invited, only the creation of a story makes somebody its member. (for STY-P6)
- **STY-61** Once a right or a membership has been taken away, no later check grants it until an administrator gives it back.
  A check that runs while the story is locked comes wholly before or after such a loss: the loss waits until the transaction of the check has ended. (for STY-P6)
- **STY-43** When a right was taken away and given back, or a member was removed and admitted again, Story Play can still tell that this happened, so that work begun before it stays ended ([SP-85](../story-play/REQUIREMENTS.md#publication)). (not built) (for STY-P6)

### Finding a story

- **STY-28** An actor gets the list of the stories they may read and of no others, newest membership first, page by page.
  Each entry has the story's id, its title, and whether the actor may read, play and administer it. (for STY-P7)
- **STY-63** A page with more after it gives a cursor, which marks a place in that actor's list and grants nothing.
  If a cursor is malformed or another actor's, the answer is `invalid-cursor`. (for STY-P6, STY-P7)
- **STY-6** `readTitle` answers a story's title, or `undefined` when there is no such story.
  There and in the list, a blank title reads as `Untitled story`.
  It decides no right: the caller checks that the person takes part. (for STY-P7)
- **STY-7** `readLibraryId` and `readConfigurationRevision` answer the id of a story's Library and the number of its current revision, or `undefined` when there is no such story.
  They take no lock and decide no right: the caller checks that the person takes part. (for STY-P11)
- **STY-65** When a passage has ended a story, the story is `finished`, it stays readable, and the list says that it has ended ([my stories](../../../docs/product/experience/stories-home.md#my-stories)). (not built) (for STY-P7)

### Drafts

- **STY-33** A person can save an unfinished Story Prompt as a draft, and later list, read, replace or delete it.
  For anybody else the draft does not exist.
  It is not a story: it has no passage, no member and no spending. (not built) (for STY-P7)
- **STY-34** A draft keeps its text exactly.
  If the text is over the limit of a Story Prompt, it is refused and the draft stays as it was. (not built) (for STY-P3, STY-P10)
- **STY-36** When a draft is saved again under the same client key, the first answer is given again.
  If a save is based on an older version of the draft, it is refused, never merged. (not built) (for STY-P1, STY-P2)
- **STY-37** When a story is begun from a draft, the draft goes in the same transaction in which the story appears, so that neither both nor none of them is left. (not built) (for STY-P1)

### Erasure

- **STY-49** When a story or a draft is erased, no word of it stays here, in any revision: title, direction, storyteller prompt, note, names of references.
  Nothing gives an erased word back later.
  Only identities, digests, states and the like may remain, and the answer names them.
  Stories does this itself and does not depend on Story Play. (not built) (for STY-P8)
- **STY-67** When the account of a member is deleted, a story with other members stays for them as it is; only that person's membership goes ([requests about personal data](../../../docs/product/policies/privacy-and-data.md#requests-about-personal-data)). (not built) (for STY-P8)

### Public surface

- **STY-1** `@offscreen/stories` exports at runtime exactly `AuthorityDenied`, `StoryCreationRefused` and `createStoryServices`.
  The created services are exactly those under [Offers](#offers), and none holds a database.
  Where the host hands over Storyteller's service for exact profile revisions (`pins`), every one is read through it. (for STY-P11)
- **STY-2** `@offscreen/stories/db` exports at runtime exactly the five tables under [Owned data](#owned-data), and `MAX_DIRECTION_UNITS`, `MAX_ENCODED_DIRECTION_CHARS`, `RECEIPT_ACTIONS` and `STORY_LIFECYCLES`. (for STY-P11)
- **STY-3** `@offscreen/stories/schemas` exports at runtime exactly `STORY_LIMITS`, `STORY_LIST_LIMITS`, `UNTITLED_STORY_TITLE`, `storyTitleSchema`, `renameStorySchema` and `renamedStorySchema`, and a browser can load it. (for STY-P11)

## Services

Stories is these eight services, and a ninth when drafts are built ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). More than four, because different consumers call them in different transactions: Story Play's launch creates a story inside its own transaction (`StoryCreationService`), its start asks about an earlier creation before anything is resolved (`RequestReceiptService`), admission captures settings while it holds the story (`AdmissionCaptureService`), every command and read checks membership (`MembershipService`) and reads or locks the story (`StoryReadingService`), and a settings save has a transaction of its own and a changed Story Prompt is saved in the caller's (both `ConfigurationService`), which shares the choice of exact versions with creation (`ConfigurationChoiceService`).

| Service                      | Responsible for                                                               | Statements                                                                | May call                                              | Not its job                   |
| ---------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------- |
| `StoryCreationService`       | Creating a story, all or nothing                                              | STY-11 to STY-14                                                          | `RequestReceiptService`, `ConfigurationService`       | Later configuration changes   |
| `RequestReceiptService`      | Recognising a repeated request and returning its first result                 | STY-4, STY-17, STY-29 to STY-31, STY-52, STY-53, STY-73                   | none                                                  | Writing a story or a revision |
| `StoryNamingService`         | Changing a story's title                                                      | STY-79                                                                    | none                                                  | Deriving the first title      |
| `ConfigurationService`       | Saving a story's settings as a new revision, the first one included           | STY-8 to STY-10, STY-18, STY-32, STY-55, STY-56, STY-74 to STY-76, STY-78 | `RequestReceiptService`, `ConfigurationChoiceService` | Creating the story            |
| `ConfigurationChoiceService` | Turning the chosen profile and references into exact versions                 | STY-5, STY-15, STY-16, STY-19, STY-21, STY-45                             | none                                                  | Writing the revision          |
| `AdmissionCaptureService`    | Giving a turn the exact settings it runs with                                 | STY-23                                                                    | none                                                  | Choosing or changing settings |
| `MembershipService`          | Who may administer, read or play                                              | STY-25 to STY-27, STY-43, STY-60, STY-61, STY-70                          | none                                                  | Invitations                   |
| `StoryReadingService`        | A story's title, Library, current configuration revision, story list and lock | STY-6, STY-7, STY-28, STY-63, STY-65                                      | none                                                  | Deciding who may read         |
| `DraftService` (not built)   | Unfinished Story Prompts                                                      | STY-33, STY-34, STY-36, STY-37                                            | none                                                  | Started stories               |

Every other statement holds for the package as a whole.

## Folders

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-folder-list)).

| Folder              | Holds                                                                                          | May import from                                     |
| ------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `./`                | The public surface and the wiring                                                              | every folder                                        |
| `db/`               | The table declarations                                                                         | none                                                |
| `schemas/`          | The browser-safe definitions                                                                   | none                                                |
| `story/`            | The story root: its rows, its reads and list, and the values every operation on a story shares | `db/`, `schemas/`                                   |
| `members/`          | Who may administer, read or play a story                                                       | `db/`, `story/`                                     |
| `receipts/`         | What a request left on record, and recognising it again                                        | `db/`, `story/`, `members/`                         |
| `configuration/`    | A story's settings: its revisions and what a turn captures of one                              | `db/`, `story/`, `receipts/`                        |
| `naming/`           | A change of a story's title                                                                    | `story/`, `members/`                                |
| `creating-a-story/` | Bringing a new story into being                                                                | `schemas/`, `story/`, `receipts/`, `configuration/` |

## Owned data

The columns are in [the table declarations](src/db/stories.table.ts); the migrations are in [`tools/db-migrations`](../../../tools/db-migrations/README.md).

| Data                            | Kept until            | Erased by                      | Statements                     |
| ------------------------------- | --------------------- | ------------------------------ | ------------------------------ |
| `story`                         | It is erased          | [Nothing yet](#defects-to-fix) | STY-13, STY-18, STY-49         |
| `story_member`                  | The member is removed | `members.remove`               | STY-26, STY-67                 |
| `story_configuration`           | Its story is erased   | [Nothing yet](#defects-to-fix) | STY-8, STY-40, STY-49          |
| `story_configuration_reference` | Its story is erased   | [Nothing yet](#defects-to-fix) | STY-40, STY-45, STY-49, STY-71 |
| `story_receipt`                 | Its story is erased   | [Nothing yet](#defects-to-fix) | STY-29, STY-40, STY-73         |

- **STY-40** A configuration revision, its references and the record of a request are never changed and never removed, except by an erasure (STY-49) or a removal that the law or safety requires (STY-71).
  Without it, work under way would be written from other settings, and a repeated request would lose its first answer. (for STY-P2, STY-P5)
- **STY-57** Stories is the only writer of its tables; another package may point a foreign key at a story or at one of its configuration revisions. (inspection)
  Without it, a member or a setting could change past the rules above. (for STY-P5, STY-P6)

## Invariants

- **STY-41** Changes of members, saves, and what Story Play admits and publishes on one story come one after the other, under one lock on the story, which `lockRoot` takes for Story Play and which decides no right ([lock order](../../../docs/system/data-integrity.md#invariants)).
  Without it, a passage could be admitted for somebody who was removed at that moment. (for STY-P5, STY-P6)
- **STY-44** For a missing story, for a person who is no member and for a member without the right, every operation gives the same answer.
  A member change that names somebody who is no member gives that answer too. (for STY-P6)
- **STY-46** A direction and a storyteller prompt come back exactly as they were given, the NUL character in a direction included, and are never cut. (for STY-P3)
- **STY-54** If a text or an identifier holds a broken character (half of a surrogate pair), or NUL anywhere but in a direction, it is refused and not repaired, except for STY-70. (for STY-P3)
- **STY-70** If the account id that a member change names holds a broken character or NUL, the change returns `invalid-input`. (not built)
  Without it, NUL gives an error of the database, and a broken character is stored as another one, so that the member is usually not found. (for STY-P11)
- **STY-47** The actor is handed over by the caller from the session, and is never taken from a request. (inspection) (for STY-P6)
- **STY-48** The direction, the storyteller prompt, the recorded requests and, to anybody but its owner, a draft are given only to trusted packages: neither the list nor a membership check carries them, and the right to read a story gives none to them ([what a response carries](../../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries)). (for STY-P6)
- **STY-58** If what is stored of a story is incomplete or does not fit together, the operation fails with an error, and does not report it as a refusal. (for STY-P11)
- **STY-62** If a creation, a save or a member change, or its actor, is malformed, it returns `invalid-input` with every issue, before any query. (for STY-P11)

## Bounds

- **STY-68** **Limit:** a direction, a storyteller prompt, a title, a client key, an account id, the references of a revision, a page of the list and a cursor stay within the values below; a request beyond one is refused, never cut. (for STY-P10)

| Policy value             | Value                                                                                        | Serves |
| ------------------------ | -------------------------------------------------------------------------------------------- | ------ |
| Direction                | 24,000 UTF-16 units ([a product limit](../../../docs/product/story/configuration.md#bounds)) | STY-68 |
| Storyteller prompt       | not blank, and the limit of a [profile's text](../storyteller/REQUIREMENTS.md#bounds)        | STY-68 |
| Title                    | 1 to 200 code points                                                                         | STY-68 |
| Title from a prompt      | at most 60 code points                                                                       | STY-77 |
| Client key               | 1 to 128 characters                                                                          | STY-68 |
| Account id               | 1 to 256 characters                                                                          | STY-68 |
| References of a revision | 4, each collection once                                                                      | STY-68 |
| Name of a reference      | 1 to 48 of `[a-z0-9-]`; stored, so a change needs a migration                                | STY-21 |
| Cursor                   | at most 512 characters                                                                       | STY-68 |
| Page of the list         | at most 50 stories, 20 when the caller names no number                                       | STY-68 |

## Best effort

None: nothing is attempted that may be lost; every operation either commits or fails.

## Concerns

| Concern                   | Answer                                                                       |
| ------------------------- | ---------------------------------------------------------------------------- |
| Authorization             | STY-6, STY-7, STY-15, STY-25, STY-26, STY-31, STY-44, STY-61, STY-79         |
| Untrusted input           | STY-8, STY-47, STY-54, STY-62, STY-63, STY-68, STY-70, STY-79                |
| Secrets and personal data | STY-31, STY-33, STY-48, STY-73                                               |
| Concurrent calls          | STY-17, STY-32, STY-41, STY-52, STY-61                                       |
| Repetition and retry      | STY-17, STY-29 to STY-31, STY-52, STY-53                                     |
| A dependency fails        | STY-13, STY-17, STY-29, STY-58                                               |
| Atomicity                 | STY-13, STY-14, STY-18, STY-37                                               |
| Retention and erasure     | STY-40, STY-49, STY-67, STY-71 and the [open questions](#open-questions)     |
| Telemetry                 | None: the package logs nothing, and the database package traces its queries. |
| Paid or external calls    | None: it calls only its database, directly and through its two providers.    |

## Not required

- Admitting, writing, publishing and reading passages, ending the work of somebody who lost a right, and recovery: [Story Play](../story-play/REQUIREMENTS.md). Money: [Usage](../../commerce/usage/REQUIREMENTS.md).
- What a collection holds and who may use it: [Document Collections](../../platform/document-collections/REQUIREMENTS.md). What it later does with a collection, such as retiring it, does not touch a reference (DC-79).
- What a profile says and who may select it: [Storyteller](../storyteller/REQUIREMENTS.md). Who is signed in: [AuthN](../../platform/authn/REQUIREMENTS.md). Restoring an account within its 30 days: [privacy and data](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted).
- How many stories a person may begin in a time: [the API](../../../apps/api/REQUIREMENTS.md).
- **Intended, not designed and not rejected.** What each needs from Stories is an [open question](#for-the-tech-lead-to-find-out):
  - inviting people into a story, seeing whose decision is awaited and catching up after an absence, with nothing decided for the absent person ([participation](../../../docs/product/story/participation.md#participants)); who pays in such a story belongs to [charges and spending](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much);
  - reading a story in public or sharing it privately, which never includes playing it;
  - [forks](../../../docs/product/story/continuity-and-history.md#forks) from an earlier passage, and stories under a [rules family](../../../docs/product/story/mechanics.md);
  - when a person last took part: kept for each person, set by an explicit act of theirs, never by a read or by somebody else;
  - searching, sorting and filtering the list, and looking at a story's details without entering it;
  - a title that the Storyteller proposes, a synopsis, tags and a cover image, which does not include paying for one;
  - archiving a story (`archived` is a reserved value that nothing sets) and deleting a single one, which first needs its [spending settled](../../../docs/system/financial-integrity.md#invariants).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** nothing here can be erased. The title, the Story Prompt and the storyteller prompt stay for good, in every revision, and the names of references are made from the titles of collections. [Story Play's erasure](../story-play/REQUIREMENTS.md#erasure) does not reach them, and the applications' database role may not change a revision. Target: they go with the story, [30 days after its account was deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted), and what others take part in stays. Decides: the tech lead, how. Waits: STY-P8, STY-49, STY-67.
- **Defect:** a save can replace a story's Story Prompt and its collections, although [a participant cannot rewrite them during the story](../../../docs/product/story/configuration.md#changing-the-configuration). No screen or route offers a save yet. A collection that a save adds, or takes at another edition, is admitted only if the actor may use it at that moment. Target: a save changes the profile and the note of guidance only. Decides: the tech lead, how. Waits: STY-P5, STY-56.
- **Defect:** a note of guidance cannot be kept, although it is [one of the two adjustments a participant has](../../../docs/product/storyteller/profiles-and-settings.md#adjusting-a-story), and the [erasure rules](../../../docs/system/privacy-and-data-lifecycle.md#erasure) count it among the settings. The other one, choosing another profile, works here and has no route. Decides: the tech lead, together with Story Play, where adjustments are held for a later increment. Waits: STY-55.
- **Defect:** nothing records that a right was taken away. When it is given back before Story Play's next check, the work that ran at that time goes on, although [it never revives](../../../docs/system/identity-and-access.md#story-membership). No route changes a right yet. Decides: the tech lead, how, before a story can have two members. Waits: STY-43.
- **Defect:** a member change for an account id with a broken character or NUL is not refused, and reaches the database. Decides: the tech lead, how. Waits: STY-70.
- **Defect:** a person who has just been removed can still get a passage that is published a moment later, because a participant's read and the check before it do not see one state. It is a defect of [Story Play](../story-play/REQUIREMENTS.md#defects-to-fix) (SP-99).
- **Defect:** an account id with a NUL character is accepted in a change of membership and would fail as an error of the database. No route sends one today. Decides: the tech lead, how ([#164](https://github.com/DenisSkulovic/offscreen-rpg/issues/164)).

### Questions for the owner

- **Needs clarification:** who may adjust a story that several people share, that is, choose another Storyteller or give it a note of guidance? The [product page](../../../docs/product/storyteller/profiles-and-settings.md#adjusting-a-story) says a participant; today it is only somebody who administers the story, which for a story of one person is the same. Recommended: only those who administer it, because it changes the story for everybody; they can give others that right. The product page is changed first. Decides: the owner. Waits: STY-18, STY-55.
- **Needs clarification:** who looks after a shared story when the account of the last person who administers it is gone? Recommended: the story stays, as a collection without an Owner does. The others go on reading and playing as before, nobody takes over by themselves, and an operator can name somebody new. The product page is changed first. Decides: the owner. Waits: STY-67.

Who may ask for an erasure, how that is checked, and whether a person can delete a single story are open [for the whole system](../../../docs/system/privacy-and-data-lifecycle.md#not-required).

### For the tech lead to find out

- **Needs clarification:** what does a passage get, and what does the story show, when a collection it uses had to be [removed by law or for safety](../../../docs/product/policies/privacy-and-data.md#invariants)? The text goes from the edition itself (DC-169), and the reference here stays and says so. Decides: the tech lead, together with Document Collections and Story Play. Waits: STY-71.
- **Needs clarification:** what do the intended capabilities under [Not required](#not-required) need from Stories? A fork needs a new story with the settings of an earlier passage, and a second member needs an invitation, which no operation here gives. Decides: the tech lead with each design. Waits: STY-27.
- **Needs clarification:** how fast are a creation, a capture and the list? Nothing was measured. Decides: the tech lead, with a measurement at the [design load](../../../docs/system/performance-and-capacity.md#design-load). Waits: an objective under Bounds.
