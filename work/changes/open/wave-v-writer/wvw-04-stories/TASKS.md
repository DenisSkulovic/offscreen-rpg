# WVW-04 | Tasks (PLANNED)

**Writes:** only `packages/domain/stories/**`, plus the migration-stream files in T03.

## T01 | Package and tables | PLANNER-READY

- **Requires:** WVW-01 and WVW-03 joined; custodian manifest (deps `@offscreen/document-collections`, `@offscreen/storyteller`, `@offscreen/db`, `drizzle-orm`, `zod`).
- **May write:** `package.json` (without dependency blocks), `tsconfig*`, `README.md`, `src/db/tables.ts`, `src/index.ts`.
- **Read:**
  - CAM E1 §6 table rows and §9.2;
  - `stack-data.md` (cross-package FK via public `./db` export only).
- **Algorithm:** the five tables in CHANGE, with explicit names, CHECKs and FK `restrict`. A deferred-free creation order: the story is inserted after the managed collection.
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
  - Lock order inside one transaction: story root → member/config → profile root(s) by sorted UUID → collection roots by sorted UUID.
  - `createStory` and `saveConfiguration` as in CHANGE.
  - Receipt replay: the same key and digest returns the stored result. A different digest raises `operation-conflict`.
  - `requireCurrentParticipant`: `SELECT … FOR SHARE` on the story, then a member row with the capability; otherwise `AuthorityDenied` (exported error class).
- **Test:** unit tests of input validation (≤4 references, direction bounds).
- **Negative:**
  - a client-supplied `alreadyAdopted` field is rejected by strict schemas;
  - a foreign or missing story gets the same `not-available` shape.
- **Stop:** typed settings are needed. Do not invent them (OD-2).

## T03 | Migration and native suite | PLANNER-READY

- **Requires:** T02, and a merge of the target head.
- **May write:** the migration-stream files, `src/db/index.ts`, `test/fixtures/postgres.ts`, `test/integration/**`.
- **Algorithm:**
  - Generate as in WVW-01 T06.
  - Native invariants:
    - creation is atomic (a failure leaves no collection);
    - the CAS race on `saveConfiguration`;
    - an adoption racing a source revoke;
    - a carried-forward reference survives a source retire;
    - `requireCurrentParticipant` refuses a removed or non-playing member.
- **Stop.**
