# @offscreen/stories

Stories domain package (WVW-04): story root, members, immutable configuration
revisions with frozen collection references, and idempotency receipts.

- `./db` exports the Drizzle tables (`src/db/tables.ts`). Cross-package foreign
  keys use only the public `./db` exports of `@offscreen/document-collections`
  and `@offscreen/storyteller`.
- Operations (`createStory`, `saveConfiguration`, participant checks) arrive in T02.
- `story.current_configuration_revision` has no foreign key; it is read under the
  story root lock.
