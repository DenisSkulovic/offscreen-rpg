# @offscreen/stories

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** This README is the source
map, realization and known gaps; it is not a second requirement owner.

Stories domain package: story root, members, immutable configuration revisions
with frozen collection references, and idempotency receipts.

- `./db` exports the Drizzle tables (`src/db/tables.ts`). Cross-package foreign
  keys use only the public `./db` exports of `@offscreen/document-collections`
  and `@offscreen/storyteller`.
- The root exports the server operations (`createStory`, `createStoryInTransaction`,
  `saveConfiguration`, `setCapabilities`, `removeMember`, `readCaptureForAdmission`,
  `listMemberStories`), the participant checks and `lockStoryRoot`, the
  `AuthorityDenied` and `StoryCreationRefused` refusals, and their input, capture and
  result types.
- `./schemas` exports the browser-safe definitions (Zod only): story limits, the
  creative-settings input schema, limits, invention options and presets, and the list
  request and response shapes. Server code imports these from `./schemas` too.

## How the requirements are realized

- **Identity.** The story id is a UUIDv5-style SHA-256 of a domain label, the
  actor and the client key. The managed collection's creation key is derived the
  same way under its own label, which keeps it apart from the story id and from
  ordinary collection operation ids by accident. The derivation is public, so this
  is domain separation, not a namespace a client cannot reach.
- **Creation.** A savepoint covers every provisional write; a refusal after one
  throws `StoryCreationRefused`. Concurrent identical creations serialize on the
  managed collection's unique creation key, and the loser replays.
- **Revisions.** `story.current_configuration_revision` has no foreign key (the
  story row precedes its first configuration in one transaction); it is read and
  advanced under the story root lock. A save is a compare-and-set on it.
- **Save transaction.** `saveConfiguration` validates, builds the intent and runs
  `appendRevision` in one native transaction (no savepoint). Refusals decided
  before the first write return. The two that can come after it throw the private
  `SaveRefused` and are returned outside the transaction, which rolls back
  everything:
  - an unadoptable source after earlier references were pinned (`not-available`).
    Adoption's `collection_indexed_edition` pin and search-index writes never
    outlive a refused save.
  - a receipt key taken by a concurrent save of the same actor and key on another
    story (`operation-conflict`). The two stories' root locks do not serialize
    the two saves, so the unique receipt key does.

  Every other failure propagates unchanged. Before STORIES-01 the first refusal
  committed its pin and index rows, and the second threw `save-configuration
  receipt lost its key`. The two "4 concurrent saves of one actor and key" and "4
  a save whose second source is unavailable" cases in
  [`stories.integration.ts`](test/integration/stories.integration.ts) fail on
  that implementation and pass now.
- **Origin.** Stored as all-or-none template or prepared trios on revision 1,
  enforced by CHECKs; `readCaptureForAdmission` reads revision 1 for it.
- **Aliases.** Slugified from the edition title when the reference is admitted,
  with `-2`, `-3`, ... on a collision; carried references keep theirs.
- **Receipts.** `story_receipt(actor_user_id, action, key)` stores the canonical
  JSON intent (`v: 2`) and its SHA-256. Equal digest and equal text replay.
- **Serialization.** Membership changes and saves take the story root
  `FOR NO KEY UPDATE`, like Story Play's `lockStoryRoot`.
  `requireCurrentParticipant` share-locks the member row, so a removal waits for
  checks in progress. `readCurrentParticipant` takes no lock: it is for a
  `REPEATABLE READ` snapshot, and the consumer's locking effect transaction
  enforces authority before any result is released.
- **Immutability.** The runtime role has no UPDATE or DELETE on
  `story_configuration`, `story_configuration_reference` or `story_receipt`, and
  every Stories foreign key is RESTRICT.
- **Direction storage.** Stored as a JSON string literal in TEXT, because
  PostgreSQL TEXT cannot hold NUL.

## Where to look

| Task | Source |
| --- | --- |
| Create a story | [`stories/create-story.ts`](src/stories/create-story.ts) |
| Derived story identity and request intent | [`stories/identity.ts`](src/stories/identity.ts), [`stories/receipts.ts`](src/stories/receipts.ts) |
| Story and member row locks | [`stories/locks.ts`](src/stories/locks.ts) |
| Change or remove members | [`members.ts`](src/members.ts) |
| Check a current participant | [`participant.ts`](src/participant.ts) |
| Save a configuration revision | [`configuration/save-configuration.ts`](src/configuration/save-configuration.ts) |
| Collection references and aliases | [`configuration/references.ts`](src/configuration/references.ts), [`configuration/alias.ts`](src/configuration/alias.ts) |
| Creative settings: stored shape, validation, initial settings, effective resolution | [`configuration/creative-settings.ts`](src/configuration/creative-settings.ts); the browser-safe input schema and options in [`schemas.ts`](src/schemas.ts) |
| Configuration capture for Play admission | [`configuration/capture.ts`](src/configuration/capture.ts) |
| List a member's stories | [`stories/list.ts`](src/stories/list.ts) |
| Tables and public exports | [`db/tables.ts`](src/db/tables.ts), [`index.ts`](src/index.ts), [`schemas.ts`](src/schemas.ts) |

## Known gaps

- **Unexposed operations.** `saveConfiguration`, `setCapabilities` and
  `removeMember` have no production caller or route; only tests (here and in
  Story Play) call them.
- **Erasure does not reach Stories.** `story_configuration.direction` and
  `story_receipt.intent` keep the premise, title and creative guidance verbatim.
  Story Play's content erasure does not reach them, and the runtime privileges
  above prevent any in-place erasure ([requirements](REQUIREMENTS.md#invariants)).
  Whole-story deletion is not provided either.
- **Lifecycle.** Every story is `active`; nothing sets `archived` or `finished`.
- **Participation read outside Stories.** Story Play's home read
  (`reads/home.ts`) joins `story_member` and filters `can_read` itself instead of
  calling a Stories check.
- **Managed collection namespace lead.** The managed collection's creation key
  is derived publicly from the actor and the client key, and it shares the
  actor's ordinary collection creation namespace `(creator, operationId)`. An
  actor who computes it can create an ordinary collection under that id first;
  story creation with that key is then refused as `operation-conflict`, because
  the stored creation digest differs. This is a lead for an identity and
  namespace investigation, not a selected objective.
- **List performance lead.** `story_member_user_id_story_id_idx` does not match
  the list order `(created_at, story_id)` within a user, so each page sorts all
  of the actor's memberships. This is a lead for when a workload exists, not a
  selected objective.
