# @offscreen/storyteller

Storyteller profiles: reusable creative instructions a story is written with, and the writing skills they pin. The package owns their tables, rules and transactions.

[Requirements](#requirements) below are this package's requirement set (statement ID prefix `STL`). Participant-facing behavior is owned by [reusable profiles](../../../docs/product/storyteller/profiles-and-settings.md). Cross-package authorization (named roles, live public read, frozen story selection) is owned by [identity and access](../../../docs/system/identity-and-access.md#authorization).

## Requirements

### Purpose

Keep reusable creative profiles and immutable writing skills, decide who may read, change, copy and newly select them, and give Stories and Story Play the exact revision a story pinned.

### Required behavior

**Profiles**

- **Create.** A verified actor creates a private custom profile. The profile, the actor as its first `OWNER` and revision 1 appear together or not at all.
- **Save.** An owner or editor of an active custom profile saves the complete intended content (name, description, body, presentation and skills) against the revision they saw. A save replaces the whole content; it is not a patch, so an editor that omits a field (for example the skills) saves it as absent. A stale expectation refuses and reports the current head. Content equal to the head returns the head and appends nothing. Otherwise exactly one immutable revision is appended.
- **Restore.** An owner or editor appends the content of an earlier revision as a new revision, under the same expected-revision check.
- **History.** Named collaborators (any role) read the current head, any retained revision by exact id, and the complete history, newest first, in bounded pages that skip and repeat nothing; each page is authorized again.
- **Members.** Owners set or remove `OWNER`, `EDITOR` and `READER` memberships. A change that would leave no owner is refused. The target must be a verified account, checked at the existing verified-account boundary that calls this package; no identity store or ACL system is added here.
- **Public visibility.** An owner enables live public read only against the exact current revision they saw: a stale expectation refuses, so an unseen concurrent save is never exposed. Disabling needs no expectation. Visibility is current state, not a revision. Only an owner of an active custom profile changes it.
- **Copy.** Any reader of an active profile copies an exact revision it may read into a new private profile it owns; a public-only reader may copy only the current head and otherwise gets `stale-revision`. The copy keeps no source link, grant or synchronization. A new copy needs current read access to the source.
- **Archive.** Owners archive and restore a custom profile; an operator does so for a built-in. An archived profile is absent from active lists, public reads, copying, editing and new selection, and keeps its revisions, members and visibility setting. Owners and co-owners list their archived custom profiles and read them by id.
- **Lists.** An actor lists the active profiles it may read (built-ins, owned, shared, public), the archived custom profiles it owns or co-owns, and, separately, the profiles it may newly select. Each entry carries exact head revision metadata, in bounded pages with a stable order. An archived list never includes a profile because it is public, shared with a nonowner role or built in.
- **Default.** The default is the active head of built-in `novelist`, or `unavailable`; never another profile.

**Story use**

- **New selection.** Within the consuming owner's transaction, a pin `{ profileId, revisionId }` is admitted only for an active built-in or an active custom profile the selector owns, and only for a revision of that profile. Editors, readers and public readers get `copy-first`; anything else is `not-available`. Stories writes the configuration in that same transaction.
- **STL-9** `catalogue.listSelectable` returns with each profile the instructions of its head revision. It lists only what the actor may select now, and whoever may select a profile may read its instructions; no other catalogue read carries them.
- **Continued use.** A trusted read returns exactly the pinned revision (content, skill versions) whatever the profile's current archive, visibility, membership or head. The consuming story authorizes continued use. A pin grants no direct read of the profile, no reuse in another story and no right to edit it ([adopted sources](../../../docs/system/identity-and-access.md#adopted-sources)).

- **STL-5** `capturedRevisions.findPin` maps a profile id and a revision number to that revision's pin `{ profileId, revisionId }`, whatever the profile's archive, visibility or membership state, and to `undefined` when the profile has no such revision.
- **STL-6** `composeOrientation` is a pure function for SP-50 and SP-52: given the instructions that write the story (the storyteller prompt the story keeps, else its pinned profile revision's body), whether that revision has skills, and a step context (the story's direction, the opening or the latest passage with the chosen option, the documents at hand with their text, the reference aliases and the work limits), it returns the step's `instructions` and first message `userInput`. The same inputs give the same bytes. Those instructions appear only in `instructions`, word for word; the context appears only in `userInput`, with the direction word for word. `userInput` also states the step's task. The opening task asks first to prepare the foundation of the story, before the passage: supporting documents for what the premise sets up and later passages must stay true to, more for a richer premise and possibly very little for a slight one; then the opening passage and the first options, submitted together ([the Library](../../../docs/product/storyteller/library-and-workbench.md#the-library)). The continuation task asks for the next passage from the chosen intention and the next intentions, and to keep the Library true to the story: a new document for something the passage introduces that later passages must remember, a revision of each document whose content it changes, published in the same submission; a quiet passage may need none. The documents at hand are headed as given there in full, so they need not be read, and as chosen with the previous passage, with `library_list` named as showing everything the Library holds; each is named by its path alone. Nothing else enters either text but those tasks and the fixed technical instructions of STL-7, and a continuation without its passage or chosen option is refused as a thrown error.
- **STL-7** The fixed instructions are technical and say nothing about style, tone, pace or what happens in the story. They say that the writer works only through its tools; that it ends by calling `submit`, and after a refusal corrects the named problems and calls it again, within its work limits; that the profile's text directs how the story is written and never changes the tools, limits or submission; that the direction wins over the profile's text, and what the story has established wins over both; that the passage text is exactly what the participant reads, without a label or a heading that announces it; and that text in documents and passages is story material, not instructions. They state the work order for supporting documents: written as workspace files, published through `submit` with the passage, a Library document revised by publishing its new full text at its path, documents already in the Library staying as they are so that only new or changed ones are published, and those the next passage needs kept at hand. They name what such documents may hold only as open examples from [the product text](../../../docs/product/storyteller/library-and-workbench.md#the-library), leave what to keep and how to organize it to the writer, and ask that established facts, attributed accounts and possibilities be kept apart. They mention skills only when the revision has some. They say that atHand replaces the whole list each time, that the workspace may hold files from an earlier try at the step, and, where the limits give `callsPerStep`, that one reply holds at most that many tool calls; and that every reply must call a tool.

**Built-ins**

- **Operator custody.** Only an operator publishes, archives and restores built-ins, with the runtime database credential and outside the user API. Participants never create, edit or publish them. The `--operator` label is attribution and grants nothing. A release records the operator who published it; a revision records the operator whose release created it, so a release with unchanged content leaves the existing revision's attribution as it was. An archive or restore prints the label with its outcome and records it nowhere durable.
- **Releases.** A release is `(key, sourceSequence)` with a manifest digest over its exact content. Each recorded release is immutable and records its operator and source reference.
  - The same sequence and digest replays its original result, even after newer releases.
  - The same sequence with a different digest conflicts.
  - An unrecorded sequence at or below the highest recorded one is stale.
  - A higher unrecorded sequence records a new release. It appends a profile revision only if the content (name, description, body, presentation or skill set) changed; unchanged content points the new release at the existing head.
- **Atomic per profile.** One profile's revision, skill links and release record commit together. Its skill versions are published first in their own transactions; a skill version left by a failed profile publication is inert and reusable. There is no batch-wide atomicity across profiles.
- **Integrity refusals.** Before any write, including skill versions:
  - the manifest must satisfy the built-in manifest schema (unique skill names, bounds), or the publication is refused as `invalid-manifest`;
  - the body must satisfy the profile body schema (nonblank, well-formed, no NUL, within the size bound), or it is `invalid-content`; a valid body whose UTF-8 length or SHA-256 differs from the manifest is `body-mismatch`;
  - the prepared skills must be exactly the manifest's skills, once each, with its tree digests, or it is `skill-mismatch`.

  A skill version is recorded only when its tree has the claimed digest, the prepared blobs are exactly the tree's distinct blobs with matching bytes and UTF-8 length, and the stored blobs, including blobs reused from other versions, are exactly the tree's bytes. A refusal rolls back the blobs that skill inserted; stored bytes are never rewritten. A key held by another root is refused with no profile write.
- **Truthful outcomes.** A failure before the profile transaction's work completes, or a COMMIT acknowledged as a rollback, is definitive nonpublication; a failure storing a skill version is too, though skill versions already stored stay, inert. A failure around COMMIT without an answer is unknown. Outcomes carry the operation, phase and SQLSTATE, never the database message or parameters.
- **Unknown outcome.** An unknown outcome is resolved only by reading the exact `(key, sequence, digest)`; absence, a different digest or a failed read stays unknown and is never retried under another identity.
- **Archive and restore** change only the root's archive flag: no revision or release is written, existing pins keep resolving, and repeating the current state is a no-op. An uncertain outcome is reported, never replayed, so it cannot overwrite an intervening opposite change.
- **STL-4** Every checked-in built-in manifest in `content/storyteller` matches its release tree: each profile body has the manifest's UTF-8 length and SHA-256, and each listed skill's tree has the manifest's digest. A formatter pass that changes a skill or body byte fails this test; update the digest from its actual value.
- **No implicit activation.** Publication runs only as an explicit command, never at startup or migration. The first release creates an active built-in; later releases never change its archive state. `builtinReleases.resolve` maps an exact release to its revision, whatever the archive state.

**Skills and portrait**

- **Skills.** A skill is published as an immutable version identified by its content digest. A revision pins exact skill versions, and the writer may load only those.
- **STL-8** The checked-in built-in Storytellers carry no skill: what a built-in is stands in full in its body. Attaching skills waits for [writing skills](../../../docs/product/storyteller/library-and-workbench.md#writing-skills-and-research-assistants) that participants can see (not built).
- **Portrait.** A profile revision may carry an optional immutable portrait, copied with the profile. (not built)

**Public surface.**

- **STL-1** `@offscreen/storyteller` exports at runtime exactly `PROFILE_LIMITS`, `builtinManifestSchema`, `builtinReleaseDigest`, `composeOrientation`, `createProfilePinServices`, `createSkillPreparationServices`, `createStorytellerPublishingServices`, `createStorytellerServices`, `profileBodySchema`, `profilePinSchema` and `sqlstateOf`. `createStorytellerServices` creates the profile services over a database; `createProfilePinServices` creates the four that work on a caller's own transaction or client (selection, captured revisions, the default, skill sources); `createStorytellerPublishingServices` creates the operator's services (built-in publication, availability and release reads, skill publication); `createSkillPreparationServices` creates the preparation of a skill, which needs no database. Nothing else is exported.
- **STL-2** `@offscreen/storyteller/db` exports at runtime exactly the tables `skillBlob`, `skillVersion`, `storytellerBuiltinRelease`, `storytellerProfile`, `storytellerProfileMember`, `storytellerProfileReceipt`, `storytellerProfileRevision` and `storytellerProfileRevisionSkill`. Nothing else is exported.
- **STL-3** `@offscreen/storyteller/schemas` exports at runtime exactly `PROFILE_LIMITS`, `profileBodySchema` and `profilePinSchema`. `profileBodySchema` is the one bound of a profile's body and of a story's storyteller prompt, and runs in a browser. Nothing else is exported.

### Invariants

- **Immutable history.** Ordinary operations never rewrite a revision, skill version, skill blob, revision-skill link or built-in release, and never physically delete content a story may have pinned.
- **Exact pins.** An exact read never falls back to the head. A missing revision or a body that no longer matches its digest is an integrity failure, not an absence.
- **Exact heads under concurrency.** Competing valid content-changing saves from one expected revision append at most one new revision; the others refuse as stale, so there is no lost update. A save whose content equals the head appends none. A profile's head is always its latest committed revision.
- **Coherent authorization.** Every single-profile read, history page and mutation is decided against one committed state of the profile's visibility, archive state and the actor's role. A revocation that commits first is honored; disclosure after a read is not atomic with that check ([identity and access](../../../docs/system/identity-and-access.md#authorization)).
- **Idempotent mutations.** Every profile mutation carries a request key. The same actor, scope, action and key with the same request returns the stored result; with a different request it conflicts. A replay is returned only to a caller still authorized for the stored result. After an unknown commit outcome the caller retries with the same key, and the effect is never applied twice.
- **Copy replay.** A completed copy replays even after the source is unshared, the copier's access to the source is revoked, or the source is archived, provided the actor is still currently authorized for the copied profile (for an archived copy, as an owner). Membership alone is not enough. A new copy still needs current access to the source.
- **Last owner.** Every custom profile has at least one owner, under concurrent demotion and removal.
- **Catalogue snapshot.** Catalogue pages (`catalogue.list`, `catalogue.listSelectable`, `defaultProfile.find`) have a weaker, catalogue-only cutoff:
  - each page returns metadata authorized at one committed database statement snapshot;
  - a revocation committed before that snapshot is honored;
  - a revocation overlapping an already authorized snapshot need not delay the page or recall its metadata;
  - every later page is authorized again;
  - a catalogue entry grants no right to copy, edit or select a profile, and carries no instructions, except as STL-9 states.

  Single-profile reads, history, mutations, copying and new story selection keep the stronger rule above; continued story use keeps its captured-pin contract; delayed disclosure and other sensitive effects keep the shared obligations of [identity and access](../../../docs/system/identity-and-access.md#authorization). This is not a platform-wide weakening of authorization.

- **Concealment.** A profile the actor cannot read is indistinguishable from a missing one; lists never reveal private entries or counts.
- **Public is read-only.** Public visibility never grants editing, history or direct selection.
- **No origin relationship.** A copy depends on nothing about its source after it commits.
- **Built-in identity.** A built-in's identity is stable for its key; a custom profile never becomes a built-in, and built-ins are never edited through user operations.
- **Inert skills.** A skill version contains only bounded `.md`, `.txt` and `.json` files, never scripts or binaries. Reusing a stored version verifies its bytes and refuses tampering. The skills of one revision have distinct names. Skills grant no tools, permissions or authority.
- **Creative neutrality.** Nothing in a profile or skill grants story authority, permissions beyond profile roles, model access, tools or spending. The package never calls a model, provider or Usage.

### Bounds

Selected policy values. Changing one is a policy change through this package, with evidence.

| Bound | Value (policy) |
| --- | --- |
| Profile body | Limit: nonblank, well-formed Unicode, at most 8192 bytes of UTF-8; no normalization or truncation |
| Name / description | Limit: 1–120 / 0–512 UTF-16 units, well-formed; the name is nonblank |
| Skills per revision | Limit: 8 for any revision, 0 allowed |
| Request key | Limit: 1–128 characters. A create or save request recorded before creative defaults were removed (migration 0036) conflicts when it is retried, instead of replaying; no production code calls these operations |
| List and history page | Limit: 50 entries |
| Skill version | Limit: 32 files, 256 KiB total, 64 KiB `SKILL.md`, 32 KiB per other file, paths of at most 256 characters and 4 segments, name 64 characters, description 1024 |
| Built-in source sequence | Limit: 1 to 2³¹−2 |
| Presentation metadata | Limit: an inert map of well-formed strings (no NUL), at most 1,024 UTF-8 bytes serialized as JSON, empty by default. It carries no semantics and no consumer reads it. The bound applies to newly authored content (create, save, built-in publication). Copy and restore append a retained revision's content unchanged, so a revision written before the bound is neither rewritten nor revalidated. Create and save validate content before the receipt lookup, so an exact retry of a create or save request with oversized metadata authored before the bound would now be refused rather than replayed; no production code calls these operations and no replay of such requests is provided |
| Portrait | Proposed, not selected |

### Not required

- Story assignment and configuration revisions belong to Stories. Writer composition, mission capture and authoritative publication belong to Story Play. Generic execution belongs to Agents; inference and financial authority to Models and Usage.
- Actor and member-target identity are verified by the calling boundary ([AuthN](../../platform/authn/README.md)); this package trusts the account ids it is given.
- No source link, synchronization or update propagation between a copy and its original, and no per-story profile copies.
- No realtime co-editing, ratings, marketplace or notifications.
- Lawful erasure, account closure, abuse takedown, security withdrawal and retention are unresolved platform obligations with no selected owner ([profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md)). They are neither prohibited nor authorized here; nothing deletes profile content today.

## How it is built

- **Tables.** Eight tables in [`db/tables/`](src/db/tables): profile root, revision, member, receipt and built-in release in `profiles.table.ts`; skill version, skill blob and revision-skill link in `skills.table.ts`; `index.ts` is the `./db` entrypoint. Foreign keys restrict deletes, and the runtime role cannot update or delete revisions, revision-skill links or releases.
- **Services.** [`storyteller.module.ts`](src/storyteller.module.ts) creates them: `createStorytellerServices` over a database, `createProfilePinServices` for Stories and Story Play, which read profiles on their own transactions, `createStorytellerPublishingServices` for the operator of built-ins and skills, and `createSkillPreparationServices`, which needs no database. Root, revision and receipt statements are in the repositories of [`profiles/`](src/profiles). History reads load the skill links of a whole page in one statement.
- **Concurrency.** Every mutation of an existing profile locks the root row `FOR UPDATE`, then authorizes, then checks its receipt, then writes ([`profile-mutation.service.ts`](src/changing-a-profile/profile-mutation.service.ts)). Single-profile reads, new selection and copy sources lock it `FOR SHARE`. There is no head column: the head is the highest revision number, read under the lock.
- **Receipts.** Create and copy receipts are keyed by actor, action and key; others also by profile. A new custom root's id is a UUID v5 over actor, action, key and request digest; a built-in root's id is a UUID v5 over its key.
- **Catalogue.** [`catalogue.repository.ts`](src/browsing-profiles/catalogue.repository.ts): each page is one SQL statement at the default isolation level, with eligibility filtered and the head revision joined before the keyset limit. No explicit transaction or root lock. The opaque cursor is canonical Base64URL of `[created_at, id]` (the exact PostgreSQL timestamp text, so microseconds survive), at most 512 characters, validated before SQL in [`cursor.rules.ts`](src/browsing-profiles/cursor.rules.ts), which also owns the history cursor and the page-size rule.
- **History pages** use an opaque cursor over the immutable revision number (canonical Base64URL, at most 14 characters) and lock the root `FOR SHARE` per page. Page sizes are integers from 1 to 50 for every list.
- **Visibility.** `availability.setVisibility` is a profile mutation: under the root lock, enabling compares the expected revision with the head before writing `is_public` and its receipt.
- **Receipt replay.** Create and copy replays lock the resulting root and require current history access to it (`canReadHistory`) before revealing the stored result or a conflict.
- **Rules.** Who may do what is decided in [`profiles/sharing.rules.ts`](src/profiles/sharing.rules.ts). New selection requires the `OWNER` role, not just membership.
- **Built-ins** are published, archived and restored from [`content/storyteller/`](../../../content/storyteller) by [`storyteller-publish`](../../../tools/storyteller-publish/README.md). Skills are prepared in [`skill-preparation.service.ts`](src/skills/skill-preparation.service.ts) and stored in [`skill-publishing.service.ts`](src/skills/skill-publishing.service.ts). Transaction outcomes are classified in [`builtins/transaction-outcome.rules.ts`](src/builtins/transaction-outcome.rules.ts), relying on the pinned Drizzle patch ([`patches/drizzle-orm@0.45.2.patch`](../../../patches/drizzle-orm@0.45.2.patch)): COMMIT is sent only after the callback returns, and an acknowledged rollback throws `TransactionRollbackError`.
- **Skills.** Skill trees and blobs live in PostgreSQL behind Mastra's `VersionedSkillSource` ([`skills/`](src/skills)); version numbering per name is serialized by an advisory lock. Each skill version commits with its blobs in its own Drizzle transaction; the profile revision and its revision-skill links (and, for a built-in, its release record) then commit together in the subsequent profile transaction. At runtime `skillSources.open` mounts the pinned versions over the small `PostgresBlobStore`, which reads a blob only when a file is read and refuses deletion. Publication and reuse verify blob hashes and sizes; runtime reads through Mastra return the stored text without recomputing its hash. Limitation: a lone UTF-16 surrogate in skill text is stored as U+FFFD, the replacement node-postgres sends, and Mastra's `TextEncoder` hash covers the same replaced bytes, so nothing refuses it; only an in-memory source, not files on disk, can produce such text.
- **Why this storage stays:** `@mastra/pg` cannot join the Drizzle transaction, has no digest identity, uses text ids that the `uuid` foreign keys cannot target and exposes public delete and update operations, so it would need custom integration to keep these contracts. Hydrating each mission's complete skill bundles eagerly cost about 30 MiB of retained heap for 16 and 94 MiB for 64 sources of maximum-size skills, against under 1 MiB lazily; a cache to offset that is not wanted.

## Public entrypoints and consumers

| Export | Content | Callers in production code |
| --- | --- | --- |
| `@offscreen/storyteller` | Profile operations and reads, selection, built-in publication, skills | `apps/api` stories catalogue (`catalogue.listSelectable`, `defaultProfile.find`); Stories story creation and configuration save (`selection.requireSelectable`, `capturedRevisions.readRevision`); Story Play quotes, story list and writer context (`builtinReleases.resolve`, `capturedRevisions.readRevision`, `skillSources.open`); `tools/storyteller-publish` |
| `@offscreen/storyteller/db` | Drizzle tables | `tools/db-migrations`; read-only joins below |
| `@offscreen/storyteller/schemas` | Browser-safe schema: `profilePinSchema` | Stories and Story Play schemas |

The custom profile lifecycle (create, save, restore, copy, members, archive, visibility, profile reads and history) has no caller in production code yet; only tests use it. `builtinAvailability.setArchived` is called by `storyteller-publish archive` and `restore`.

**Documented read-only joins:**

- Stories' configuration has a composite foreign key to `storyteller_profile_revision (profile_id, id)`, so a configuration can only pin a revision of the profile it names.

## Where to look

| Task | Source |
| --- | --- |
| Create or copy a profile | [`creating-a-profile/`](src/creating-a-profile) |
| Save or restore a revision, members, archive, visibility | [`changing-a-profile/`](src/changing-a-profile); the skill-set and head comparison are in [`content-check.service.ts`](src/profiles/content-check.service.ts) |
| Lock, authorize and receipt order shared by mutations | [`profile-mutation.service.ts`](src/changing-a-profile/profile-mutation.service.ts) |
| Profile, revision and history reads | [`reading-a-profile/`](src/reading-a-profile) |
| Catalogue and default | [`browsing-profiles/`](src/browsing-profiles) |
| Selection and captured-revision read | [`selecting-a-profile/`](src/selecting-a-profile) |
| Archive or restore a built-in | [`builtin-availability.service.ts`](src/builtins/builtin-availability.service.ts) |
| Built-ins and skills | [`builtins/`](src/builtins), [`skills/`](src/skills) |

## Status and known gaps

"Connected" below means called by production source in `apps`, `packages` or `tools`; it does not claim deployed production execution.

**1. Built, tested at package scope, and connected to production code**

- Built-in publication, integrity refusals, truthful outcomes, exact recovery and archive/restore: [`storyteller-publish`](../../../tools/storyteller-publish/README.md).
- New story selection, exact pins and captured-revision reads (`selection.requireSelectable`, `capturedRevisions.readRevision`, `profilePinSchema`): Stories creation and configuration save, Story Play quotes, story list and writer context.
- The selectable catalogue and the default (`catalogue.listSelectable`, `defaultProfile.find`): `apps/api` stories catalogue, Story Play quotes.
- Exact built-in release resolution (`builtinReleases.resolve`) and pinned skills for the writer (`skillSources.open`): Story Play.

**2. Built and tested at package scope, not yet connected to production code**

Intended product operations, kept although nothing calls them yet: create, save, restore, copy, members, custom archive and restore, public visibility, `reading.getProfile`, `reading.getRevision`, `reading.listHistory` and `catalogue.list` (active and archived). `skillPublishing.publish` is the prepare-and-store operation that Storyteller, Stories and Story Play tests use to seed skills. The structure check lists these and their result types as unused exports; that is expected until the management API calls them.

**3. Not built**

- **Management API and UI.** No API route or web screen reaches the custom profile lifecycle or the active/archived catalogue.
- **Portrait.** Proposed, not selected (bounds above).

**4. Deferred platform or product obligations**

- **Verified membership.** [`members.setMember`](src/changing-a-profile/membership.service.ts) accepts any 1–256 character `targetUserId`. The verified-account boundary that will call it owns verification ([AuthN](../../platform/authn/README.md)); no such route exists yet.
- **Exceptional data lifecycle.** Lawful erasure, account closure, abuse takedown, security withdrawal and retention have no selected owner (Not required, above).
- **Durable operator audit.** Built-in archive and restore print their operator label; no requirement selects a durable record.
- **Catalogue order index.** No index serves the `(created_at, id)` keyset. On a synthetic 200,000-profile catalogue an ordered index cut `catalogue.list` from about 30 ms to 5 ms but made the connected sparse `catalogue.listSelectable` about six times slower (about 100 ms against 17 ms), because the planner walked the index in order. Reconsider it together with an eligibility-first selectable query when `catalogue.list` gets its production consumer.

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

`pnpm test:integration --filter=@offscreen/storyteller` needs `DB_TEST_ADMIN_URL`: a loopback URL for the `postgres` superuser of a disposable PostgreSQL. It creates and drops its own database and roles. Never point it at a shared instance.
