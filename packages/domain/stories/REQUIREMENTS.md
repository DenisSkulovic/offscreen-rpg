# Stories requirements

The requirement set of `@offscreen/stories`, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). Statement ID prefix `STY`. It states what must hold, not how the current code does it. Product intent stays with its product owners ([first contact](../../../docs/product/experience/first-contact.md), [profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md), [stories home](../../../docs/product/experience/stories-home.md)); shared authorization and privacy policy stays in [identity and access](../../../docs/system/identity-and-access.md) and [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md). Realization, mechanisms and known gaps are in the [package README](README.md).

`(not built)` marks selected intent without an implementation. **Needs clarification** marks an unresolved matter; the behavior it describes stays until its owner settles it. **Policy** marks a selected value or technical choice that stays until it is changed with evidence through its owner.

## Purpose

Stories owns a story's persistent identity, who may administer, read or play it, its immutable creative configuration, and the exact source editions it adopted. Its consumers are Story Play (launch, admission capture, participation checks and story serialization), the API (story list and creative-option constants), the Stories web package (browser-safe shapes), Agents (the denial marker) and the migration registry (tables).

## Required behavior

**Story creation.**

- An authenticated actor creates a story with one request: a client key, a title, the profile (a named exact revision, or the literal `default`), a direction (the Story Prompt or the prepared start text), a bounded number of reference collection ids and creative settings.
- The trusted server may add an **origin** after verifying the release: a template, or a prepared release with its recommended profile release, its invention ceiling, its recommended invention and its locks. A client body never carries an origin, a prepared ceiling or a lock.
- On success the story (lifecycle `active`), its first member (the actor, with administer, read and play), its first configuration, its own managed collection (owned by Document Collections, one per story) and the creation receipt exist together, or none of them does.
- Creation composes into a caller-owned transaction; Story Play's launch uses it that way. Outcomes decided before any write are returned as values. A refusal after a provisional write leaves none of the creation's writes committable, even if the caller catches it, and reaches the caller as the exported `StoryCreationRefused`.
- The profile revision must be selectable by the actor now. Another user's custom profile is refused as `copy-first`; an unavailable one as `not-available`.
- Stories resolves `default` to the current default profile revision, `recommended` (a prepared origin only; the origin names the recommended built-in profile release) to that release's revision, and each reference collection to its current edition when the story is created, and stores the results as the configuration's pins. Each reference is adopted through Document Collections' adoption of the current edition (DC-101), which reads the edition and its title under the source's lock for the actor; Stories reads none of Document Collections' tables to learn either. A refusal, or a collection with no edition, is `not-available` and creates nothing.
- A creation from a prepared origin may omit the creative settings; Stories then applies the origin's recommended invention and preset with no overrides. The intent records the settings as the caller sent them, so an omitted setting stays omitted in the intent whatever the origin recommends.
- The story's identity is stable for the actor's client key: a retried request, including after an uncertain acknowledgement, names the same story and never creates a second one.
- **STY-4** `readCreation(tx, actor, key, request?)` compares, inside a caller-owned transaction, the caller's request with the intent the actor's creation under that client key stored, without resolving anything and without writing. A request has one of two complete shapes: a prompt start names the title, the profile as chosen, the direction, the reference collection ids and the creative settings; a prepared start names its origin pin and the customization as the caller sent it, and an absent customization is compared as absent, because its title, direction and profile are functions of the pin. The shape is compared exactly: a retry without the customization the story was created with, or with one it was created without, is a `conflict`. After the current-membership check it answers `replayed` with the story id, `conflict`, or `none` when no creation used the key, the key is not valid or the actor is no longer a member. Without a request it answers only whether the key was used (`replayed`) or not. Its consumer is Story Play's start ([SP-18, SP-22](../story-play/REQUIREMENTS.md#starting-a-story)), which asks it before resolving an experience, so a start whose experience was revised since still replays or conflicts.
- **STY-5** A creation refused as `not-available` names what was not available: the `profile`, or a `reference` with its position in the request. A removed member's replay names neither. Its consumer is Story Play's refusal mapping ([SP-12, SP-39](../story-play/REQUIREMENTS.md#starting-a-story)).
- **STY-6** `readStoryTitle(tx, storyId)` answers, inside the caller's transaction, the story's title (a blank title reads as `Untitled story`) or `undefined` when no such story exists. It decides no authority: the caller checks current participation first (see Participation). Its consumer is Story Play's story view ([SP-90](../story-play/REQUIREMENTS.md#reading-a-story)), which gives the story's title.
- **STY-7** `readStoryLibraryId(tx, storyId)` answers, inside the caller's transaction, the id of the story's Library (its managed collection) or `undefined` when no such story exists. It takes no lock and decides no authority: the caller checks current participation first (see Participation). Its consumer is Story Play's Library reads ([SP-96](../story-play/REQUIREMENTS.md#reading-a-story)), which find the Library to read and answer not found for a story erased meanwhile.

**Configuration revisions.**

- A current administrator saves a new configuration by naming the revision it is based on, a client key, the direction, the references, the creative settings and, optionally, a new profile revision. The save succeeds only if that revision is still current; otherwise it is `stale-revision` and reports the current one. Every saved configuration is a new immutable revision, and a story always has exactly one current revision.
- An unchanged profile revision and an unchanged reference (same collection and edition) carry forward without an upstream recheck. A changed profile or a new or changed reference needs current eligibility, as at creation.
- Removing a reference detaches its source from later configurations only. A reference held by an earlier revision is not permission to reattach that source or to move its pinned edition into another story.
- Each reference has a server-chosen, path-safe alias, unique within its revision and unchanged for as long as the reference is carried.
- The invention ceiling and the locks are fixed at creation and hold for every later revision. A save that supplies a ceiling is refused, not ignored.
- The origin is recorded once, with the story's first configuration. A save never changes or reapplies it.
- A creative change governs only work admitted after it, and an admission keeps the revision it captured ([adjusting a story](../../../docs/product/storyteller/profiles-and-settings.md#adjusting-a-story)). Configuration editing is an intended capability with no participant route (not built).

**Creative settings.**

- Every domain's invention is at or below its ceiling. A named preset must equal its expansion under the ceiling; `custom` stands for no expansion. A locked domain keeps its locked value: the release's recommended value at creation, then the value in force. An unsupported lock is refused, never ignored.
- A custom story states its ceiling explicitly at creation; a prepared story takes it from the release. The application supplies no taste defaults.
- A violation is `invalid-settings`, with its issue codes, before any write.

**Admission capture.** Inside a Story Play transaction that already holds the story's serialization, Stories returns the exact configuration of the current revision or of a named admitted revision:

- the direction verbatim;
- the profile revision with exactly its skill versions and creative defaults;
- the stored settings and the resolved effective writer-facing settings (an explicit override replaces its whole top-level field; story permissions are never overridden by a profile);
- the story's origin;
- the story's Library id, the managed collection that holds its documents;
- each reference with its edition, alias and adoption identity.

Inconsistent stored data is an integrity failure, never a client outcome.

**Participation.**

- Administer, read and play are distinct capabilities of a member. Membership is not a grant to spend or to choose for another member.
- The current-participant check for `read` or `play` refuses an absent member and a member without the capability identically, as `AuthorityDenied`.
- A current administrator may set a member's capabilities or remove a member. A missing story, a non-member, a non-administrator actor and a missing target all get `not-available`. The last administrator can be neither removed nor stripped of administration (`last-admin`).
- Only creation adds a member today. Invitations are held. Capability changes and removal have no participant route (not built).

**Discovery.** An actor lists the stories they may read, newest membership first, in pages. The cursor is opaque and bound to the actor. It is a position only, never a grant; a malformed cursor or one issued to another actor is `invalid-cursor`. An item carries the story id, the title (a blank title reads as `Untitled story`) and the actor's read and play capabilities.

**Idempotency.**

- Each creation and each save is identified by actor, action and client key. A repeat with an equal complete request intent replays the original result (story and revision), marked as replayed. A different intent under the same key is `operation-conflict`, including when the two requests run concurrently. A creation's replay uses the comparator of STY-4: a prompt start compares the whole request, a prepared start its origin pin and customization, so a profile republished between two identical prepared starts never turns the repeat into a conflict. A creation's intent is the request as the caller made it: the title, the profile as chosen (a named pin, `default` or `recommended`), the reference collection ids in order, the origin, the direction and the creative settings. The pins and editions Stories resolved are stored results, not part of the intent, so a later change to the default profile or to a source's current edition never turns a repeat into a conflict, and a different customization under the same key always does. The same key under the other action is an independent operation.
- Replay equality is decided on the complete intent. A shortcut such as a digest may only speed up a comparison, never decide it.
- A replay comes only after current authority: a creation replay needs current membership, a save replay current administration. A removed member learns nothing, not even a conflict. The membership check precedes the replay answer and the replay precedes every resolution of `default`, edition and eligibility.
- Concurrent identical creations produce one story. Concurrent saves on one story produce at most one new revision per base revision.

**Drafts.** (not built) Constrained by [drafts](../../../docs/product/experience/story-creation.md#drafts) and [stories home](../../../docs/product/experience/stories-home.md#my-stories).

- A participant can save an unfinished Story Prompt or customization as a draft of their own account, and later read, replace or delete it. A draft is never a story: it has no passage, no member other than its owner and no spending.
- A draft keeps its text exactly, within the Story Prompt bound, and is refused, unchanged, above it.
- A participant lists only their own drafts; another account's draft, or a missing one, gets the same not-found answer.
- Saving a draft twice with the same client key replays the first save; a save based on an older version of the draft is refused, never merged.
- Starting a story from a draft removes the draft in the same transaction as the story's creation, so one start never leaves both or neither.
- Drafts are personal data within [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md).

**Public surface.**

- **STY-1** `@offscreen/stories` exports at runtime exactly `AuthorityDenied`, `StoryCreationRefused`, `createStory`, `createStoryInTransaction`, `listMemberStories`, `lockStoryRoot`, `readCaptureForAdmission`, `readCreation`, `readCurrentParticipant`, `readStoryLibraryId`, `readStoryTitle`, `removeMember`, `requireCurrentParticipant`, `saveConfiguration` and `setCapabilities`. Nothing else is exported.
- **STY-2** `@offscreen/stories/db` exports at runtime exactly the tables `story`, `storyConfiguration`, `storyConfigurationReference`, `storyMember` and `storyReceipt`, and the constants `MAX_DIRECTION_UNITS`, `MAX_ENCODED_DIRECTION_CHARS`, `RECEIPT_ACTIONS` and `STORY_LIFECYCLES`. Nothing else is exported.
- **STY-3** `@offscreen/stories/schemas` exports at runtime exactly `CREATIVE_SETTINGS_LIMITS`, `INVENTION_DOMAINS`, `INVENTION_LEVELS`, `INVENTION_PRESETS`, `STORY_LIMITS`, `STORY_LIST_LIMITS`, `UNTITLED_STORY_TITLE`, `creativeSettingsInputSchema`, `expandPreset`, `inventionSchema`, `listStoriesQuerySchema`, `memberStoryPageSchema`, `memberStorySchema` and `rank`. Nothing else is exported.

## Invariants

- **No partial story.** No part of a creation is committed without all the others, in either a Stories-owned or a caller-owned transaction.
- **Immutable history.** Configuration revisions, their references and receipts are ordinary historical records: never edited and never removed by ordinary operation, subject only to separately authorized erasure and retention obligations. The current revision is always one of the story's own revisions. Story and membership state change only through the owning operations.
- **Serialized changes.** Membership changes and configuration saves are serialized with each other and with Story Play's admission and publication on the same story. An admission therefore captures one consistent configuration and one current authority. **Policy:** every caller takes its locks in the [cross-unit lock order](../../../docs/system/data-integrity.md#invariants).
- **Revocation.** Once a removal or capability loss commits, no later authoritative participant check grants that authority, and a check whose grant an effect relies on is ordered before or after the revocation, never across it. A non-locking check that reads from a snapshot may scope a read, but a consumer must not release a result or apply an effect on its basis; the authoritative check runs in the effect's own transaction. Stories never revives a removed authority.
- **Execution after revocation.** Removing participation also invalidates the affected unfinished execution under the story and attempt serialization ([story membership](../../../docs/system/identity-and-access.md#story-membership)). Stories owns only the membership change and its ordering. The execution fence, and its proof, belong to Story Play: a membership change alone does not prove the complete guarantee.
- **Indistinguishable refusal.** A missing story, a non-member and a member without the capability get the same outcome from every operation.
- **Frozen adoption.** A reference pins one exact edition and is never re-resolved to a newer one. Adoption grants nothing on the source.
- **Exact text.** The direction round-trips exactly, including NUL; text that is not well-formed Unicode is refused, never repaired. Nothing is truncated.
- **Trusted inputs stay trusted.** The actor, the origin, a prepared ceiling and the locks never come from a client body.
- **Private configuration.** The direction, the creative guidance and the receipts are given only to trusted consumers. Discovery returns no configuration, and story read access does not grant the raw private prompt ([privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries)).
- **Erasure reaches Stories (not built).** Once erasure is authorized:
  - it must reach every applicable copy Stories holds: the direction of every revision, the creative guidance, and the free text that receipts retain;
  - it keeps only the evidence permitted to remain, such as identities, digests, states and recovery or financial records;
  - it states honestly what remains, rather than claiming completeness;
  - a replay, a carried-forward save or any later read can never restore erased text.

  Today these copies are outside the reach of Story Play's content erasure, which reaches the same Story Prompt it stores. Stories must not depend on Story Play to close the gap.

  > **Needs clarification.** The invoking authority, whole-story deletion, receipt retention and any retention period are unselected. They remain behind the [participant data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure) activation gate; this set selects none of them.

**Compatibility obligations.** Consumers rely on the following, so a change needs a coordinated migration with them:

- the exported operations and their result kinds;
- `StoryCreationRefused`, and the `AuthorityDenied` marker `Symbol.for('offscreen.authority-denied')`;
- the `/schemas` list and creative-settings shapes;
- the `/db` tables that Story Play references;
- the adoption identity `<collection_id>@<edition>`.

Stored receipts must keep replaying, or keep conflicting, exactly as they did under any later change to how intents are compared.

## Bounds

All are **limits**: a request beyond one is refused, never truncated.

| Bound                           | Value                                                                                               | Standing                                                                                   |
| ------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Direction                       | 24,000 UTF-16 code units, NUL allowed                                                               | Product requirement ([configuration](../../../docs/product/story/configuration.md#bounds)) |
| Title                           | 1–200 code points, no NUL                                                                           | Policy                                                                                     |
| Client key                      | 1–128 characters, no NUL                                                                            | Policy                                                                                     |
| References per revision         | 4                                                                                                   | Policy                                                                                     |
| Alias                           | 1–48 of `[a-z0-9-]`                                                                                 | Policy, persisted                                                                          |
| Locks                           | 16                                                                                                  | Policy                                                                                     |
| Actor user id                   | 1–256 characters                                                                                    | Policy                                                                                     |
| Story list page                 | default 20, maximum 50; cursor at most 512 characters                                               | Policy                                                                                     |
| Writer-facing guidance and tags | owned by Storyteller's writer-facing schema; Stories publishes the same numbers for option listings | Storyteller policy                                                                         |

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
