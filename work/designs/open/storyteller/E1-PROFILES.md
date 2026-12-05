# STO-D01 E1 | Storyteller profiles

**Standing:** author candidate, 2026-12-05, by the Wave V central owner (Claude Code), who now holds STO-D01. Baseline `main` `06e5cffe0`. It applies the central decisions C1, O1 and C5 to [PROFILE-CONTRACT](PROFILE-CONTRACT.md), which remains the detailed rationale for revision identity, compare-and-set, built-in manifests and copies. **Not frozen, defended, ratified or commissioned.** There are two slices: **built-ins** (on the first-playable critical path) and **custom profiles with sharing** (parallel).

## 1. What a profile is

A named, versioned creative persona: a name, a short description, an optional portrait, and creative Markdown, which is the substance. A story pins one exact revision. A profile owns no execution, tools, model choice, permissions or game authority. Its Markdown reaches the writer only as *labeled data*, never as host instructions. Managing profiles makes zero model calls.

## 2. Relations

```sql
CREATE TABLE storyteller_profiles (
  id uuid PRIMARY KEY,                                   -- also the TextVersioning textId
  builtin_key text UNIQUE,                               -- set iff platform-owned built-in
  copied_from_revision_id uuid,                          -- internal provenance only
  created_at timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz
);
CREATE TABLE storyteller_profile_revisions (
  revision_id uuid PRIMARY KEY,                          -- opaque; used in pins and compare-and-set
  profile_id uuid NOT NULL REFERENCES storyteller_profiles(id),
  ordinal int NOT NULL CHECK (ordinal > 0),              -- internal; floor and head checks
  name text NOT NULL, description text NOT NULL, portrait_ref text,
  text_generation int NOT NULL, text_revision_id text NOT NULL,   -- TextRevisionRef (textId = profile id)
  builtin_release int,                                   -- manifest release number, built-ins only
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, ordinal)
);
CREATE TABLE storyteller_profile_grants (                -- custom slice only (C1 / O1)
  id uuid PRIMARY KEY,
  profile_id uuid NOT NULL REFERENCES storyteller_profiles(id),
  user_id text REFERENCES "user"(id) ON DELETE RESTRICT, -- null = public
  role text NOT NULL CHECK (role IN ('owner','editor','reader')),
  floor_ordinal int NOT NULL,                            -- 0 for owners
  revoked_at timestamptz,
  CHECK (user_id IS NOT NULL OR role = 'reader'),        -- public is read-only, never edit
  CHECK (role <> 'owner' OR floor_ordinal = 0)
);
CREATE UNIQUE INDEX ON storyteller_profile_grants (profile_id, user_id) WHERE revoked_at IS NULL AND user_id IS NOT NULL;
CREATE UNIQUE INDEX ON storyteller_profile_grants (profile_id) WHERE revoked_at IS NULL AND user_id IS NULL;
CREATE TABLE storyteller_profile_operations (
  profile_id uuid NOT NULL, operation_id uuid NOT NULL,
  actor text NOT NULL,                                   -- user id, or 'builtin-custodian'
  request_sha256 bytea NOT NULL, result_revision_id uuid,
  PRIMARY KEY (profile_id, operation_id)
);
```

- **Current revision** is the highest ordinal, read under the profile root lock.
- **Built-ins** have no user owner: `builtin_key` is set and a public grant row is active. Owner grants never exist on built-ins, so no user can edit one.
- Compared with PROFILE-CONTRACT, the releases relation is gone (O1). There is one grants table with public as a row, a reader may apply and copy (C1), and several owners are allowed, with at least one active owner on custom profiles, checked under the root lock.

## 3. Built-ins slice (first playable)

```ts
publishBuiltin(db, textVersioning, { key, release, name, description, portraitRef, markdown }): Promise<{ profileId; revisionId }>
listUsableProfiles(db, actor, { cursor, limit }): Promise<Page<ProfileSummary>>   // built-ins in E1
resolveProfileForUse(db, textVersioning, actor, pin): Promise<{ name; markdown } | Refusal>
checkProfileUsable(tx, actor, pin): Promise<boolean>                                // SQL-only, in caller tx
```

- **`publishBuiltin`** is a custodial operation, run by an explicitly invoked repository script or release step. It never runs at startup, at deploy-time migration or at story creation.
  - Built-in Markdown and metadata live as reviewed files under `packages/domain/storyteller/built-ins/<key>/` (`profile.md` + `manifest.json` with `release`).
  - The same key, release and digest return the prior result. The same release with different bytes conflicts. A lower release is stale.
  - A higher release appends a revision. Existing story pins never move.
- **`resolveProfileForUse`** returns the exact pinned revision's text. For a story's adopted pin of a **built-in**, the caller's authority over that story is enough (C11, E1 scope). Custom profiles recheck current access until the AUTHZ-D01 amendment is ratified. A disabled (taken-down) profile is refused, giving `profile_unavailable` in Story Play. Text is read outside SQL.
- **`checkProfileUsable`** is the current-access check at **adoption**, called by Stories when it writes a configuration pin. It is kept available to Story Play's publication transaction as a seam. Built-ins are always usable unless the profile is disabled.
- The built-in cast (how many, their names and voices) is **owner/product content**, not decided here. E1 proof uses one or two reviewed test personas.
- **Bounds:** name ≤ 120 UTF-16 units; description ≤ 512; Markdown well-formed, nonblank, ≤ 8 KiB UTF-8 (a proof bound, sized with FND for context capacity, not a product cap). The Markdown is rendered with a sanitizing renderer in the UI.

## 4. Custom profiles with sharing (parallel slice)

| Operation | Rule |
| --- | --- |
| `createProfile(actor, {operationId, name, description, markdown})` | New root, revision 1, owner grant; atomic |
| `editProfile(actor, {operationId, profileId, expectedRevisionId, …})` | Owner or editor. Compare-and-set on the opaque revision ID; a stale edit refuses. An exact no-op returns the current revision. A metadata-only change makes a new revision with the same text reference |
| `copyProfile(actor, {operationId, sourceRevisionId, name?})` | Anyone who can read the source (C1): owner, editor, reader or public. The copy gets a new ID and revision 1, the caller as owner, and no inherited grants. The source is rechecked at commit |
| `setGrant` / `revokeGrant` / `setPublic(on/off)` | Owners only, serialized on the root. Revoke is terminal. Public-on creates a public reader row with floor = the current ordinal |
| `listProfileHistory(actor, profileId)` | Owners see all revisions; everyone else sees revisions from their floor |
| Story use | Adopting needs an active grant (including public) at a revision ≥ floor. Once adopted, that exact revision stays usable by the story (C11) |

Every mutation:
1. Prepare text outside SQL.
2. Lock the profile root, then recheck current access, the expected revision and the operation replay.
3. Write the revision, grant and receipt together.

Foreign or hidden profiles return a concealed absence. **Production activation waits for AUTHZ-D02**; until then custom profiles are owner-only.

## 5. Package

```text
packages/domain/storyteller/        @offscreen/storyteller
  built-ins/<key>/profile.md, manifest.json
  scripts/publish-built-ins.ts      custodial invocation (operator-run)
  src/index.ts, src/profiles.ts, src/built-ins.ts, src/sharing.ts, src/schemas.ts, src/db/tables.ts
  test/
```

The construction Change removes `@offscreen/storyteller` from `SQL_FREE_CLOSURE_ROOTS` in `scripts/repo-tools/module-graph.mjs`, along with the matching restriction in `eslint.config.mjs` (C5). Browser code imports only `./schemas`. Size: 10–16 files for both slices, plus built-in content.

## 6. Proof cases (NOT RUN)

**Built-ins:**
- Idempotent publish; same-release conflict and stale release.
- A new release does not move an existing pin.
- A disabled built-in is refused for new stories but still resolves for existing history attribution: the name is captured by the story.

**Custom:**
- Concurrent edits: one winner.
- Metadata ABA is refused through the revision ID.
- No-op receipt.
- Reader and public cannot edit; an editor cannot grant.
- The last owner cannot be removed.
- Revoke, then regrant gets a new floor.
- Pre-floor history is hidden.
- Public-off or revoke after a story adopted a revision: under C11's **proposed** extension (pending owner ratification of the AUTHZ-D01 amendment), the story keeps using the exact adopted revision. Until then, custom profiles follow AUTHZ-D01, and current access is required. New adoptions, later revisions and copies are refused. Platform takedown (`disabled_at`) still blocks use.
- A copy is independent of later source edits.
- A copy is refused if the source is revoked during preparation.
- Foreign IDs, revision IDs and portraits are concealed.

**Character rule (first-playable review 04):** profile Markdown contains no control characters except `\n` and `\t`; validated at publish (built-ins) and at revision creation (custom, later). This keeps the writer-context invariant in [FND §3](../foundation-integration/FIRST-CONSUMER.md#3-context-capacity-for-w1-closing-sto-f01) provable.
