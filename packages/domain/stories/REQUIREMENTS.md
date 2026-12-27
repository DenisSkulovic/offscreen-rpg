# packages/domain/stories requirements

- **ID prefix:** `STY`
- **Kind:** server package
- **Owns:** a story's lasting identity, who may administer, read and play it, its settings with every earlier revision of them, the exact versions of the profile and the collections it uses, the record that keeps a repeated request from counting twice, and unfinished Story Prompts.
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
- **STY-P7** **A person finds what they began.** The list shows a person's own stories by title, and no others, and says which have ended. An unfinished Story Prompt waits as a draft, for that person alone. Endings and drafts are not built yet.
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
| `receipts.readCreation`                                                          | method   | STY-4, STY-51                                  |
| `configurations.save`                                                            | method   | STY-10, STY-18, STY-19, STY-32, STY-55, STY-56 |
| `captures.readForAdmission`                                                      | method   | STY-23, STY-71                                 |
| `members`: `requireCurrentLocked`, `requireCurrent`                              | methods  | STY-25, STY-61                                 |
| `members`: `setCapabilities`, `remove`                                           | methods  | STY-26, STY-60                                 |
| `stories`: `readTitle`, `readLibraryId`, `readConfigurationRevision`, `lockRoot` | methods  | STY-6, STY-7, STY-41                           |
| `toStoryScope`                                                                   | function | STY-72                                         |
| `stories.listForMember`                                                          | method   | STY-28, STY-63                                 |
| `./schemas`: the limits, the title of an unnamed story, the shapes of the list   | schemas  | STY-3, STY-28, STY-68                          |
| `./db`: the five tables, their value lists and two limits                        | tables   | STY-2, STY-57                                  |

### Errors

| Error                                              | Means                                                                                       | What changed                              | Statements            |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------- | --------------------- |
| `invalid-input` with issues                        | A field or the actor is malformed or beyond its limit                                       | Nothing                                   | STY-62                |
| `not-available`, for a creation with its subject   | The profile or a collection cannot be used, or the actor may not know that the story exists | Nothing                                   | STY-5, STY-31, STY-44 |
| `copy-first`                                       | The profile is somebody else's and has to be copied first                                   | Nothing                                   | STY-15                |
| `operation-conflict`; `conflict` of `readCreation` | The client key belongs to another request                                                   | Nothing                                   | STY-51, STY-52        |
| `stale-revision` with the current one              | The settings have been adjusted in the meantime                                             | Nothing                                   | STY-32                |
| `last-admin`                                       | The change would leave nobody who administers the story                                     | Nothing                                   | STY-60                |
| `invalid-cursor`                                   | The place in the list is malformed or somebody else's                                       | Nothing: a read                           | STY-63                |
| `StoryCreationRefused`, thrown with its outcome    | A creation was refused after it had begun to write                                          | Nothing                                   | STY-14                |
| `AuthorityDenied`, thrown                          | The person may not read, or may not play                                                    | Nothing                                   | STY-25                |
| A plain error                                      | What is stored does not fit together                                                        | Nothing                                   | STY-58                |
| The database's own error                           | A statement or the connection failed                                                        | Unknown when the commit's answer was lost | STY-17, STY-29        |

### Configuration

None: the package reads no setting; its database arrives with each call, and a host may hand it Storyteller's `pins` (STY-1).

## Required behavior

### Beginning a story

- **STY-11** When a signed-in person begins a story, they give a client key, a title, a profile (an exact revision or `default`), a direction (the Story Prompt), the ids of reference collections, which may be none, and optionally a storyteller prompt.
  The answer names the story and its first configuration revision. (for STY-P1)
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
- **STY-30** Whether a request is the same is decided on the whole request as the caller made it, and never on a digest alone.
  Which versions Stories resolved from it is not compared.
  Without it, a newer default profile would turn a repeated start into a conflict. (for STY-P2)
- **STY-52** If a client key arrives again with a different request, the answer is `operation-conflict` and nothing changes, also when the two run at the same moment. (for STY-P2)
- **STY-31** A repeated creation is answered only to a current member, and a repeated save only to a current administrator.
  Anybody else gets `not-available`, which names no subject and does not say that there was a conflict. (for STY-P6)
- **STY-4** When a caller gives an actor and a client key, `readCreation` answers `replayed` with the story if the actor began one under that key and is still a member, and otherwise `none`.
  It resolves and writes nothing. (for STY-P2)
- **STY-51** Where the caller also gives `readCreation` the request, it answers `conflict` if that is not the request the story was begun with. (no reason found)
- **STY-53** A request recorded in the present format, or in a later one, keeps its answer after any change to how requests are compared: what replayed still replays, and what conflicted still conflicts. (for STY-P2)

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
  If it names a direction or references other than those the story was begun with, it is refused and changes nothing. (not built) (for STY-P5)
- **STY-55** When a participant gives the Storyteller a note of guidance, the next revision keeps it word for word, and the direction stays as it was ([adjusting a story](../../../docs/product/storyteller/profiles-and-settings.md#adjusting-a-story)). (not built) (for STY-P3, STY-P5)

### The settings a passage is written with

- **STY-23** When Story Play has locked a story, it gets the current revision, or an earlier one unchanged by later adjustments: the direction, the profile revision with its instructions and exact skill versions, the storyteller prompt or none, the story's Library, and each reference with its name, collection, edition and both together as `<collection id>@<edition>`. (for STY-P5, STY-P11)

### Who takes part

- **STY-25** To administer, to read and to play are three separate rights of a member; none includes another ([story membership](../../../docs/system/identity-and-access.md#story-membership)).
  If a person is no member, or lacks the right to `read` or to `play` that is asked for, the check throws `AuthorityDenied`, the same for both. (for STY-P6)
- **STY-59** `AuthorityDenied` carries the marker `Symbol.for('offscreen.authority-denied')`. (no reason found)
- **STY-26** A current administrator can set the three rights of a member, and can remove a member. (for STY-P6)
- **STY-60** If a change that a member makes would leave the story without an administrator, it returns `last-admin` and changes nothing.
  Without it, one mistaken change would leave nobody who can take a right away. (for STY-P6)
- **STY-27** Until people can be invited, only the creation of a story makes somebody its member. (for STY-P6)
- **STY-61** Once a right or a membership has been taken away, no later check grants it until an administrator gives it back.
  A check that locks the member, or that runs while the story is locked, comes wholly before or after such a loss: the loss waits until the transaction of the check has ended. (for STY-P6)
- **STY-43** When a right was taken away and given back, or a member was removed and admitted again, Story Play can still tell that this happened, so that work begun before it stays ended ([SP-85](../story-play/REQUIREMENTS.md#publication)). (not built) (for STY-P6)

### Finding a story

- **STY-28** An actor gets the list of the stories they may read and of no others, newest membership first, page by page.
  Each entry has the story's id, its title, and whether the actor may read and play it. (for STY-P7)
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

- **STY-49** When a story or a draft is erased, no word of it stays here, in any revision or recorded request: title, direction, storyteller prompt, note, names of references.
  Nothing gives an erased word back later.
  Only identities, digests, states and the like may remain, and the answer names them.
  Stories does this itself and does not depend on Story Play. (not built) (for STY-P8)
- **STY-67** When the account of a member is deleted, a story with other members stays for them as it is; only that person's membership goes ([requests about personal data](../../../docs/product/policies/privacy-and-data.md#requests-about-personal-data)). (not built) (for STY-P8)

### Public surface

- **STY-1** `@offscreen/stories` exports at runtime exactly `AuthorityDenied`, `StoryCreationRefused` and `createStoryServices`.
  The created services are exactly those under [Offers](#offers), and none holds a database.
  Where the host hands over Storyteller's service for exact profile revisions (`pins`), every one is read through it. (for STY-P11)
- **STY-2** `@offscreen/stories/db` exports at runtime exactly the five tables under [Owned data](#owned-data), and `MAX_DIRECTION_UNITS`, `MAX_ENCODED_DIRECTION_CHARS`, `RECEIPT_ACTIONS` and `STORY_LIFECYCLES`. (for STY-P11)
- **STY-3** `@offscreen/stories/schemas` exports at runtime exactly `STORY_LIMITS`, `STORY_LIST_LIMITS`, `UNTITLED_STORY_TITLE`, `listStoriesQuerySchema`, `memberStoryPageSchema` and `memberStorySchema`, and a browser can load it. (for STY-P11)

## Services

Stories is these seven services, and an eighth when drafts are built ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). More than four, because different consumers call them in different transactions: Story Play's launch creates a story inside its own transaction (`StoryCreationService`), its start asks about an earlier creation before anything is resolved (`RequestReceiptService`), admission captures settings while it holds the story (`AdmissionCaptureService`), every command and read checks membership (`MembershipService`) and reads or locks the story (`StoryReadingService`), and a settings save has a transaction of its own (`ConfigurationService`) and shares the choice of exact versions with creation (`ConfigurationChoiceService`).

| Service                      | Responsible for                                                               | Statements                                         | May call                                              | Not its job                   |
| ---------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------- | ----------------------------- |
| `StoryCreationService`       | Creating a story, all or nothing                                              | STY-11 to STY-14                                   | `RequestReceiptService`, `ConfigurationService`       | Later configuration changes   |
| `RequestReceiptService`      | Recognising a repeated request and returning its first result                 | STY-4, STY-17, STY-29 to STY-31, STY-51 to STY-53  | none                                                  | Writing a story or a revision |
| `ConfigurationService`       | Saving a story's settings as a new revision, the first one included           | STY-8 to STY-10, STY-18, STY-32, STY-55, STY-56    | `RequestReceiptService`, `ConfigurationChoiceService` | Creating the story            |
| `ConfigurationChoiceService` | Turning the chosen profile and references into exact versions                 | STY-5, STY-15, STY-16, STY-19, STY-21, STY-45      | none                                                  | Writing the revision          |
| `AdmissionCaptureService`    | Giving a turn the exact settings it runs with                                 | STY-23                                             | none                                                  | Choosing or changing settings |
| `MembershipService`          | Who may administer, read or play                                              | STY-25 to STY-27, STY-43, STY-59 to STY-61, STY-70 | none                                                  | Invitations                   |
| `StoryReadingService`        | A story's title, Library, current configuration revision, story list and lock | STY-6, STY-7, STY-28, STY-63, STY-65               | none                                                  | Deciding who may read         |
| `DraftService` (not built)   | Unfinished Story Prompts                                                      | STY-33, STY-34, STY-36, STY-37                     | none                                                  | Started stories               |

Every other statement holds for the package as a whole.

## Files

Stories is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder              | Holds                                                                                          | May import from                         |
| ------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------- |
| `./`                | The public surface and the wiring                                                              | every folder                            |
| `db/`               | The table declarations                                                                         | none                                    |
| `schemas/`          | The browser-safe definitions                                                                   | none                                    |
| `story/`            | The story root: its rows, its reads and list, and the values every operation on a story shares | `db/`, `schemas/`                       |
| `members/`          | Who may administer, read or play a story                                                       | `db/`, `story/`                         |
| `receipts/`         | What a request left on record, and recognising it again                                        | `db/`, `story/`, `members/`             |
| `configuration/`    | A story's settings: its revisions and what a turn captures of one                              | `db/`, `story/`, `receipts/`            |
| `creating-a-story/` | Bringing a new story into being                                                                | `story/`, `receipts/`, `configuration/` |

| File                                            | Its job                                                                                                                   | Must not hold                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `index.ts`                                      | The package's public surface                                                                                              | Wiring, which is `stories.module.ts`                                                    |
| `stories.module.ts`                             | The one factory, which connects the services                                                                              | Operations, which are the services                                                      |
| `db/stories.table.ts`                           | The five tables, their constraints and persisted constants                                                                | Queries, which are the repositories                                                     |
| `schemas/stories.schema.ts`                     | Story limits, the fallback title and the story list shapes, Zod only                                                      | Server request shapes, which are `story/operation.schema.ts`                            |
| `story/story.repository.ts`                     | The story root rows with their current revision, the owner row written with a new root, and the member's story list query | Changes to members, which are `members/member.repository.ts`                            |
| `story/story-reading.service.ts`                | `StoryReadingService`: title, Library id, current configuration revision, root lock and story list                        | Deciding who may read, which is `members/membership.service.ts`                         |
| `story/list-cursor.rules.ts`                    | The opaque list position bound to its actor                                                                               | The page query, which is `story/story.repository.ts`                                    |
| `story/story-scope.rules.ts`                    | The name of the scope a story manages its Library in                                                                      | Creating the Library, which is `creating-a-story/story-creation.service.ts`             |
| `story/story-title.rules.ts`                    | What title a blank one reads as                                                                                           | Title limits, which are `story/operation.schema.ts`                                     |
| `story/well-formed.rules.ts`                    | Whether text is well-formed Unicode, and without NUL                                                                      | Length bounds, which are `story/operation.schema.ts`                                    |
| `story/story.types.ts`                          | The result values of creation and save, and the refusals they share                                                       | Errors that are thrown, which are `story/story.errors.ts`                               |
| `story/story.errors.ts`                         | `StoryCreationRefused`                                                                                                    | A save's refusal, which is `configuration/configuration.errors.ts`                      |
| `story/operation.schema.ts`                     | The accepted shapes of a creation, a save, a client key and an actor                                                      | Member change shapes, which are `members/participant.schema.ts`                         |
| `story/invalid-input.mapper.ts`                 | A schema error as the issues a refusal lists                                                                              | Validation, which is `story/operation.schema.ts`                                        |
| `members/membership.service.ts`                 | `MembershipService`: capability checks, capability changes and removal, never the last administrator                      | Writing the first member, which is `story/story.repository.ts`                          |
| `members/member.repository.ts`                  | Reads, locks and changes of member rows                                                                                   | The list of a member's stories, which is `story/story.repository.ts`                    |
| `members/member.rules.ts`                       | Whether a member row grants a capability                                                                                  | Locking the row, which is `members/membership.service.ts`                               |
| `members/participant.errors.ts`                 | `AuthorityDenied`                                                                                                         | Result values, which are `members/membership.service.ts`                                |
| `members/participant.schema.ts`                 | The accepted shapes of a capability check and a member change                                                             | Creation and save shapes, which are `story/operation.schema.ts`                         |
| `receipts/request-receipt.service.ts`           | `RequestReceiptService`: replay or conflict of a creation or a save after current authority, and writing its receipt      | Building the intent of a new request, which the operation's own service does            |
| `receipts/receipt.repository.ts`                | Reads and writes of receipt rows                                                                                          | Comparing intents, which is `receipts/identity.rules.ts`                                |
| `receipts/identity.rules.ts`                    | Derived identifiers, canonical intent, digest and intent equality                                                         | Comparing a partial request, which is `receipts/creation.rules.ts`                      |
| `receipts/creation.rules.ts`                    | Whether a creation request agrees with a stored intent, field by field                                                    | Whole-intent equality, which is `receipts/identity.rules.ts`                            |
| `configuration/configuration.service.ts`        | `ConfigurationService`: a save as one transaction, the next revision and a story's first                                  | Resolving profiles or sources, which is `configuration/configuration-choice.service.ts` |
| `configuration/configuration.repository.ts`     | Revision and reference rows                                                                                               | The story's current revision, which is `story/story.repository.ts`                      |
| `configuration/configuration-choice.service.ts` | `ConfigurationChoiceService`: the profile pin and reference editions a choice means, admitted for the actor               | Writing revisions, which is `configuration/configuration.service.ts`                    |
| `configuration/admission-capture.service.ts`    | `AdmissionCaptureService`: the exact configuration of one revision                                                        | Changing a revision, which is `configuration/configuration.service.ts`                  |
| `configuration/reference.rules.ts`              | Which references are carried, which are new, and their order                                                              | Alias spelling, which is `configuration/alias.rules.ts`                                 |
| `configuration/alias.rules.ts`                  | A path-safe alias from a title, unique within a revision                                                                  | Which references get one, which is `configuration/reference.rules.ts`                   |
| `configuration/direction.mapper.ts`             | The direction to and from its stored text                                                                                 | Its length bound, which is `story/operation.schema.ts`                                  |
| `configuration/configuration.errors.ts`         | The refusal that rolls a written save back                                                                                | The creation refusal, which is `story/story.errors.ts`                                  |
| `creating-a-story/story-creation.service.ts`    | `StoryCreationService`: the order of one creation, its savepoint and its own transaction                                  | Receipt comparison, which is `receipts/request-receipt.service.ts`                      |

## Owned data

The columns are in [the table declarations](src/db/stories.table.ts); the migrations are in [`tools/db-migrations`](../../../tools/db-migrations/README.md).

| Data                            | Kept until            | Erased by                      | Statements                     |
| ------------------------------- | --------------------- | ------------------------------ | ------------------------------ |
| `story`                         | It is erased          | [Nothing yet](#defects-to-fix) | STY-13, STY-18, STY-49         |
| `story_member`                  | The member is removed | `members.remove`               | STY-26, STY-67                 |
| `story_configuration`           | Its story is erased   | [Nothing yet](#defects-to-fix) | STY-8, STY-40, STY-49          |
| `story_configuration_reference` | Its story is erased   | [Nothing yet](#defects-to-fix) | STY-40, STY-45, STY-49, STY-71 |
| `story_receipt`                 | Its story is erased   | [Nothing yet](#defects-to-fix) | STY-29, STY-40, STY-49         |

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
| Authorization             | STY-6, STY-7, STY-15, STY-25, STY-26, STY-31, STY-44, STY-61                 |
| Untrusted input           | STY-8, STY-47, STY-54, STY-62, STY-63, STY-68, STY-70                        |
| Secrets and personal data | STY-31, STY-33, STY-48                                                       |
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
  - editing a title, a synopsis, tags and a cover image, which does not include paying for one;
  - archiving a story (`archived` is a reserved value that nothing sets) and deleting a single one, which first needs its [spending settled](../../../docs/system/financial-integrity.md#invariants).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** nothing here can be erased. The title, the Story Prompt and the storyteller prompt stay for good, in every revision and once more in the recorded request, and the names of references are made from the titles of collections. [Story Play's erasure](../story-play/REQUIREMENTS.md#erasure) does not reach them, and the applications' database role may change neither a revision nor a recorded request. Target: they go with the story, [30 days after its account was deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted), and what others take part in stays. Decides: the tech lead, how. Waits: STY-P8, STY-49, STY-67.
- **Defect:** a save can replace a story's Story Prompt and its collections, although [a participant cannot rewrite them during the story](../../../docs/product/story/configuration.md#changing-the-configuration). No screen or route offers a save yet. A collection that a save adds, or takes at another edition, is admitted only if the actor may use it at that moment. Target: a save changes the profile and the note of guidance only. Decides: the tech lead, how. Waits: STY-P5, STY-56.
- **Defect:** a note of guidance cannot be kept, although it is [one of the two adjustments a participant has](../../../docs/product/storyteller/profiles-and-settings.md#adjusting-a-story), and the [erasure rules](../../../docs/system/privacy-and-data-lifecycle.md#erasure) count it among the settings. The other one, choosing another profile, works here and has no route. Decides: the tech lead, together with Story Play, where adjustments are held for a later increment. Waits: STY-55.
- **Defect:** nothing records that a right was taken away. When it is given back before Story Play's next check, the work that ran at that time goes on, although [it never revives](../../../docs/system/identity-and-access.md#story-membership). No route changes a right yet. Decides: the tech lead, how, before a story can have two members. Waits: STY-43.
- **Defect:** every story has the same title, `Untitled story`, which Story Play gives it and nothing changes, while a person is to [choose among their stories by title](../../../docs/product/experience/stories-home.md#my-stories). Decides: the owner, [where the name comes from](#questions-for-the-owner). Waits: STY-P7.
- **Defect:** each page of the list reads and sorts all memberships of the person, although [no request is served by an unbounded read](../../../docs/system/performance-and-capacity.md#invariants). Nothing limits how many stories a person has. Decides: the tech lead, how. Waits: STY-P10.
- **Defect:** a member change for an account id with a broken character or NUL is not refused, and reaches the database. Decides: the tech lead, how. Waits: STY-70.
- **Defect:** a person who has just been removed can still get a passage that is published a moment later, because a participant's read and the check before it do not see one state. It is a defect of [Story Play](../story-play/REQUIREMENTS.md#defects-to-fix) (SP-99).
- **Defect:** when the database refuses a statement, its error can hold the Story Prompt that was being stored. It is a defect of [db](../../foundation/db/REQUIREMENTS.md#open-questions) (DB-67) for every package.

### Questions for the owner

- **Needs clarification:** where does the name of a story come from? Beginning a story asks for none, and every story is called `Untitled story`, so a person with several cannot tell them apart in the list. Recommended: the first words of the Story Prompt are the name, and the person can change it at any time. Decides: the owner. Waits: STY-P7, STY-6.
- **Needs clarification:** who may adjust a story that several people share, that is, choose another Storyteller or give it a note of guidance? The [product page](../../../docs/product/storyteller/profiles-and-settings.md#adjusting-a-story) says a participant; today it is only somebody who administers the story, which for a story of one person is the same. Recommended: only those who administer it, because it changes the story for everybody; they can give others that right. The product page is changed first. Decides: the owner. Waits: STY-18, STY-55.
- **Needs clarification:** who looks after a shared story when the account of the last person who administers it is gone? Recommended: the story stays, as a collection without an Owner does. The others go on reading and playing as before, nobody takes over by themselves, and an operator can name somebody new. The product page is changed first. Decides: the owner. Waits: STY-67.

Who may ask for an erasure, how that is checked, and whether a person can delete a single story are open [for the whole system](../../../docs/system/privacy-and-data-lifecycle.md#not-required).

### For the tech lead to find out

- **Needs clarification:** two things have no user. `readCreation` can compare a whole request, but Story Play asks only whether the key was used. The marker on `AuthorityDenied` was made for the agent package, which no longer reads it; the API and Story Play recognize the class. Both go, with their code, in a change of their own. Decides: the tech lead. Waits: STY-51, STY-59.
- **Needs clarification:** who uses the check that locks a member, and the shapes of the list in `./schemas`? Only tests do: Story Play checks while it holds the story, and has a list shape of its own. Decides: the tech lead, with the first story of two members. Waits: STY-3, STY-61.
- **Needs clarification:** what does a passage get, and what does the story show, when a collection it uses had to be [removed by law or for safety](../../../docs/product/policies/privacy-and-data.md#invariants)? The text goes from the edition itself (DC-169), and the reference here stays and says so. Decides: the tech lead, together with Document Collections and Story Play. Waits: STY-71.
- **Needs clarification:** what do the intended capabilities under [Not required](#not-required) need from Stories? A fork needs a new story with the settings of an earlier passage, and a second member needs an invitation, which no operation here gives. Decides: the tech lead with each design. Waits: STY-27.
- **Needs clarification:** how fast are a creation, a capture and the list? Nothing was measured. Decides: the tech lead, with a measurement at the [design load](../../../docs/system/performance-and-capacity.md#design-load). Waits: an objective under Bounds.
