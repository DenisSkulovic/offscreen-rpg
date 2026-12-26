# @offscreen/storyteller

Storyteller profiles: reusable creative instructions a story is written with, and the writing skills they pin. The package owns their tables, rules and transactions.

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md)**, which also lists its [services](REQUIREMENTS.md#services) and [files](REQUIREMENTS.md#files). Participant-facing behavior is owned by [reusable profiles](../../../docs/product/storyteller/profiles-and-settings.md).

## How it is built

- **Tables.** Eight tables in [`db/tables/`](src/db/tables): profile root, revision, member, receipt and built-in release in `profiles.table.ts`; skill version, skill blob and revision-skill link in `skills.table.ts`; `index.ts` is the `./db` entrypoint. Foreign keys restrict deletes, and the runtime role cannot update or delete revisions, revision-skill links or releases.
- **Services.** `createStorytellerServices()` creates the six [services](REQUIREMENTS.md#services) once; none holds a database. With `cacheBuiltins` its `pins` keep the built-in revisions they read in memory ([STL-48 to STL-51](REQUIREMENTS.md#built-ins-in-memory)). A transaction that publishes a revision and then reads it could keep one that is rolled back; no story can reach that copy, because the revision's id is random and a stored pin has a foreign key to it. History reads load the skill links of a whole page in one statement.
- **Concurrency.** Every mutation of an existing profile locks the root row `FOR UPDATE`, then authorizes, then checks its receipt, then writes (`ProfileChangeService`). Single-profile reads, new selection and copy sources lock it `FOR SHARE`. There is no head column: the head is the highest revision number, read under the lock.
- **Receipts.** Create and copy receipts are keyed by actor, action and key; others also by profile. A new custom root's id is a UUID v5 over actor, action, key and request digest; a built-in root's id is a UUID v5 over its key.
- **Catalogue.** Each page is one SQL statement at the default isolation level, with eligibility filtered and the head revision joined before the keyset limit. No explicit transaction or root lock. The opaque cursor is canonical Base64URL of `[created_at, id]` (the exact PostgreSQL timestamp text, so microseconds survive), at most 512 characters, validated before SQL; the history cursor and the page-size rule sit beside it.
- **History pages** use an opaque cursor over the immutable revision number (canonical Base64URL, at most 14 characters) and lock the root `FOR SHARE` per page. Page sizes are integers from 1 to 50 for every list.
- **Visibility.** `changes.setVisibility` is a profile mutation: under the root lock, enabling compares the expected revision with the head before writing `is_public` and its receipt.
- **Receipt replay.** Create and copy replays lock the resulting root and require current history access to it (`canReadHistory`) before revealing the stored result or a conflict. Create and save check the content before the receipt, so a request that was accepted under an earlier bound or shape of the content is refused, or conflicts, when it is sent again.
- **Rules.** Who may do what is decided in one set of sharing rules. New selection requires the `OWNER` role, not just membership.
- **Built-ins** are published, archived and restored from [`content/storyteller/`](../../../content/storyteller) by [`storyteller-publish`](../../../tools/storyteller-publish/README.md). Transaction outcomes are classified from the error alone, relying on the pinned Drizzle patch ([`patches/drizzle-orm@0.45.2.patch`](../../../patches/drizzle-orm@0.45.2.patch)): COMMIT is sent only after the callback returns, and an acknowledged rollback throws `TransactionRollbackError`.
- **Skills.** Skill trees and blobs live in PostgreSQL behind Mastra's `VersionedSkillSource`; version numbering per name is serialized by an advisory lock. Each skill version commits with its blobs in its own Drizzle transaction; the profile revision and its revision-skill links (and, for a built-in, its release record) then commit together in the subsequent profile transaction. At runtime `pins.openSkills` mounts the pinned versions over the small `PostgresBlobStore`, which reads a blob only when a file is read and refuses deletion. Publication and reuse verify blob hashes and sizes; runtime reads through Mastra return the stored text without recomputing its hash. Limitation: a lone UTF-16 surrogate in skill text is stored as U+FFFD, the replacement node-postgres sends, and Mastra's `TextEncoder` hash covers the same replaced bytes, so nothing refuses it; only an in-memory source, not files on disk, can produce such text.
- **Why this storage stays:** `@mastra/pg` cannot join the Drizzle transaction, has no digest identity, uses text ids that the `uuid` foreign keys cannot target and exposes public delete and update operations, so it would need custom integration to keep these contracts. Hydrating each mission's complete skill bundles eagerly cost about 30 MiB of retained heap for 16 and 94 MiB for 64 sources of maximum-size skills, against under 1 MiB lazily; a cache to offset that is not wanted.

## Public entrypoints and consumers

| Export                           | Content                                                               | Callers in production code                                                                                                                                                                                                                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/storyteller`         | Profile operations and reads, selection, built-in publication, skills | `apps/api` stories catalogue (`reading.listSelectable`, `pins.findDefault`); Stories story creation and configuration save (`pins.requireSelectable`, `pins.readRevision`); Stories admission captures (`pins.readRevision`); Story Play starts (`pins.findPin`), story list (`pins.readNames`) and writer skills (`pins.openSkills`); `tools/storyteller-publish` |
| `@offscreen/storyteller/db`      | Drizzle tables                                                        | `tools/db-migrations`; read-only joins below                                                                                                                                                                                                                                                                                  |
| `@offscreen/storyteller/schemas` | Browser-safe schema: `profilePinSchema`                               | Stories and Story Play schemas                                                                                                                                                                                                                                                                                                |

The custom profile lifecycle (create, save, restore, copy, members, archive, visibility, profile reads and history) has no caller in production code yet, and neither has `builtins.resolveRelease`; only tests use them. `builtins.setArchived` is called by `storyteller-publish archive` and `restore`.

**Documented read-only joins:**

- Stories' configuration has a composite foreign key to `storyteller_profile_revision (profile_id, id)`, so a configuration can only pin a revision of the profile it names.

## Status and known gaps

"Connected" below means called by production source in `apps`, `packages` or `tools`; it does not claim deployed production execution.

**1. Built, tested at package scope, and connected to production code**

- Built-in publication, integrity refusals, truthful outcomes, exact recovery and archive/restore: [`storyteller-publish`](../../../tools/storyteller-publish/README.md).
- New story selection, exact pins and captured-revision reads (`pins.requireSelectable`, `pins.readRevision`, `profilePinSchema`): Stories creation, configuration save and admission captures. The names of pinned revisions (`pins.readNames`): Story Play's story list.
- The selectable catalogue and the default (`reading.listSelectable`, `pins.findDefault`): `apps/api` stories catalogue; the default also for a new story in Stories.
- Pinned skills for the writer (`pins.openSkills`): Story Play.

**2. Built and tested at package scope, not yet connected to production code**

Intended product operations, kept although nothing calls them yet: create, save, restore, copy, members, custom archive and restore, public visibility, `reading.getProfile`, `reading.getRevision`, `reading.listHistory` and `reading.list` (active and archived). `skills.publish` is the prepare-and-store operation that Storyteller, Stories and Story Play tests use to seed skills. The structure check lists these and their result types as unused exports; that is expected until the management API calls them.

**3. Not built**

- **Management API and UI.** No API route or web screen reaches the custom profile lifecycle or the active/archived catalogue.
- **Portrait, and reading a profile's skills** ([STL-31, STL-76](REQUIREMENTS.md#skills-and-portrait)).
- **Erasure** of a deleted account's profiles and of what has to go ([STL-81, STL-83, STL-92](REQUIREMENTS.md#erasure)).
- **Damage** is found only by the read for a story and by the default ([STL-53](REQUIREMENTS.md#invariants)).
- **A record of who archives a built-in, and why a release was made.** `storyteller-publish` prints the operator's label of an archiving and asks for no reason ([STL-90](REQUIREMENTS.md#built-in-profiles)).

**4. Deferred platform or product obligations**

- **Verified membership.** `changes.setMember` accepts any 1–256 character `targetUserId`. The verified-account boundary that will call it owns verification ([AuthN](../../platform/authn/README.md)); no such route exists yet.
- **Catalogue order index.** No index serves the `(created_at, id)` keyset. On a synthetic 200,000-profile catalogue an ordered index cut `reading.list` from about 30 ms to 5 ms but made the connected sparse `reading.listSelectable` about six times slower (about 100 ms against 17 ms), because the planner walked the index in order. Reconsider it together with an eligibility-first selectable query when `reading.list` gets its production consumer.

**5. Remaining test gaps**

- **HTTP catalogue response.** `apps/api` tests cover catalogue route matching only, not the response body. Add a witness with the management API integration.
- **Live publication.** The publisher is tested on disposable databases only; no publication against a real environment has run.
- **Commit-boundary limit.** A connection error noticed after the profile transaction's work completes but before COMMIT is sent is reported `unknown`, conservatively.

**Structure and ownership**

- **Direct cross-package reads.** Only the documented read-only joins above (the Stories composite foreign key and Story Play's context metadata). The migrations live in `packages/foundation/db/migrations`, registered by `tools/db-migrations`.

## Build and test

```bash
pnpm turbo run build typecheck --filter=@offscreen/storyteller
pnpm test:unit --filter=@offscreen/storyteller
```

`pnpm test:integration --filter=@offscreen/storyteller` needs PostgreSQL ([check and test a change](../../../docs/guides/testing.md)).
