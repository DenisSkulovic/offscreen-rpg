# @offscreen/storyteller

Storyteller profiles: reusable creative instructions a story is written with, and the writing skills they pin. The package owns their tables, rules and transactions.

[Requirements](#requirements) below are this package's requirement set. Player-facing behavior is owned by [reusable profiles](../../../docs/product/storyteller/profiles-and-settings.md#reusable-profiles). Cross-package authorization (named roles, live public read, frozen story selection) is owned by [selected resource authorization](../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1). Design history: [STO-D01](../../../work/designs/open/storyteller/README.md). The source is built and source-tested; that is not operational qualification or activation.

## Requirements

### Purpose

Keep reusable creative profiles and immutable writing skills, decide who may read, change, copy and newly select them, and give Stories and Story Play the exact revision a story pinned.

### Required behavior

**Profiles**

- **Create.** A verified actor creates a private custom profile. The root, the actor as first `OWNER`, revision 1 and the receipt commit together.
- **Save.** An owner or editor of an active custom profile saves against an expected revision. A stale expectation refuses with the current head; saving content equal to the head returns the head and appends nothing. Otherwise one immutable revision is appended.
- **Restore.** An owner or editor appends the content of an earlier revision as a new revision, under the same expected-revision check.
- **History.** Named collaborators (any role) read the current head, every retained revision by exact id, and the complete history in pages. Complete paging is (not built).
- **Members.** Owners set or remove `OWNER`, `EDITOR` and `READER` memberships of verified accounts. Refused when it would leave no owner.
- **Public visibility.** An owner enables live public read only against the exact current revision they saw: a stale expectation refuses, so an unseen concurrent save is never exposed. Disabling needs no expectation. Visibility is current state, not a revision. (not built)
- **Copy.** Any reader of an active profile copies an exact revision it may read into a new private profile it owns; a public-only reader may copy only the current head and otherwise gets `stale-revision`. The copy stores no source link, grant or synchronization.
- **Archive.** Owners archive and restore a custom profile; an operator does so for a built-in. An archived profile is absent from active lists, public reads, copying, editing and new selection, and keeps its revisions, members and visibility setting. Owners can list their archived profiles (not built) and read them by id.
- **Lists.** An actor lists the active profiles it may read (built-ins, owned, shared, public) and, separately, those it may newly select, with their head revision and metadata, in stable keyset pages.
- **Default.** The default is the active head of built-in `novelist`, or `unavailable`; never another profile.

**Story use**

- **New selection.** Inside the caller's transaction, a pin `{ profileId, revisionId }` is admitted only for an active built-in or an active custom profile the selector owns, and only for a revision of that profile. Editors, readers and public readers get `copy-first`; anything else is `not-available`.
- **Continued use.** A trusted read returns exactly the pinned revision (content, skill versions, creative defaults) whatever the profile's current archive, visibility, membership or head. Authorization of continued use belongs to the consuming story.

**Built-ins and skills**

- **Built-in publication.** An operator explicitly publishes a reviewed release `(key, sourceSequence, manifest)`. The same release replays; the same sequence with different content conflicts; a sequence at or below the latest recorded one is stale; a higher one appends a revision only when content changed. Publication never changes archive state and never runs implicitly at startup or migration. `resolveBuiltinRelease` maps an exact release to its revision.
- **Skill publication.** A skill is published as an immutable version identified by its tree digest. A revision pins exact skill versions, and the writer may load only those.
- **Creative defaults.** A revision may carry typed writer-facing defaults (`WriterFacingSettingsV1`, exported from `./schemas`). They take part in revision identity, equality, copy and restore like the body. Their meaning and precedence are owned by [creative settings](../../../docs/product/storyteller/profiles-and-settings.md#settings-with-distinct-meanings): application invariants, campaign permissions, mechanical facts and explicit overrides all outrank them.
- **Portrait.** A profile revision may carry an optional immutable portrait, copied with the profile. (not built)

### Invariants

- **Immutable history.** Revisions, skill versions, skill blobs, revision-skill links and built-in releases are never updated or deleted. Nothing in the schema cascades a delete.
- **Exact pins.** An exact read never falls back to the head. A missing revision or a body that no longer matches its digest is an integrity failure, not an absence.
- **Serialized changes.** Every change to an existing profile locks its root, checks the actor's current role inside that transaction, and appends at most one revision. The head is the highest revision of the profile.
- **Idempotent mutations.** Every profile mutation carries a request key. The same actor, scope, action and key with the same request returns the stored result; with a different request it conflicts. A replay is returned only to a caller still authorized at the time. A copy replay is found before the source is read, so it survives later unsharing or archive of the source. After an unknown commit outcome, the caller retries the same key; publication resolves by reading the exact release.
- **Last owner.** Every custom profile has at least one owner, under concurrent demotion and removal.
- **Concealment.** A profile the actor cannot read is indistinguishable from a missing one; lists never reveal private entries or counts.
- **Public is read-only.** Public visibility never grants editing, history or direct selection.
- **No origin relationship.** A copy depends on nothing about its source after it commits.
- **Built-in identity.** A built-in root id is derived from its key; a custom profile never becomes a built-in, and built-ins are never edited through user operations.
- **Inert skills.** A skill version contains only bounded `.md`, `.txt` and `.json` files, never scripts or binaries. Reusing a stored version verifies its bytes and refuses tampering. The skills of one revision have distinct names. Skills grant no tools, permissions or authority.
- **Creative neutrality.** Nothing in a profile or skill grants game authority, permissions beyond profile roles, model access, tools or spending. The package never calls a model, provider or Usage.

### Bounds

Selected policy values. Changing one is a policy change through this package, with evidence.

| Bound | Value (policy) |
| --- | --- |
| Profile body | Limit: 1 to 8 KiB of UTF-8, nonblank, well-formed Unicode, no normalization or truncation |
| Name / description | Limit: 1–120 / 0–512 UTF-16 units, well-formed |
| Skills per revision | Limit: 8 for any revision; a built-in release needs at least 1 |
| Request key | Limit: 1–128 characters |
| List and history page | Limit: 50 entries |
| Skill version | Limit: 32 files, 256 KiB total, 64 KiB `SKILL.md`, 32 KiB per other file, paths of at most 256 characters and 4 segments, name 64 characters, description 1024 |
| Built-in source sequence | Limit: 1 to 2³¹−2 |
| Creative defaults | Owned by [CONVERGENCE §5](../../../work/designs/committee/first-playable/CONVERGENCE.md#51-persisted-shape) |
| Presentation metadata | Must be bounded and inert. Needs clarification: no bound is selected or enforced. |
| Portrait | Proposed in [E1 §3](../../../work/designs/open/storyteller/E1-PROFILES-CANDIDATE.md#portrait-ordinary-profile-owned-image-no-new-media-service), not selected |

### Not required

- Story assignment, configuration revisions and effective settings belong to Stories. Writer composition, mission capture and authoritative publication belong to Story Play. Generic execution belongs to Agents; inference and financial authority to Models and Usage.
- Actor identity is verified by the calling boundary ([AuthN](../../platform/authn/README.md)); this package trusts the `actorId` it is given.
- No source link, synchronization or update propagation between a copy and its original, and no per-story profile copies.
- No realtime co-editing, ratings, marketplace or notifications.
- No physical deletion. Account closure, abuse takedown, legal erasure and retention have no selected owner yet ([product note](../../../docs/product/storyteller/profiles-and-settings.md#reusable-profiles)).

## What it holds

- Eight tables in [`db/tables.ts`](src/db/tables.ts): profile root, revision, member, receipt, skill version, skill blob, revision-skill link and built-in release. There is no head column.
- Who may do what is decided in [`sharing.ts`](src/sharing.ts). New selection requires the `OWNER` role, not just membership.
- Built-in profiles are published from [`content/storyteller/`](../../../content/storyteller) by [`storyteller-publish`](../../../tools/storyteller-publish/README.md).
- Skill trees and blobs live in PostgreSQL behind Mastra's `VersionedSkillSource` ([`skills/`](src/skills)).

## Public entrypoints and consumers

| Export | Content | Production consumers |
| --- | --- | --- |
| `@offscreen/storyteller` | Profile operations and reads, selection, built-in publication, skills | `apps/api` stories catalogue (`listSelectableProfiles`, `defaultProfile`); Stories story creation and configuration save (`requireSelectableProfileInTransaction`, `readProfileRevision`); Story Play quotes, story list and writer context (`resolveBuiltinRelease`, `readProfileRevision`, `skillSourceFor`); `tools/storyteller-publish` |
| `@offscreen/storyteller/db` | Drizzle tables | `tools/db-migrations`; read-only joins below |
| `@offscreen/storyteller/schemas` | Browser-safe schemas: `profilePinSchema`, `writerFacingSettingsSchema` | Stories and Story Play schemas |

The custom profile lifecycle (create, save, restore, copy, members, archive, profile reads and history) and `setBuiltinAvailability` have no production caller yet; only tests use them.

**Documented read-only joins:**

- Stories' configuration has a composite foreign key to `storyteller_profile_revision (profile_id, id)`, so a configuration can only pin a revision of the profile it names.
- Story Play's [context metadata](../story-play/src/inspection/context-metadata.ts) reads `storyteller_profile_revision`, `storyteller_profile_revision_skill` and `skill_version` for inspection. It reads metadata only, never writes.

## Where to look

| Task | Source |
| --- | --- |
| Create a profile | [`profiles/create-profile.ts`](src/profiles/create-profile.ts) |
| Copy a profile | [`clone-profile.ts`](src/clone-profile.ts) (shares `createRoot` with creation) |
| Save or restore a revision | [`profiles/revisions.ts`](src/profiles/revisions.ts) |
| Add, change or remove members | [`profiles/members.ts`](src/profiles/members.ts) |
| Archive or restore | [`profiles/availability.ts`](src/profiles/availability.ts), [`builtins/availability.ts`](src/builtins/availability.ts) |
| Lock, authorize and receipt order shared by mutations | [`profiles/mutation.ts`](src/profiles/mutation.ts) |
| Queries, list and detail reads | [`profiles/queries.ts`](src/profiles/queries.ts), [`profiles/reads.ts`](src/profiles/reads.ts) |
| Selection and captured-revision read | [`profile-use.ts`](src/profile-use.ts) |
| Built-ins and skills | [`builtins/`](src/builtins), [`skills/`](src/skills) |

## Known gaps

Inspected at `main` `19de59dea` (2026-12-09).

- **Public visibility has no mutation.** `is_public` is read by [`sharing.ts`](src/sharing.ts) and [`profiles/reads.ts`](src/profiles/reads.ts) but nothing sets it; tests set it directly.
- **History stops at 50.** [`listProfileHistory`](src/profiles/reads.ts) returns the newest page with no cursor; older revisions are reachable only by exact id.
- **Archived profiles cannot be found.** `listProfiles` excludes archived roots and there is no owner list of archived profiles; `getProfile` by id still works for owners.
- **Presentation is unbounded.** `presentation` is `z.record(z.string(), z.string())` in [`profiles/schemas.ts`](src/profiles/schemas.ts) with no database check.
- **Member targets are unverified.** [`setProfileMember`](src/profiles/members.ts) accepts any 1–256 character `targetUserId`; the requirement is a verified account. No route exists yet to do it at the boundary.
- **No built-in archive command.** `setBuiltinAvailability` exists but `storyteller-publish` does not call it, and its `operator` argument is not recorded.
- **No management routes or screens.** No API route or web screen reaches the custom profile lifecycle.
- **Portrait not built.**
- **Publisher residuals** from [W6-02](../../../work/changes/archive/2026-12/other/2026-12-07--w6-02-storyteller-builtins/PROOF.md#receipt-2026-12-07): `publishBuiltinProfile` turns every failure into `unknown` and drops the cause; the CLI's unknown resolution has no committed test; the UTF-8 decoder strips a leading BOM; publication builds content with `normalizeContent`, not `profileContentSchema`; a save that omits `creativeDefaults` clears them.
- **Evidence scope.** Native STO-Q1/Q2 cases passed at WVW-03 source scope (12/12, joined `abe70cee8`) and W6-02 G01/G02 passed; both are historical source-scope evidence, not a proof of current source. W6-02 G03 group acceptance is NOT RUN.

## Build and test

```bash
pnpm turbo run build typecheck --filter=@offscreen/storyteller
pnpm --filter @offscreen/storyteller test
```

`pnpm --filter @offscreen/storyteller test:integration` needs `DB_TEST_ADMIN_URL`: a loopback URL for the `postgres` superuser of a disposable PostgreSQL. It creates and drops its own database and roles. Never point it at a shared instance.
