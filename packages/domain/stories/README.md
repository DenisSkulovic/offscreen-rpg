# @offscreen/stories

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** This README is the source
map, realization and known gaps; it is not a second requirement owner.

Stories domain package: story root, members, immutable configuration revisions
with frozen collection references, and idempotency receipts.

- `./db` exports the Drizzle tables (`src/db/tables.ts`). Cross-package foreign
  keys use only the public `./db` exports of `@offscreen/document-collections`
  and `@offscreen/storyteller`.
- The root exports the operations (`createStory`, `saveConfiguration`, participant checks) and
  `listMemberStories`, the member-scoped keyset list.
- `./schemas` exports the browser-safe list request and response shapes (Zod only).

## How the requirements are realized

- **Identity.** The story id is a UUIDv5-style SHA-256 of a domain label, the
  actor and the client key. The managed collection's creation key is derived the
  same way under its own label, so a client cannot occupy it.
- **Creation.** A savepoint covers every provisional write; a refusal after one
  throws `StoryCreationRefused`. Concurrent identical creations serialize on the
  managed collection's unique creation key, and the loser replays.
- **Revisions.** `story.current_configuration_revision` has no foreign key (the
  story row precedes its first configuration in one transaction); it is read and
  advanced under the story root lock. A save is a compare-and-set on it.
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
| Creative settings | [`configuration/creative-settings.ts`](src/configuration/creative-settings.ts) |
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
- **Cross-story key reuse (hypothesis, source-derived, not tested).** Two
  concurrent saves by one actor under the same client key on two different
  stories do not share a story lock. The loser's receipt insert finds the key
  taken and throws (`save-configuration receipt lost its key`), so the save rolls
  back as an unexpected failure instead of returning `operation-conflict`. A
  retry then returns `operation-conflict`. Nothing partial is committed.
- **List performance lead.** `story_member_user_id_story_id_idx` does not match
  the list order `(created_at, story_id)` within a user, so each page sorts all
  of the actor's memberships. This is a lead for when a workload exists, not a
  selected objective.
