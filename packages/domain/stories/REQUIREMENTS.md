# Stories requirements

The requirement set of `@offscreen/stories`, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). Statement ID prefix `STY`. It states what must hold, not how the current code does it. Product intent stays with its product owners ([first contact](../../../docs/product/experience/first-contact.md), [profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md), [stories home](../../../docs/product/experience/stories-home.md)); shared authorization and privacy policy stays in [identity and access](../../../docs/system/identity-and-access.md) and [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md). Realization, mechanisms and known gaps are in the [package README](README.md).

`(not built)` marks selected intent without an implementation. **Needs clarification** marks an unresolved matter; the behavior it describes stays until its owner settles it. **Policy** marks a selected value or technical choice that stays until it is changed with evidence through its owner.

## Purpose

Stories owns a story's persistent identity, who may administer, read or play it, its immutable creative configuration, and the exact source editions it adopted. Its consumers are Story Play (launch, admission capture, participation checks and story serialization), the API (story list and creative-option constants), the Stories web package (browser-safe shapes), Agents (the denial marker) and the migration registry (tables).

## Required behavior

**Story creation.**

- **STY-11** An authenticated actor creates a story with one request: a client key, a title, the profile (a named exact revision, or the literal `default`), a direction (the Story Prompt), a bounded number of reference collection ids and, optionally, a storyteller prompt.
- **STY-12** A story keeps the text it was begun with, never the preset or template that offered it: no origin of any kind is stored or compared.
- **STY-13** On success the story (lifecycle `active`), its first member (the actor, with administer, read and play), its first configuration, its own managed collection (owned by Document Collections, one per story) and the creation receipt exist together, or none of them does.
- **STY-14** Creation composes into a caller-owned transaction; Story Play's launch uses it that way. Outcomes decided before any write are returned as values. A refusal after a provisional write leaves none of the creation's writes committable, even if the caller catches it, and reaches the caller as the exported `StoryCreationRefused`.
- **STY-15** The profile revision must be selectable by the actor now. Another user's custom profile is refused as `copy-first`; an unavailable one as `not-available`.
- **STY-16** Stories resolves `default` to the current default profile revision and each reference collection to its current edition when the story is created, and stores the results as the configuration's pins. Each reference is adopted through Document Collections' adoption of the current edition (DC-101), which reads the edition and its title under the source's lock for the actor; Stories reads none of Document Collections' tables to learn either. A refusal, or a collection with no edition, is `not-available` and creates nothing.
- **STY-17** The story's identity is stable for the actor's client key: a retried request, including after an uncertain acknowledgement, names the same story and never creates a second one.
- **STY-4** `receipts.readCreation(tx, actor, key, request?)` compares, inside a caller-owned transaction, the caller's request with the intent the actor's creation under that client key stored, without resolving anything and without writing. A request names the title, the profile as chosen, the direction, the reference collection ids and the storyteller prompt, if any. After the current-membership check it answers `replayed` with the story id, `conflict`, or `none` when no creation used the key, the key is not valid or the actor is no longer a member. Without a request it answers only whether the key was used (`replayed`) or not. Its consumer is Story Play's start ([SP-18, SP-22](../story-play/REQUIREMENTS.md#starting-a-story)).
- **STY-5** A creation refused as `not-available` names what was not available: the `profile`, or a `reference` with its position in the request. A removed member's replay names neither. Its consumer is Story Play's refusal mapping ([SP-12, SP-39](../story-play/REQUIREMENTS.md#starting-a-story)).
- **STY-6** `stories.readTitle(tx, storyId)` answers, inside the caller's transaction, the story's title (a blank title reads as `Untitled story`) or `undefined` when no such story exists. It decides no authority: the caller checks current participation first (see Participation). Its consumer is Story Play's story view ([SP-90](../story-play/REQUIREMENTS.md#reading-a-story)), which gives the story's title.
- **STY-7** `stories.readLibraryId(tx, storyId)` answers, inside the caller's transaction, the id of the story's Library (its managed collection) or `undefined` when no such story exists. It takes no lock and decides no authority: the caller checks current participation first (see Participation). Its consumer is Story Play's Library reads ([SP-96](../story-play/REQUIREMENTS.md#reading-a-story)), which find the Library to read and answer not found for a story erased meanwhile.
- **STY-50** `stories.readConfigurationRevision(tx, storyId)` answers the number of the story's current configuration revision, or `undefined` when no such story exists, in the caller's transaction, without a lock and without deciding authority ([SP-236](../story-play/REQUIREMENTS.md#the-storytellers-step)).

**Configuration revisions.**

- **STY-18** A current administrator saves a new configuration by naming the revision it is based on, a client key, the direction, the references and, optionally, a new profile revision. The save succeeds only if that revision is still current; otherwise it is `stale-revision` and reports the current one. Every saved configuration is a new immutable revision, and a story always has exactly one current revision.
- **STY-19** An unchanged profile revision and an unchanged reference (same collection and edition) carry forward without an upstream recheck. A changed profile or a new or changed reference needs current eligibility, as at creation.
- **STY-20** Removing a reference detaches its source from later configurations only. A reference held by an earlier revision is not permission to reattach that source or to move its pinned edition into another story.
- **STY-21** Each reference has a server-chosen, path-safe alias, unique within its revision and unchanged for as long as the reference is carried.
- **STY-22** A creative change governs only work admitted after it, and an admission keeps the revision it captured ([adjusting a story](../../../docs/product/storyteller/profiles-and-settings.md#adjusting-a-story)). Configuration editing is an intended capability with no participant route (not built).

- **STY-8** A configuration holds the direction, the profile pin, the storyteller prompt if the participant edited one, and the references, and nothing else that shapes the writing. A request that carries any other creative field is refused.

- **STY-9** The storyteller prompt is the text that replaces the pinned profile's body for this story. It is kept exactly and never truncated or repaired; it is within the bound of a profile body ([Storyteller](../storyteller/REQUIREMENTS.md#bounds)), and a text outside it is refused as `invalid-input` before any write. Absent means the profile's own body. A creation without one has the same intent as before this field existed, so receipts stored earlier still replay.
- **STY-10** A saved configuration carries the storyteller prompt forward unchanged while its profile is the same, including a newer revision of it, and drops it when another profile is chosen.

**Admission capture.**

- **STY-23** Inside a Story Play transaction that already holds the story's serialization, Stories returns the exact configuration of the current revision or of a named admitted revision:

  - the direction verbatim;
  - the profile revision with its body and exactly its skill versions;
  - the storyteller prompt, or that there is none;
  - the story's Library id, the managed collection that holds its documents;
  - each reference with its edition, alias and adoption identity.

  Inconsistent stored data is an integrity failure, never a client outcome.

**Participation.**

- **STY-24** Administer, read and play are distinct capabilities of a member. Membership is not a grant to spend or to choose for another member.
- **STY-25** The current-participant check for `read` or `play` refuses an absent member and a member without the capability identically, as `AuthorityDenied`.
- **STY-26** A current administrator may set a member's capabilities or remove a member. A missing story, a non-member, a non-administrator actor and a missing target all get `not-available`. The last administrator can be neither removed nor stripped of administration (`last-admin`).
- **STY-27** Only creation adds a member today. Invitations are held. Capability changes and removal have no participant route (not built).

**Discovery.**

- **STY-28** An actor lists the stories they may read, newest membership first, in pages. The cursor is opaque and bound to the actor. It is a position only, never a grant; a malformed cursor or one issued to another actor is `invalid-cursor`. An item carries the story id, the title (a blank title reads as `Untitled story`) and the actor's read and play capabilities.

**Idempotency.**

- **STY-29** Each creation and each save is identified by actor, action and client key. A repeat with an equal complete request intent replays the original result (story and revision), marked as replayed. A different intent under the same key is `operation-conflict`, including when the two requests run concurrently. A creation's replay compares the whole stored intent, as a save's does. A creation's intent is the request as the caller made it: the title, the profile as chosen (a named pin or `default`), the reference collection ids in order, the direction and the storyteller prompt, if any. The pins and editions Stories resolved are stored results, not part of the intent, so a later change to the default profile or to a source's current edition never turns a repeat into a conflict. The same key under the other action is an independent operation.
- **STY-30** Replay equality is decided on the complete intent. A shortcut such as a digest may only speed up a comparison, never decide it.
- **STY-31** A replay comes only after current authority: a creation replay needs current membership, a save replay current administration. A removed member learns nothing, not even a conflict. The membership check precedes the replay answer and the replay precedes every resolution of `default`, edition and eligibility.
- **STY-32** Concurrent identical creations produce one story. Concurrent saves on one story produce at most one new revision per base revision.

**Drafts.** (not built) Constrained by [drafts](../../../docs/product/experience/story-creation.md#drafts) and [stories home](../../../docs/product/experience/stories-home.md#my-stories).

- **STY-33** (not built) A participant can save an unfinished Story Prompt as a draft of their own account, and later read, replace or delete it. A draft is never a story: it has no passage, no member other than its owner and no spending.
- **STY-34** (not built) A draft keeps its text exactly, within the Story Prompt bound, and is refused, unchanged, above it.
- **STY-35** (not built) A participant lists only their own drafts; another account's draft, or a missing one, gets the same not-found answer.
- **STY-36** (not built) Saving a draft twice with the same client key replays the first save; a save based on an older version of the draft is refused, never merged.
- **STY-37** (not built) Starting a story from a draft removes the draft in the same transaction as the story's creation, so one start never leaves both or neither.
- **STY-38** (not built) Drafts are personal data within [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md).

**Public surface.**

- **STY-1** `@offscreen/stories` exports at runtime exactly `AuthorityDenied`, `StoryCreationRefused` and `createStoryServices`. Nothing else is exported. The operations are methods of the services `createStoryServices()` creates, none of which holds a database; a host that gives it Storyteller's `pins` has every pinned revision read through them:
  - in a transaction or on a client the caller holds: `creation.createInTransaction`, `receipts.readCreation`, `captures.readForAdmission`, `members.requireCurrentLocked` and `members.requireCurrent`, `stories.lockRoot`, `stories.readTitle`, `stories.readLibraryId`, `stories.readConfigurationRevision` and `stories.listForMember`;
  - in a transaction of their own, on the database given as their first argument: `creation.create`, `configurations.save`, `members.remove` and `members.setCapabilities`.
- **STY-2** `@offscreen/stories/db` exports at runtime exactly the tables `story`, `storyConfiguration`, `storyConfigurationReference`, `storyMember` and `storyReceipt`, and the constants `MAX_DIRECTION_UNITS`, `MAX_ENCODED_DIRECTION_CHARS`, `RECEIPT_ACTIONS` and `STORY_LIFECYCLES`. Nothing else is exported.
- **STY-3** `@offscreen/stories/schemas` exports at runtime exactly `STORY_LIMITS`, `STORY_LIST_LIMITS`, `UNTITLED_STORY_TITLE`, `listStoriesQuerySchema`, `memberStoryPageSchema` and `memberStorySchema`. Nothing else is exported.

## Services

Stories is these seven services, and an eighth when drafts are built ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). More than four, because different consumers call them in different transactions: Story Play's launch creates a story inside its own transaction (`StoryCreationService`), its start asks about an earlier creation before anything is resolved (`RequestReceiptService`), admission captures settings while it holds the story (`AdmissionCaptureService`), every command and read checks membership (`MembershipService`) and reads or locks the story (`StoryReadingService`), and a settings save has a transaction of its own (`ConfigurationService`) and shares the choice of exact versions with creation (`ConfigurationChoiceService`). A statement no row names holds for the package as a whole, as do the bounds.

| Service                      | Responsible for                                                               | Statements                            | May call                                              | Not its job                   |
| ---------------------------- | ----------------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------- | ----------------------------- |
| `StoryCreationService`       | Creating a story, all or nothing                                              | STY-11 to STY-14                      | `RequestReceiptService`, `ConfigurationService`       | Later configuration changes   |
| `RequestReceiptService`      | Recognising a repeated request and returning its first result                 | STY-4, STY-17, STY-29 to STY-32       | none                                                  | Writing a story or a revision |
| `ConfigurationService`       | Saving a story's settings as a new revision, the first one included           | STY-8 to STY-10, STY-18, STY-20       | `RequestReceiptService`, `ConfigurationChoiceService` | Creating the story            |
| `ConfigurationChoiceService` | Turning the chosen profile and references into exact versions                 | STY-5, STY-15, STY-16, STY-19, STY-21 | none                                                  | Writing the revision          |
| `AdmissionCaptureService`    | Giving a turn the exact settings it runs with                                 | STY-22, STY-23                        | none                                                  | Choosing or changing settings |
| `MembershipService`          | Who may administer, read or play                                              | STY-24 to STY-27                      | none                                                  | Invitations                   |
| `StoryReadingService`        | A story's title, Library, current configuration revision, story list and lock | STY-6, STY-7, STY-28, STY-50          | none                                                  | Deciding who may read         |
| `DraftService` (not built)   | Unfinished Story Prompts                                                      | STY-33 to STY-38                      | none                                                  | Started stories               |

Whole package: STY-1 to STY-3 and STY-39 to STY-49.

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

## Invariants

- **STY-39** **No partial story.** No part of a creation is committed without all the others, in either a Stories-owned or a caller-owned transaction.
- **STY-40** **Immutable history.** Configuration revisions, their references and receipts are ordinary historical records: never edited and never removed by ordinary operation, subject only to separately authorized erasure and retention obligations. The current revision is always one of the story's own revisions. Story and membership state change only through the owning operations.
- **STY-41** **Serialized changes.** Membership changes and configuration saves are serialized with each other and with Story Play's admission and publication on the same story. An admission therefore captures one consistent configuration and one current authority. **Policy:** every caller takes its locks in the [cross-unit lock order](../../../docs/system/data-integrity.md#invariants).
- **STY-42** **Revocation.** Once a removal or capability loss commits, no later authoritative participant check grants that authority, and a check whose grant an effect relies on is ordered before or after the revocation, never across it. A non-locking check that reads from a snapshot may scope a read, but a consumer must not release a result or apply an effect on its basis; the authoritative check runs in the effect's own transaction. Stories never revives a removed authority.
- **STY-43** **Execution after revocation.** Removing participation also invalidates the affected unfinished execution under the story and attempt serialization ([story membership](../../../docs/system/identity-and-access.md#story-membership)). Stories owns only the membership change and its ordering. The execution fence, and its proof, belong to Story Play: a membership change alone does not prove the complete guarantee.
- **STY-44** **Indistinguishable refusal.** A missing story, a non-member and a member without the capability get the same outcome from every operation.
- **STY-45** **Frozen adoption.** A reference pins one exact edition and is never re-resolved to a newer one. Adoption grants nothing on the source.
- **STY-46** **Exact text.** The direction round-trips exactly, including NUL; text that is not well-formed Unicode is refused, never repaired. Nothing is truncated.
- **STY-47** **Trusted inputs stay trusted.** The actor never comes from a client body. (inspection)
- **STY-48** **Private configuration.** The direction, the storyteller prompt and the receipts are given only to trusted consumers. Discovery returns no configuration, and story read access does not grant the raw private prompt ([privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries)).
- **STY-49** **Erasure reaches Stories (not built).** Once erasure is authorized:
  - it must reach every applicable copy Stories holds: the direction and the storyteller prompt of every revision and the free text that receipts retain;
  - it keeps only the evidence permitted to remain, such as identities, digests, states and recovery or financial records;
  - it states honestly what remains, rather than claiming completeness;
  - a replay, a carried-forward save or any later read can never restore erased text.

  Today these copies are outside the reach of Story Play's content erasure, which reaches the same Story Prompt it stores. Stories must not depend on Story Play to close the gap.

  > **Needs clarification.** The invoking authority, deletion of a single story and receipt retention are unselected; what goes with a deleted account, and when, is [decided](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted). They remain behind the [participant data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure) activation gate; this set selects none of them.

**Compatibility obligations.** Consumers rely on the following, so a change needs a coordinated migration with them:

- the exported operations and their result kinds;
- `StoryCreationRefused`, and the `AuthorityDenied` marker `Symbol.for('offscreen.authority-denied')`;
- the `/schemas` list shapes;
- the `/db` tables that Story Play references;
- the adoption identity `<collection_id>@<edition>`.

Stored receipts must keep replaying, or keep conflicting, exactly as they did under any later change to how intents are compared.

## Bounds

All are **limits**: a request beyond one is refused, never truncated.

| Bound                   | Value                                                 | Standing                                                                                   |
| ----------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Direction               | 24,000 UTF-16 code units, NUL allowed                 | Product requirement ([configuration](../../../docs/product/story/configuration.md#bounds)) |
| Title                   | 1–200 code points, no NUL                             | Policy                                                                                     |
| Client key              | 1–128 characters, no NUL                              | Policy                                                                                     |
| References per revision | 4                                                     | Policy                                                                                     |
| Alias                   | 1–48 of `[a-z0-9-]`                                   | Policy, persisted                                                                          |
| Actor user id           | 1–256 characters                                      | Policy                                                                                     |
| Story list page         | default 20, maximum 50; cursor at most 512 characters | Policy                                                                                     |

No objective is selected, and none is invented for discovery capacity.

## Not required

- Admission, decisions, execution, publication, reader projections, execution fencing and recovery belong to Story Play; money to Usage; managed-collection contents and source access to Document Collections; profiles to Storyteller; sign-in to authentication.
- **Held as intended capabilities, not rejected.** None is designed or built:
  - **Home and recency.** One dominant Continue action for the most recently played eligible story, with bounded recent cards. Recency is per user, not the story's last update. It is set by an explicit authorized enter-play or accepted choice, never by a read, and another member's progress never changes it.
  - **Finding and inspecting stories.** Search, sort and filter of accessible stories, and a details view that does not enter play.
  - **Editing.** Title, synopsis, cover image and tags. A cover image needs an approved asset owner; no paid image generation is implied.
  - **Sharing and co-op.** Public reading or private sharing that never implies play; invitations and adding members, with revocation generations; seeing whose decision is required; catching up after an absence with no actions taken without consent. Who pays for generated content in a shared story is an open business rule in [operator accounts and spending](../../../docs/product/experience/operator-accounts-and-spending.md).
  - **Forks** of an earlier checkpoint.
  - **Rulesets.** Stories governed by a supported ruleset, with the governing rules visible and consequences narrated, depend on a future Mechanics owner.
- **Archive, finish and deletion.** These are intended capabilities, not yet designed. `archived` is a reserved value that nothing reaches. A story becomes `finished` when Story Play publishes a passage that ends it ([options and choices](../../../docs/product/story/options-and-choices.md#continuing-a-story)), and discovery shows it as ended (not built: nothing reaches `finished`; an ending is held by the first increment's scope, [SP-192](../story-play/REQUIREMENTS.md#bounds)).

  > **Needs clarification.** Their semantics, including what discovery and play do for such a story, belong to that later design. Ordinary story retirement requires an affirmative settled disposition of the story's operations ([financial integrity](../../../docs/system/financial-integrity.md#invariants)).

- **Source withdrawal.** The ordinary upstream lifecycle (visibility, archive, retirement) never affects a carried reference or a captured configuration.

  > **Needs clarification.** A security or legal withdrawal of an adopted edition is distinct from that lifecycle. The Collections withdrawal operation and its erasure fan-out to consuming stories are selected future work, not installed. That work must decide whether a later save may still carry such an edition and whether a later admission may still capture it.
