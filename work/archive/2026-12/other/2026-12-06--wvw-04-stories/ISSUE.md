# WVW-04 | Stories: story, members, configuration capture, participant check

**State: DONE at source scope 2026-12-06 (owner commission).** Source on `change/wvw-04-stories` (02152b319, b14689a70, 71670d890, 3ed45bed5). Unit 19/0; native Stories 19/19, Storyteller 14/14 and Document Collections 20/20 on a disposable PostgreSQL 18.7; migration 0004. Owner clarifications applied: `createStoryInTransaction(tx, actor, input)` is the single creation path (`createStory(db, …)` is its wrapper); every refusal after a provisional write throws `StoryCreationRefused` out of a savepoint; receipts are `(actor_user_id, action, key)` with exact canonical `intent` text equality (digest is only a fast path); the premise (`direction`, 24,000 UTF-16 units, NUL allowed) is stored as a JSON-encoded TEXT literal; replay checks current authority before comparing intent. The one authorized predecessor change is `UNIQUE(profile_id, id)` on `storyteller_profile_revision`. The migration ends with a runtime least-privilege tail in the style of 0003 (not listed in the packet; retained on the 2026-12-06 assessment relayed to the owner, and proven natively as the `game_runtime` role in `stories-privileges.integration.ts`: `story` SELECT/INSERT/UPDATE; `story_member` all four; `story_configuration`, `story_configuration_reference` and `story_receipt` SELECT/INSERT only). Proposals F2 (claim-then-complete receipt) and F4 (`readStoryCreation`) are NOT applied; they await owner decision OD-W6-1. [Group](../../../../open/domain-capabilities/implementation/EPIC.md). Branch `change/wvw-04-stories`. Depends on WVW-01 (managed collection, adoption, `./db` FKs) and WVW-03 (`requireSelectableProfileInTransaction`, `./db` FK).

**Outcome.** A new package `packages/domain/stories` (`@offscreen/stories`).

**Tables:**

- `story`: id, title, lifecycle, `managed_collection_id UNIQUE` (FK), `current_configuration_revision`, created_at;
- `story_member`: id, story_id, user_id, `can_admin`, `can_read`, `can_play`, `UNIQUE(story_id, user_id)`;
- `story_configuration`: `(story_id, revision)` PK, `profile_id` + `profile_revision_id` (FK), `direction text` (premise or campaign direction, bounded), created_at;
- `story_configuration_reference`: `(story_id, configuration_revision, collection_id)` PK, `edition`, FK to `collection_edition`, `alias` (server-derived path-safe slug, `UNIQUE(story_id, configuration_revision, alias)`); at most 4 per configuration. The adoption identity is `<collection_id>@<edition>` (R1-9);
- `story_receipt`: actor, action, key and digest.

**Operations:**

- `createStory(db, actor, {operationId, title, profilePin, direction, references})`. One transaction:
  1. `createManagedCollection(tx)`, which inserts the new root that the story's FK requires. No other transaction can see it yet, so creating it before the story row cannot deadlock;
  2. the story row (story root);
  3. an owner member with all three capabilities;
  4. configuration revision 1 via profile selection and adoption;
  5. the receipt.
- `saveConfiguration(db, actor, {storyId, expectedRevision, key, …})`:
  - unchanged references are carried forward without a source recheck;
  - new or changed references go through `requireAdoptableEdition` under sorted source-root locks;
  - an unchanged profile pin is carried forward.
- `requireCurrentParticipant(tx, {storyId, userId, capability})` takes the **member row** `FOR SHARE` and checks membership and the current capability (`read` or `play`). Otherwise it throws `AuthorityDenied`. It takes no story-root lock; this is the R1-10 serialization point.
  - `removeMember` and `setCapabilities` lock the story root `FOR UPDATE`, then the member row `FOR UPDATE`, so they wait for share-locked reads in progress, and later reads see them.
- **Global lock order:** story root → member row → profile roots (sorted) → collection roots (sorted) → Play attempt → working set. Every caller takes a prefix of this order or a sub-sequence of it.
- `readCaptureForAdmission(tx, storyId)` returns the exact current configuration: the profile pin with its skill version ids, and each reference's edition pin, `alias` and adoption identity `<collection_id>@<edition>` (R1-9).
- No `@mastra/core` dependency. The migration package gains `@offscreen/stories` in T03.

**Authority.** [CAM E1](../../../../open/domain-capabilities/campaign/E1-STORIES-PLAY.md) §2, §6 and §9.2; lock order per CAM E1 §6 and STO E1 §6.

**Planner-blocked (OD-2, this Change partially).** There is no technical contract for the typed creative settings (the eight controls) or the per-domain canon-invention matrix (`docs/product/storyteller/profiles-and-settings.md:21–60`). The product page states that capture is a known gap (`:120–135`). This Change captures the profile pin, the references and the direction text only. Typed settings are **held, not dropped**. Inventing a schema here would decide product semantics.

**Held:**

- invitations and other members;
- revocation generations;
- recency;
- finish and archive;
- forks.



[TASKS](SUBTASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](VERIFICATION.md).
