# @offscreen/stories

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** This README is the source
map, realization and known gaps; it is not a second requirement owner.

Stories domain package: story root, members, immutable configuration revisions
with frozen collection references, and idempotency receipts.

- `./db` exports the Drizzle tables (`src/db/stories.table.ts`). Cross-package foreign
  keys use only the public `./db` exports of `@offscreen/document-collections`
  and `@offscreen/storyteller`.
- The root exports the two factories of `src/stories.module.ts`, the
  `AuthorityDenied` and `StoryCreationRefused` refusals, and the service, input,
  capture and result types. `createStoryTransactionServices` creates what runs in a
  caller's transaction; `createStoryServices(db)` adds the operations that own
  theirs.
- `./schemas` exports the browser-safe definitions (Zod only): story limits and the list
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
- **Save transaction.** `SaveConfigurationService` validates, builds the intent and runs
  the revision append in one native transaction (no savepoint). Refusals decided
  before the first write return. The two that can come after it throw the private
  `SaveRefused` and are returned outside the transaction, which rolls back
  everything:
  - an unadoptable source after earlier references were pinned (`not-available`).
    Adoption's `collection_indexed_edition` pin and search-index writes never
    outlive a refused save.
  - a receipt key taken by a concurrent save of the same actor and key on another
    story (`operation-conflict`). The two stories' root locks do not serialize
    the two saves, so the unique receipt key does.

  Every other failure propagates unchanged. The "4 concurrent saves of one actor
  and key" and "4 a save whose second source is unavailable" cases in
  [`stories.integration.ts`](test/integration/stories.integration.ts) cover both
  refusals.
- **Aliases.** Slugified from the edition title when the reference is admitted,
  with `-2`, `-3`, ... on a collision; carried references keep theirs.
- **Receipts.** `story_receipt(actor_user_id, action, key)` stores the canonical
  JSON intent (`v: 2`) and its SHA-256. Equal digest and equal text replay.
- **Serialization.** Membership changes and saves take the story root
  `FOR NO KEY UPDATE`, like Story Play's `stories.lockRoot`.
  `participants.requireCurrent` share-locks the member row, so a removal waits for
  checks in progress. `participants.readCurrent` takes no lock: it is for a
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
| Create a story | [`creating-a-story/create-story.service.ts`](src/creating-a-story/create-story.service.ts), [`creating-a-story/story-creation.service.ts`](src/creating-a-story/story-creation.service.ts), [`creating-a-story/story-writing.service.ts`](src/creating-a-story/story-writing.service.ts) |
| Replay or compare an earlier creation | [`creating-a-story/creation-replay.service.ts`](src/creating-a-story/creation-replay.service.ts) |
| Derived story identity and request intent | [`receipts/identity.rules.ts`](src/receipts/identity.rules.ts), [`receipts/receipt.repository.ts`](src/receipts/receipt.repository.ts) |
| Story root and member rows and their locks | [`story/story.repository.ts`](src/story/story.repository.ts), [`members/member.repository.ts`](src/members/member.repository.ts) |
| Change or remove members | [`members/membership.service.ts`](src/members/membership.service.ts) |
| Check a current participant | [`members/participant.service.ts`](src/members/participant.service.ts) |
| Save a configuration revision | [`configuration/save-configuration.service.ts`](src/configuration/save-configuration.service.ts), [`configuration/save-admission.service.ts`](src/configuration/save-admission.service.ts), [`configuration/next-revision.service.ts`](src/configuration/next-revision.service.ts) |
| Collection references and aliases | [`configuration/reference-resolution.service.ts`](src/configuration/reference-resolution.service.ts), [`configuration/reference.rules.ts`](src/configuration/reference.rules.ts), [`configuration/alias.rules.ts`](src/configuration/alias.rules.ts) |
| Configuration capture for Play admission | [`configuration/capture.service.ts`](src/configuration/capture.service.ts) |
| Story title and Library id | [`story/story-reading.service.ts`](src/story/story-reading.service.ts) |
| List a member's stories | [`listing-stories/story-list.service.ts`](src/listing-stories/story-list.service.ts) |
| Wiring | [`stories.module.ts`](src/stories.module.ts) |
| Tables and public exports | [`db/stories.table.ts`](src/db/stories.table.ts), [`index.ts`](src/index.ts), [`schemas/stories.schema.ts`](src/schemas/stories.schema.ts) |

## Known gaps

- **Unexposed operations.** `configurations.save`, `members.setCapabilities` and
  `members.remove` have no production caller or route; only tests (here and in
  Story Play) call them.
- **Erasure does not reach Stories.** `story_configuration.direction` and
  `story_receipt.intent` keep the premise and title verbatim.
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
