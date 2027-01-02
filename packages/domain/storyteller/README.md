# @offscreen/storyteller

Storyteller profiles: reusable creative instructions a story is written with, and which writing skills they pin. The package owns their tables, rules and transactions.

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md)**, which also lists its [services](REQUIREMENTS.md#services) and [folders](REQUIREMENTS.md#folders). Participant-facing behavior is owned by [reusable profiles](../../../docs/product/storyteller/profiles-and-settings.md).

## How it is built

- **Tables.** Six tables in [`db/tables/`](src/db/tables): profile root, revision, member, receipt and built-in release in `profiles.table.ts`; which skills a revision carries in `storyteller-profile-revision-skill.table.ts`; `index.ts` is the `./db` entrypoint. Foreign keys restrict deletes. The runtime role cannot update revisions, revision-skill links or releases, or delete releases; a trigger lets a revision, its skill links and a request record be deleted only when the profile is custom and has no member.
- **Services.** `createStorytellerServices()` creates the six [services](REQUIREMENTS.md#services) once; none holds a database. With `cacheBuiltins` its `pins` keep the built-in revisions they read in memory ([STL-48 to STL-51](REQUIREMENTS.md#built-ins-in-memory)). A transaction that publishes a revision and then reads it could keep one that is rolled back; no story can reach that copy, because the revision's id is random and a stored pin has a foreign key to it. History reads load the skill links of a whole page in one statement.
- **Concurrency.** Every mutation of an existing profile locks the root row `FOR UPDATE`, then authorizes, then checks its receipt, then writes (`ProfileChangeService`). Single-profile reads, new selection and copy sources lock it `FOR SHARE`. There is no head column: the head is the highest revision number, read under the lock.
- **Receipts.** Create and copy receipts are keyed by actor, action and key; others also by profile. A new custom root's id is a UUID v5 over actor, action, key and request digest; a built-in root's id is a UUID v5 over its key.
- **Catalogue.** Each page is one SQL statement at the default isolation level, with eligibility filtered before the keyset limit. The selectable list reads the built-ins and the actor's own apart and looks up the head revision of the entries of the page alone ([STL-97](REQUIREMENTS.md#bounds)); `reading.list` joins the head revision before the limit. No explicit transaction or root lock. The opaque cursor is canonical Base64URL of `[created_at, id]` (the exact PostgreSQL timestamp text, so microseconds survive), at most 512 characters, validated before SQL; the history cursor and the page-size rule sit beside it.
- **History pages** use an opaque cursor over the immutable revision number (canonical Base64URL, at most 14 characters) and lock the root `FOR SHARE` per page. Page sizes are integers from 1 to 50 for every list.
- **Visibility.** `changes.setVisibility` is a profile mutation: under the root lock, enabling compares the expected revision with the head before writing `is_public` and its receipt.
- **Receipt replay.** Create and copy replays lock the resulting root and require current history access to it (`canReadHistory`) before revealing the stored result or a conflict. Create and save check the content before the receipt, so a request that was accepted under an earlier bound or shape of the content is refused, or conflicts, when it is sent again.
- **Rules.** Who may do what is decided in one set of sharing rules. New selection requires the `OWNER` role, not just membership.
- **Built-ins** are published, archived and restored from [`content/storyteller/`](../../../content/storyteller) by [`storyteller-publish`](../../../tools/storyteller-publish/README.md). Transaction outcomes are classified from the error alone, relying on the pinned Drizzle patch ([`patches/drizzle-orm@0.45.2.patch`](../../../patches/drizzle-orm@0.45.2.patch)): COMMIT is sent only after the callback returns, and an acknowledged rollback throws `TransactionRollbackError`.
- **Skills.** [Agents](../../ai/agents/README.md) keeps the skills and their versions ([AGT-190 to AGT-198](../../ai/agents/REQUIREMENTS.md#skills)); this package keeps which versions a revision carries. A skill version commits with its blobs in its own transaction; the profile revision and its revision-skill links (and, for a built-in, its release record) then commit together in the subsequent profile transaction.

## Public entrypoints and consumers

| Export                           | Content                                                       | Callers in production code                                                                                                                                                                                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/storyteller`         | Profile operations and reads, selection, built-in publication | `apps/api` stories catalogue (`reading.listSelectable`, `pins.findDefault`); Stories story creation and configuration save (`pins.requireSelectable`, `pins.readRevision`); Stories admission captures (`pins.readRevision`); Story Play starts (`pins.findPin`), story list (`pins.readNames`); `tools/storyteller-publish` |
| `@offscreen/storyteller/db`      | Drizzle tables                                                | `tools/db-migrations`; read-only joins below                                                                                                                                                                                                                                                                                 |
| `@offscreen/storyteller/schemas` | Browser-safe schema: `profilePinSchema`                       | Stories and Story Play schemas                                                                                                                                                                                                                                                                                               |

The custom profile lifecycle (create, save, restore, copy, members, archive, visibility, profile reads and history) has no caller in production code yet, and neither has `builtins.resolveRelease`; only tests use them. `builtins.setArchived` is called by `storyteller-publish archive` and `restore`.

**Documented read-only joins:**

- Stories' configuration has a composite foreign key to `storyteller_profile_revision (profile_id, id)`, so a configuration can only pin a revision of the profile it names.

## Status and known gaps

"Connected" below means called by production source in `apps`, `packages` or `tools`; it does not claim deployed production execution.

**1. Built, tested at package scope, and connected to production code**

- Built-in publication, integrity refusals, truthful outcomes, exact recovery and archive/restore: [`storyteller-publish`](../../../tools/storyteller-publish/README.md).
- New story selection, exact pins and captured-revision reads (`pins.requireSelectable`, `pins.readRevision`, `profilePinSchema`): Stories creation, configuration save and admission captures. The names of pinned revisions (`pins.readNames`): Story Play's story list.
- The selectable catalogue and the default (`reading.listSelectable`, `pins.findDefault`): `apps/api` stories catalogue; the default also for a new story in Stories.

**2. Built and tested at package scope, not yet connected to production code**

Intended product operations, kept although nothing calls them yet: create, save, restore, copy, members, custom archive and restore, public visibility, `reading.getProfile`, `reading.getRevision`, `reading.listHistory` and `reading.list` (active and archived). The structure check lists these and their result types as unused exports; that is expected until the management API calls them.

**3. Not built**

- **Management API and UI.** No API route or web screen reaches the custom profile lifecycle or the active/archived catalogue.
- **Portrait, and reading a profile's skills** ([STL-31, STL-76](REQUIREMENTS.md#skills-and-portrait)).
- **Erasure** of what has to go by law or for safety ([STL-83, STL-92](REQUIREMENTS.md#erasure)). The erasure of a deleted account's profiles (STL-81) is built; [Account Erasure](../account-erasure/README.md) asks for it, and nothing starts that yet.
- **Damage** is found only by the read for a story and by the default ([STL-53](REQUIREMENTS.md#invariants)).
- **A record of who archives a built-in, and why a release was made.** `storyteller-publish` prints the operator's label of an archiving and asks for no reason ([STL-90](REQUIREMENTS.md#built-in-profiles)).

**4. Deferred platform or product obligations**

- **Verified membership.** `changes.setMember` accepts any 1–256 character `targetUserId`. The verified-account boundary that will call it owns verification ([AuthN](../../platform/authn/README.md)); no such route exists yet.
- **A person's own profiles are not bounded.** A page of `reading.listSelectable` reads and sorts all of them, archived ones and every membership of the person included, and nothing limits how many those are. This is to be settled before creating a profile gets a route.
- **`reading.list` reads everything.** It reads every profile and revision. Measured on 2026-12-29 with invented profiles, one revision each and one in twenty public, one caller on one workstation: about 50 ms with 20,000. No index of today serves its public profiles. Three ways, for when it gets a route:
  - The three sources apart (built-in, own and shared, public), with an index on `(created_at, id)` of the public, active profiles: 0.8 ms with 20,000 and 0.7 ms with 200,000. Recommended. The index left the selectable list at about 1 ms.
  - The three sources apart without an index: 1.4 ms with 20,000 and 7.6 ms with 200,000; it grows with everybody's profiles.
  - Only an index, the query as it is: a partial one on the public profiles or a full one on the order changed nothing.

**5. Remaining test gaps**

- **HTTP catalogue response.** `apps/api` tests cover catalogue route matching only, not the response body. Add a witness with the management API integration.
- **Live publication.** The publisher is tested on disposable databases only; no publication against a real environment has run.
- **Commit-boundary limit.** A connection error noticed after the profile transaction's work completes but before COMMIT is sent is reported `unknown`, conservatively.

**Structure and ownership**

- **Direct cross-package reads.** Only the documented read-only joins above (the Stories composite foreign key and Story Play's context metadata). The migrations live in `tools/db-migrations/migrations`, generated from that tool's registry.

## Build and test

```bash
pnpm turbo run build typecheck --filter=@offscreen/storyteller
pnpm test:unit --filter=@offscreen/storyteller
```

`pnpm test:integration --filter=@offscreen/storyteller` needs PostgreSQL ([check and test a change](../../../docs/guides/testing.md)).
