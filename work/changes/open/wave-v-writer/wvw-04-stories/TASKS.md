# WVW-04 | Tasks (PLANNED)

**Writes:** only `packages/domain/stories/**`, plus the migration-stream files in T03.

## T01 | Package and tables | PLANNER-READY

- **Requires:** WVW-01 (with N01 passed) and WVW-03 joined; manifest created with the source in the Change worktree, with the custodian adding the dependency block on the Change branch (deps `@offscreen/document-collections`, `@offscreen/storyteller`, `@offscreen/db`, `drizzle-orm`, `zod`; **no** `@mastra/core`).
- **May write:** `package.json` (without dependency blocks), `tsconfig*`, `README.md`, `src/db/tables.ts`, `src/index.ts`.
- **Read:**
  - CAM E1 §6 table rows and §9.2;
  - `stack-data.md` (cross-package FK via public `./db` export only).
- **Algorithm:** the five tables in CHANGE, with explicit names, CHECKs and FK `restrict`, including `story_configuration_reference.alias` with `UNIQUE(story_id, configuration_revision, alias)`. Creation order is deferred-free: the managed collection, then the story.
- **Test:** table list.
- **Negative:** no deep import of another package's `src`.
- **Stop:** a cross-package FK cannot be declared through the public `./db` exports. Escalate to LIB/DB per CAM E1 §9.2.

## T02 | Operations | PLANNER-READY

- **Requires:** T01.
- **May write:** `src/stories/**`, `src/members.ts`, `src/configuration/**`, `src/participant.ts`, `test/unit/**`.
- **Read:**
  - CAM E1 §2, §9.2 `saveConfiguration`, profile assignment;
  - WVW-01 `requireAdoptableEdition` and `createManagedCollection`;
  - WVW-03 `requireSelectableProfileInTransaction`.
- **Algorithm:**
  - The global lock order in CHANGE.
  - `createStory` (collection first, then story) and `saveConfiguration` as in CHANGE.
  - The alias is derived server-side from the collection title: lowercase, `[a-z0-9-]`, at most 48 characters, with `-2`, `-3`… on a collision within the configuration. A carried-forward reference keeps its alias.
  - Receipt replay: the same key and digest returns the stored result. A different digest raises `operation-conflict`.
  - `requireCurrentParticipant`: `SELECT … FOR SHARE` on the member row, then the capability check; otherwise `AuthorityDenied` (exported error class, `name === 'AuthorityDenied'`).
  - `removeMember` and `setCapabilities`: story root `FOR UPDATE`, then member row `FOR UPDATE`.
- **Test:** unit tests of input validation (≤4 references, direction bounds).
- **Negative:**
  - a client-supplied `alreadyAdopted` field is rejected by strict schemas;
  - a foreign or missing story gets the same `not-available` shape.
- **Stop:** typed settings are needed. Do not invent them (OD-2).

## T03 | Migration and native suite | PLANNER-READY

- **Requires:** T02, and a merge of the target head.
- **May write:** the migration-stream files, `src/db/index.ts`, `test/fixtures/postgres.ts`, `test/integration/**`.
- **Algorithm:**
  - Generate as in WVW-01 T06, adding `@offscreen/stories: workspace:*` to `tools/db-migrations/package.json` (R1-13).
  - Native invariants:
    - creation is atomic (a failure leaves no collection);
    - the CAS race on `saveConfiguration`;
    - an adoption racing a source revoke;
    - a carried-forward reference survives a source retire;
    - `requireCurrentParticipant` refuses a removed member, a non-playing member for `play`, and a member without `can_read` for `read`;
    - two connections: a share-locked participant check blocks `removeMember` until it commits; after removal, a new check is refused.
- **Stop.**
