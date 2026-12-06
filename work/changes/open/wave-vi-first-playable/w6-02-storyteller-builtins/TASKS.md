# W6-02 | Task queue

- **Base:** `implementation/wave-vi-first-playable` containing main `c7ed34cd214d9c27a627269547825330f7cf24da`. T01 anchors rechecked at source `56c5a11a4`.
- **State:** T01 released under the group commission. Later tasks follow this DAG. **Selected task:** none.
- **Contract owners:** [SCP E2 §3](../../../../designs/open/starter-content/E2-CANDIDATE.md#3-built-in-profiles-and-skills-operator-publisher), [CONVERGENCE §5.1](../../../../designs/committee/first-playable/CONVERGENCE.md#51-persisted-shape) and [CHANGE](CHANGE.md).
- **Shared locks:** the migration stream belongs to T02 (registry and identity list) and T07 (generation). The new tool manifest and the lockfile belong to the custodian.
- **DAG:** T01 → T02 → T03 → T04 → T05 → T07; T06 after T01 and T04 (it calls the builtins module), before T07.
- **Paths below** are relative to `packages/domain/storyteller/` unless they start with `tools/`, `content/` or `packages/`.

| Pair | Independent? | Overlap | Dispatch |
| --- | --- | --- | --- |
| T01–T05 | no: each consumes the previous types | Storyteller `src/`, `dist/` | serial |
| T06 content files ∥ T02–T05 | yes, for `content/storyteller/**` only | none | parallel-safe in a separate worktree; the command half of T06 waits for T04 |
| T07 | consumes all | migration stream, native DB | last |

## T01 | Writer-facing settings and the revision field | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** the commission.
- **May write:** `src/settings/writer-facing.ts` (new), `src/profiles/{schemas,queries,reads}.ts`, `src/profile-use.ts`, `src/db/tables.ts` (one column and its CHECK), `src/index.ts`, `test/unit/{profiles,tables}.test.ts`.
- **Read:** CONVERGENCE §5.1 (the `WriterFacingSettingsV1` block and its bounds); `src/profiles/schemas.ts:25–59`; `src/profiles/queries.ts:118–162` (`contentOf`, `insertRevision`); `src/profiles/operations.ts:392` (`isIdentical`); `src/profiles/reads.ts:28–64` (`RevisionView`, `viewOf`); `src/db/tables.ts:60–117`.
- **Algorithm:**
  - `writerFacingSettingsSchema`: a closed `z.strictObject` with every field optional. Bounds count UTF-16 units, as `PROFILE_LIMITS` does:
    - `tone {tags ≤8 × ≤40, guidance? ≤1000}`;
    - `activityEmphasis {ordered ≤6 × ≤40, guidance? ≤500}`;
    - `dramaticRhythm {policy: quiet|balanced|eventful, guidance? ≤500}`;
    - `narrativeInitiative {policy: respond|cultivate|directed|none, guidance? ≤500}`;
    - `surpriseCharacter {guidance? ≤500}`.

    Every string is well formed and NUL-free; tags are nonblank and unique. Export the schema and `type WriterFacingSettingsV1`.
  - `profileContentSchema` gains `creativeDefaults: writerFacingSettingsSchema.nullable().default(null)`. `normalizeContent` maps an empty object to `null`, so "no direction" has one canonical form.
  - Column `creative_defaults jsonb NULL` with CHECK `creative_defaults is null or jsonb_typeof(creative_defaults) = 'object'`.
  - `contentOf` and `insertRevision` read and write it. `contentOf` parses the stored value with the schema; a stored value that fails parsing throws, like a body digest mismatch.
  - `ProfileRevisionCapture` and `RevisionView` gain `creativeDefaults: WriterFacingSettingsV1 | null`.
  - Save, restore, clone and `isIdentical` need no edit: they already go through `profileContentSchema`, `contentOf` and `canonicalJson`. The test proves it.
- **Test:** `pnpm --filter @offscreen/storyteller test`.
  - A save that changes only `creativeDefaults` changes the request digest and is not identical.
  - Clone carries identical canonical defaults.
  - `{}` and `null` normalize to the same content.
- **Negative:** each refused at parse:
  - an unknown key;
  - a NUL;
  - a lone surrogate;
  - a ninth tone tag;
  - `policy: 'loud'`.
- **Stop:** a number field is required (`canonicalJson` refuses non-integers).

## T02 | Built-in release relation | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T01.
- **May write:** `src/db/tables.ts`, `test/unit/tables.test.ts`, `tools/db-migrations/src/registry/storyteller.ts`, `tools/db-migrations/test/schema-registry-identity.test.ts`.
- **Read:** SCP §3 "Immutable release record"; `src/db/tables.ts:60–117` (revision, `storyteller_profile_revision_profile_id_id_key` at L81); `tools/db-migrations/src/registry/storyteller.ts`; identity test L67–83.
- **Algorithm:** `storytellerBuiltinRelease` = `storyteller_builtin_release`:
  - **Columns:** `profile_id uuid`, `source_sequence integer`, `manifest_digest text`, `revision_id uuid`, `operator text`, `source_ref text NULL` (commit or artifact digest, audit only), `created_at timestamptz default now()`.
  - **Keys:** PK `(profile_id, source_sequence)`. FK `profile_id` → `storyteller_profile(id)`. Composite FK `(profile_id, revision_id)` → `storyteller_profile_revision(profile_id, id)`. Both FKs restrict.
  - **CHECKs:** `source_sequence between 1 and 2147483646`; `manifest_digest` hex64; `operator` 1..256; `source_ref` null or 1..256.
  - **Index:** `(profile_id, revision_id)`.

  Add it to the registry re-export and the identity list.
- **Test:** the tables unit test asserts the names of the PK, both FKs and every CHECK.
- **Stop:** the composite FK target unique is absent (WVW-04 not on the base).

## T03 | Skill persistence and reuse verification | PLANNER-READY

- **Depth:** high: integrity.
- **Requires:** T02.
- **May write:** `src/skills/{publish,blob-store}.ts`, `test/unit/skills.test.ts`, `test/integration/storyteller.integration.ts` (new cases only).
- **Read:** `src/skills/publish.ts:45–56` (`PreparedSkill`), `:81–154` (`prepareSkill`), `:167–219` (`publishSkill`); `src/skills/blob-store.ts:31–79`; SCP §3.1 step 2.
- **Algorithm:**
  - Split `publishSkill` into `prepareSkill` (unchanged) and an exported `persistPreparedSkill(db, skill)` holding the current transaction body (per-name advisory lock, digest lookup, blobs, version).
  - When a version with the digest exists, verify before returning it:
    - the stored `tree` canonical digest equals `skill.digest`;
    - every tree entry's blob exists, `sha256(content) = hash` and its `size` matches.

    A mismatch returns `{status: 'refused', code: 'integrity-mismatch'}` and writes nothing.
  - `publishSkill` becomes `prepareSkill` followed by `persistPreparedSkill`, with its behavior unchanged.
- **Test:** unit tests of the split. Native: reuse of an intact version returns `created: false`.
- **Negative (native):** a blob row whose content is altered by the admin connection is refused on reuse and stays unrewritten.
- **Stop:** verification needs a nested transaction.

## T04 | Built-ins module | PLANNER-READY

- **Depth:** high: idempotency, lock order, unknown commit.
- **Requires:** T03.
- **May write:** `src/builtins/{manifest,digest,publish,availability,resolve}.ts` (new), `src/index.ts`, `test/unit/builtins.test.ts` (new).
- **Read:** SCP §3 "Identity", §3.1 steps 1 and 3–5; `src/profiles/schemas.ts:61–85` (`bodySha256`, `uuidV5`, `PROFILE_ROOT_NAMESPACE`); `src/canonical.ts`; `src/profiles/queries.ts:23–34` (`lockRoot`), `:64–93`, `:132–162`; `src/profiles/operations.ts:349–412` (`skillSetRefusal`, `appendRevision`, `isIdentical`).
- **Algorithm:**
  - **`manifest.ts`.** A strict manifest schema `offscreen.storyteller-builtin.v1`:
    - `key` matching `SKILL_NAME_PATTERN`, `sourceSequence`, `name`, `description`;
    - `profileFile`, `profileByteLength`, `profileBodySha256`;
    - `creativeDefaults` (T01 schema, nullable);
    - `skills: [{name, sourceVersion, treeDigest}]` (1..8, unique names).

    No other key.
  - **`digest.ts`.**
    - `builtinReleaseDigest(manifest)` = `canonicalDigest` over the SCP §3 tuple. `creativeDefaultsSha256OrNull` is `sha256(canonicalJson(defaults))` or `null`. `portraitIdentityOrNull` is `null`. Skill pairs are sorted by name.
    - `builtinRootId(key)` = `uuidV5(PROFILE_ROOT_NAMESPACE, canonicalJson(['builtin', key]))`.
  - **`publish.ts`.** `publishBuiltinProfile(db, {operator, sourceRef}, prepared)`, where `prepared = {manifest, body, skills: PreparedSkill[]}` and validation was already done by the caller (T06):
    1. Persist each skill with `persistPreparedSkill`. Any refusal returns `refused` before the profile transaction.
    2. One transaction:
       - insert the root `{id, kind: 'builtin', builtin_key}` with `ON CONFLICT DO NOTHING`;
       - `lockRoot(update)`;
       - require `kind = 'builtin'`, `builtin_key = key` and `id = builtinRootId(key)`, otherwise `refused: integrity`. This also catches the same key under another id.
    3. Release check, before head freshness:
       - same sequence, same digest: `replayed`, returning the stored revision;
       - same sequence, other digest: `refused: conflict`;
       - sequence ≤ max with no row: `refused: stale`.
    4. Higher sequence:
       - build `ProfileContent` with an empty presentation and the persisted skill ids;
       - append a revision with `insertRevision`, with `createdBy = 'builtin:' + operator`, only if `!isIdentical`;
       - otherwise point the release row at the current head.

       Insert the release row. A first release also leaves `is_archived = false`; a later one never changes archive state.
    5. A commit failure without an acknowledgement returns `unknown`. A separate `readRelease(db, key, sequence)` is the resolver the command uses.
  - **`availability.ts`.** `setBuiltinAvailability(db, operator, key, archived)` locks the root `FOR UPDATE` and sets only `is_archived`.
  - **`resolve.ts`.** `resolveBuiltinRelease(executor, {key, sourceSequence, digest})` reads the release joined to its root. It returns `{profileId, revisionId}` only when the digest equals the stored one, otherwise `undefined`. It does not check archive state (SCP §3.1 step 5).
  - Export the manifest schema, `builtinReleaseDigest`, `builtinRootId`, `publishBuiltinProfile`, `setBuiltinAvailability`, `resolveBuiltinRelease` and the result types.
- **Test:** unit tests:
  - the digest is stable under skill order;
  - the digest changes when only `creativeDefaults` changes;
  - `builtinRootId` differs from a custom root id with the same key text.
- **Stop:** publication needs a fake OWNER member, or a call to `createRoot`, `saveProfile` or `setProfileAvailability`.

## T05 | Selectable list and default profile | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T04.
- **May write:** `src/profiles/reads.ts`, `src/index.ts`, `test/unit/profiles.test.ts`.
- **Read:** `src/profiles/reads.ts:195–291` (`listProfiles`, its candidate-then-lock pattern); `src/sharing.ts:45–50` (`decideSelection`); SCP §3 "Default" and §3.1 step 5.
- **Algorithm:**
  - **`listSelectableProfiles(db, actorId, {limit, cursor})`** follows the `listProfiles` keyset and lock pattern, with this predicate applied before `limit`:

    ```sql
    is_archived = false and (kind = 'builtin' or member.role = 'OWNER')
    ```

    Each item carries `{profileId, headRevisionId, kind, builtinKey, name, description, presentation, creativeDefaults}` from the joined head row in the same query (no N+1).
  - **`defaultProfile(db)`** returns `{status: 'available', pin: {profileId, revisionId}, …}` when the `novelist` root (key constant `DEFAULT_BUILTIN_KEY`) exists, is not archived and its head reads with a matching body digest. Otherwise it returns `{status: 'unavailable'}`. It never falls back to another profile.
  - `listProfiles` is unchanged.
- **Test:** unit tests of the SQL predicate built.
- **Native (T07):**
  - an EDITOR's profile is absent from the list;
  - an archived built-in is absent;
  - `defaultProfile` after `novelist` is archived is `unavailable`, while an explicit other built-in pin stays selectable through `requireSelectableProfileInTransaction`.
- **Stop.**

## T06 | Release data and operator command | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T01 for the content; T04 for the command. The custodian has created the manifest and the lockfile entry for `@offscreen/storyteller-publish` (dependencies `@offscreen/storyteller`, `@offscreen/db`, `@mastra/core`).
- **May write:** `content/storyteller/**`, `tools/storyteller-publish/{src,test}/**`, `tools/storyteller-publish/{README.md,tsconfig.json}`.
- **Read:** CATALOGUE "Storyteller profiles", "Typed creative defaults", "Craft skills"; SCP §2 placement and §3.1 step 1; `tools/api-integration/package.json` (tool package shape); `packages/foundation/db/src/index.ts` (`createDatabase`, `readDatabaseConfig`); `@mastra/core/workspace` `LocalSkillSource`.
- **Algorithm:**
  - **Content.** Copy byte-exact from the CATALOGUE fences (LF, trailing newline):
    - `content/storyteller/profiles/<key>/PROFILE.md` and `profile.json` (the T04 manifest, with `sourceSequence: 1` and the CATALOGUE `creativeDefaults`; unset fields are omitted);
    - `content/storyteller/skills/<name>/SKILL.md`.

    Profile `skills` lists all five skills with `sourceVersion: "1"`. The command's `check` output fills `treeDigest`, `profileByteLength` and `profileBodySha256`.
  - **Command.** `storyteller-publish check <dir>` and `storyteller-publish publish <dir> --operator <id> [--source-ref <sha>]`.
    1. **Validate before any DB connection.** Read each file once, with bounded size and fatal UTF-8 decoding, refusing a NUL. Parse the manifest and require `key` to equal the directory name. Check the body bytes and SHA against the manifest. Run `prepareSkill(new LocalSkillSource(root), name)` once per skill, then require the prepared name to equal the directory and the manifest, and the digest to equal `treeDigest`. Refuse duplicate skill names. The prepared values are reused for storage; nothing is re-read.
    2. **`check`** prints `{key, sourceSequence, manifestDigest}` per profile and exits 0, with no database.
    3. **`publish`** connects with `readDatabaseConfig()` and calls `publishBuiltinProfile` per profile, in key order. An `unknown` outcome is resolved by `readRelease`. It prints `published | replayed | refused | unknown` per profile and exits non-zero if any item is not `published` or `replayed`.
- **Test:** `pnpm --filter @offscreen/storyteller-publish test`:
  - `check` over `content/storyteller` succeeds;
  - bodies ≤ 8 KiB, names ≤ 120 and descriptions ≤ 512 units;
  - five distinct skill names.
- **Negative (fixtures):** each refused before connecting:
  - a body byte changed without a manifest change;
  - a skill directory renamed;
  - a NUL in a skill body;
  - a `treeDigest` mismatch.
- **Stop:** `LocalSkillSource` cannot read a directory outside a Mastra workspace without a filesystem adapter; return with the exact error.

## T07 | Migration and native qualification | PLANNER-READY

- **Depth:** PATCH, then VERIFY.
- **Requires:** T05 and T06, and a merge of the current integration head (after every Wave V migration).
- **May write:**
  - `packages/foundation/db/migrations/**`;
  - `tools/db-migrations/test/fixtures/schema-baseline.json`;
  - `tools/db-migrations/scripts/rolling-guards.test.mjs`;
  - `packages/foundation/db/test/unit/migration-journal.test.ts`;
  - `test/integration/storyteller.integration.ts`;
  - `test/fixtures/**`.
- **Read:** the WVW-10 T07 recipe ([TASKS](../../wave-v-writer/wvw-10-text-storage/TASKS.md#t07--migration-and-native-qualification--planner-ready)); `0002_storyteller_profiles_and_skills.sql:101` (REVOKE pattern); [PROOF](PROOF.md).
- **Algorithm:**
  1. Run `drizzle-kit generate`. Append `REVOKE UPDATE, DELETE ON storyteller_builtin_release FROM game_runtime`. The new column is nullable, so no backfill is needed.
  2. Update the baseline, the journal test and the rolling guards.
  3. Add the PROOF G02 cases.
- **Test:** PROOF G01 and G02.
- **Stop:**
  - a pre-existing migration diff;
  - the rolling guard refuses the added column;
  - a G02 case fails (return to the planner; do not weaken the case).
