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
- `story.current_configuration_revision` has no foreign key; it is read under the
  story root lock.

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
  `story_receipt.intent` keep the premise, title and creative guidance verbatim,
  and the runtime role has no UPDATE or DELETE on either table
  ([requirements](REQUIREMENTS.md#invariants)).
- **Lifecycle.** Every story is `active`; nothing sets `archived` or `finished`.
- **Participation read outside Stories.** Story Play's home read
  (`reads/home.ts`) joins `story_member` and filters `can_read` itself instead of
  calling a Stories check.
- **List index.** `story_member_user_id_story_id_idx` does not match the list order
  `(created_at, story_id)` within a user, so each page sorts all of the actor's
  memberships. No workload bound exists yet.
