# WVW-04 | Stories: story, members, configuration capture, participant check

**State: PLANNED. Not commissioned and not reviewed.** [Group](../README.md). Branch `change/wvw-04-stories`. Depends on WVW-01 (managed collection, adoption, `./db` FKs) and WVW-03 (`requireSelectableProfileInTransaction`, `./db` FK).

**Outcome.** A new package `packages/domain/stories` (`@offscreen/stories`).

**Tables:**

- `story`: id, title, lifecycle, `managed_collection_id UNIQUE` (FK), `current_configuration_revision`, created_at;
- `story_member`: id, story_id, user_id, `can_admin`, `can_read`, `can_play`, `UNIQUE(story_id, user_id)`;
- `story_configuration`: `(story_id, revision)` PK, `profile_id` + `profile_revision_id` (FK), `direction text` (premise or campaign direction, bounded), created_at;
- `story_configuration_reference`: `(story_id, configuration_revision, collection_id)` PK, `edition`, FK to `collection_edition`, `alias` (server-derived path-safe slug, `UNIQUE(story_id, configuration_revision, alias)`); at most 4 per configuration. The adoption identity is `<collection_id>@<edition>` (R1-9);
- `story_receipt`: actor, action, key and digest.

**Operations:**

- `createStory(db, actor, {operationId, title, profilePin, direction, references})`. One transaction:
  1. story root;
  2. `createManagedCollection(tx)`;
  3. an owner member with all three capabilities;
  4. configuration revision 1 via profile selection and adoption;
  5. the receipt.
- `saveConfiguration(db, actor, {storyId, expectedRevision, key, …})`:
  - unchanged references are carried forward without a source recheck;
  - new or changed references go through `requireAdoptableEdition` under sorted source-root locks;
  - an unchanged profile pin is carried forward.
- `requireCurrentParticipant(tx, {storyId, memberId, userId, capability})` takes the story root `FOR SHARE` and checks the member's current capability. Otherwise it throws `AuthorityDenied`.
- `readCaptureForAdmission(tx, storyId)` returns the exact current configuration with its profile pin and edition pins.

**Authority.** [CAM E1](../../../../designs/open/campaign/E1-STORIES-PLAY.md) §2, §6 and §9.2; lock order per CAM E1 §6 and STO E1 §6.

**Planner-blocked (OD-2, this Change partially).** There is no technical contract for the typed creative settings (the eight controls) or the per-domain canon-invention matrix (`docs/product/storyteller/profiles-and-settings.md:21–60`). The product page states that capture is a known gap (`:120–135`). This Change captures the profile pin, the references and the direction text only. Typed settings are **held, not dropped**. Inventing a schema here would decide product semantics.

**Held:**

- invitations and other members;
- revocation generations;
- recency;
- finish and archive;
- forks.


## R1 corrections

These bind over any conflicting text above; the contracts are in the [group README](../README.md#review-corrections-r1-independent-audit-of-6bec7e47f-2026-12-05).

- **R1-9:** `readCaptureForAdmission` returns each reference's `alias` and adoption identity.
- **R1-13:** no `@mastra/core` dependency. The migration Change adds `@offscreen/stories` to `tools/db-migrations/package.json`.

[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
