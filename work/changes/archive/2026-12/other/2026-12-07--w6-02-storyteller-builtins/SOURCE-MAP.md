# W6-02 | Source map

Verified on `implementation/domain-wave-v` at `26a3e2d2f` (2026-12-06). Paths are relative to `packages/domain/storyteller/` unless stated otherwise. On main at `9ec1a05f4`, Storyteller differs from that target only in `src/db/tables.ts` (+6 lines: the `(profile_id, id)` unique key that WVW-04 added).

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `src/db/tables.ts:37–58` `storytellerProfile` | `builtin_key` nullable; `storyteller_profile_builtin_key_key` unique; CHECK `(kind = 'builtin') = (builtin_key is not null)` | Unchanged; native negative proof (G02) |
| `src/db/tables.ts:60–117` `storytellerProfileRevision` | body ≤ 8192 bytes, name ≤ 120, description ≤ 512; `presentation jsonb not null default {}`; unique `(profile_id, id)` at L81 | `creative_defaults jsonb NULL` (T01); composite FK target for the release (T02) |
| `src/profiles/schemas.ts:25–59` | `profileContentSchema` (strict); `normalizeContent` sorts skill ids only | `creativeDefaults` field; empty → `null` (T01) |
| `src/profiles/schemas.ts:61–85` | `bodySha256`, `uuidV5`, `PROFILE_ROOT_NAMESPACE` | Reused by `builtinRootId` (T04) |
| `src/canonical.ts:8–35` | `canonicalJson` refuses non-integer numbers; `canonicalDigest` | Release digest (T04) |
| `src/profiles/queries.ts:23–34, 64–93, 118–162` | `lockRoot(tx, id, 'update'\|'share')`, `headRevision`, `exactRevision`, `contentOf`, `insertRevision` (revision plus skill rows in one tx) | `contentOf`/`insertRevision` carry the defaults (T01); reused by publication (T04) |
| `src/profiles/operations.ts:154–232` `createRoot` | Creates CUSTOM plus a human OWNER from a request key | Never called for built-ins |
| `src/profiles/operations.ts:349–363` `skillSetRefusal` | Refuses unknown skills and `ambiguous-skill` (duplicate names) before any revision | Closes the SCP §3.3 duplicate-mount seam already; reused (T04) |
| `src/profiles/operations.ts:372–412` | `appendRevision`, `isIdentical` (`canonicalJson` of normalized content) | Reused; identity covers the defaults through T01 |
| `src/profiles/operations.ts:522–542` `setProfileAvailability` | `canManage` gates it (custom only) | Built-ins use `setBuiltinAvailability` (T04) |
| `src/profile-use.ts:35–91` | `requireSelectableProfileInTransaction` (root `FOR SHARE`, built-in or OWNER, exact revision); `readProfileRevision` verifies the body digest | Capture gains `creativeDefaults` (T01); selection unchanged |
| `src/profiles/reads.ts:28–64, 195–291` | `RevisionView`; `listProfiles` (candidates, then roots `FOR SHARE` in id order, then the page again); no head revision id in items | `RevisionView.creativeDefaults` (T01); `listSelectableProfiles` and `defaultProfile` beside it (T05) |
| `src/skills/publish.ts:16–56, 81–154, 167–219` | `SKILL_LIMITS`, `SKILL_NAME_PATTERN`; `prepareSkill` (Mastra collect, strict checks, canonical tree digest); `publishSkill` (own tx, advisory lock `skill_version:<name>`, digest replay without integrity check) | `persistPreparedSkill` with reuse verification (T03) |
| `src/skills/blob-store.ts:31–79` | `PostgresBlobStore` with `getMany`; keeps the first copy on conflict | Read for verification (T03) |
| `src/index.ts:1–33` | No built-in, default or release export | New exports (T01, T04, T05) |
| `@mastra/core/workspace` (pinned `1.82.0`) | Exports `LocalSkillSource`, `VersionedSkillSource`, `CompositeVersionedSkillSource` | `LocalSkillSource` in the command (T06) |
| `tools/db-migrations/src/registry/storyteller.ts`; `test/schema-registry-identity.test.ts:67–83` | Seven Storyteller relations listed | Plus `storytellerBuiltinRelease` (T02) |
| `packages/foundation/db/migrations/0002_storyteller_profiles_and_skills.sql:101` | `REVOKE UPDATE, DELETE` on the immutable Storyteller relations from `game_runtime` | Same for the release relation (T07) |
| `packages/foundation/db/src/index.ts` | `createDatabase`, `readDatabaseConfig` | Command connection (T06) |
| `tools/api-integration/package.json` | A workspace tool: `type: module`, `tsc` build, `node --test dist/test` | Shape of `tools/storyteller-publish` (T06) |

**Gaps.** None blocking. The CATALOGUE standing paragraph still says the `creativeDefaults` "are not yet written", but its table now authors them. T06 copies the table; the main session should correct that standing sentence in the design owner.
