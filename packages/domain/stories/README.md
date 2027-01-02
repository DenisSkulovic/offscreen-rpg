# @offscreen/stories

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** This README is the source
map, realization and known gaps; it is not a second requirement owner.

Stories domain package: story root, members, immutable configuration revisions
with frozen collection references, and idempotency receipts.

- `./db` exports the Drizzle tables (`src/db/stories.table.ts`). Cross-package foreign
  keys use only the public `./db` exports of `@offscreen/document-collections`
  and `@offscreen/storyteller`.
- The root exports the factory `createStoryServices`, the `AuthorityDenied` and
  `StoryCreationRefused` refusals, and the service, input, capture and result
  types. No service holds a database: an operation that opens its own transaction
  takes the database as its first argument.
- `./schemas` exports the browser-safe definitions, which import nothing: the story and
  list limits and the fallback title. Server code imports these from `./schemas` too.

## How the requirements are realized

- **Identity.** The story id is a UUIDv5-style SHA-256 of a domain label, the
  actor and the client key. The managed collection's creation key is derived the
  same way under its own label, which keeps it apart from the story id and from
  ordinary collection operation ids by accident. The derivation is public, so this
  is domain separation, not a namespace a client cannot reach.
- **Creation.** A savepoint covers every provisional write; a refusal after one
  throws `StoryCreationRefused`. Concurrent identical creations serialize on the
  managed collection's unique creation key, and the loser replays.
- **Erasure.** `erasure.eraseScope` marks `story.erased_at` first, which takes the
  story's row lock, and then empties the words in place. Triggers of migration 0083
  allow exactly that change, and only in a marked story.
- **Revisions.** `story.current_configuration_revision` has no foreign key (the
  story row precedes its first configuration in one transaction); it is read and
  advanced under the story root lock. A save is a compare-and-set on it.
- **Save transaction.** `ConfigurationService` validates, fingerprints the request and runs
  the revision append in one native transaction (no savepoint). Refusals decided
  before the first write return. The one that can come after it, a receipt key
  taken by a concurrent save of the same actor and key on another story
  (`operation-conflict`), throws the private `SaveRefused` and is returned outside
  the transaction, which rolls back everything. The two stories' root locks do not
  serialize the two saves, so the unique receipt key does. Every other failure
  propagates unchanged. The "4 concurrent saves of one actor and key" case in
  [`stories.integration.ts`](test/integration/stories.integration.ts) covers the
  refusal.
- **Aliases.** Slugified from the edition title when the reference is admitted at
  creation, with `-2`, `-3`, ... on a collision; later revisions keep them.
- **Receipts.** `story_receipt(actor_user_id, action, key)` stores the SHA-256 of the
  canonical JSON of the request (`v: 2`) and none of its text. An equal digest replays.
- **Serialization.** Membership changes and saves take the story root
  `FOR NO KEY UPDATE`, like Story Play's `stories.lockRoot`.
  `members.requireCurrent` takes no lock of its own: a caller that needs the answer
  to hold holds the story root, so a removal or a change of rights waits for it. A
  `REPEATABLE READ` snapshot reader locks nothing, and the consumer's locking effect
  transaction enforces authority before any result is released.
- **Immutability.** The runtime role has no UPDATE or DELETE on
  `story_configuration`, `story_configuration_reference` or `story_receipt`, and
  every Stories foreign key is RESTRICT.
- **Direction storage.** Stored as a JSON string literal in TEXT, because a
  direction from before NUL was refused can hold one, and TEXT cannot.

## Where to look

The requirement set names every service and folder: [Services](REQUIREMENTS.md#services) and [Folders](REQUIREMENTS.md#folders).

## Known gaps

What the build does not keep of its requirements is under [Defects to fix](REQUIREMENTS.md#defects-to-fix).

- **Unexposed operations.** `configurations.save`, `members.setCapabilities`
  and `members.remove` have no production caller or route; only tests (here and
  in Story Play) call them. `members.listStoriesOf` and `members.leaveShared`
  are called by Account Erasure, which nothing starts yet.
- **Lifecycle.** Every story is `active`; nothing sets `archived` or `finished`.
- **Managed collection namespace lead.** The managed collection's creation key
  is derived publicly from the actor and the client key, and it shares the
  actor's ordinary collection creation namespace `(creator, operationId)`. An
  actor who computes it can create an ordinary collection under that id first;
  story creation with that key is then refused as `operation-conflict`, because
  the stored creation digest differs. This is a lead for an identity and
  namespace investigation, not a selected objective.
