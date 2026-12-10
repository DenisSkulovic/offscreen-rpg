# STO-SIMP-02 Part B | Skill-storage specimen evidence

This is evidence for ChatGPT's skill-storage decision. The decision, to retain the incumbent storage, is recorded in [CHANGE.md](CHANGE.md#part-b). The specimen itself selects nothing: production skill storage, `skill_blob`, historical versions and release digests are unchanged, and no migration was written. The specimen is [`specimens/skill-bundle.mjs`](specimens/skill-bundle.mjs). It ran twice on disposable PostgreSQL 18 under WSL2 with matching results.

## Mastra sources read (installed `@mastra/core` 1.82.0)

Paths are under `node_modules/@mastra/core/dist/`.

| Symbol                          | Declaration                                                                                   | Implementation                                         | Relevant behavior                                                                                                                                                       |
| ------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `InMemoryBlobStore`             | `storage/domains/blobs/inmemory.d.ts:6` ("In-memory implementation of BlobStore for testing") | `agent-BP9OWM6D.js:49892`                              | A `Map` by hash. `put` keeps the first entry for a hash. `delete` and `dangerouslyClearAll` work. Nothing is verified                                                   |
| `VersionedSkillSource`          | `workspace/skills/versioned-skill-source.d.ts:12`                                             | `workspace-iIUnzVkl.js:5654`                           | Paths and directories come only from the tree. `readFile` calls `blobStore.get(entry.blobHash)` on every read and returns the content without checking its hash or size |
| `CompositeVersionedSkillSource` | `workspace/skills/composite-versioned-skill-source.d.ts:31`                                   | `workspace-iIUnzVkl.js:5761`                           | Mounts each entry under its `dirName`. The root lists only those names. With no `fallback`, an unknown name is not found                                                |
| `collectSkillForPublish`        | `workspace/skills/publish.d.ts:51`                                                            | `workspace-iIUnzVkl.js:6054`; `hashContent` at `:5879` | SHA-256 of the `TextEncoder` bytes. `size` is the UTF-8 byte length. One blob per distinct hash                                                                         |

## B1: the replacement tested

**Representation.** Each skill version becomes one JSONB value: `{ name, digest, tree, blobs: [{ hash, content, size, mimeType }] }`. This is the current `PreparedSkill` with `createdAt` dropped from each blob. Hydration works like this:

1. One `select … where id in (…)` fetches the bundles.
2. Before anything is exposed, each bundle is checked:
   - the stored digest, the bundle digest and `canonicalDigest(tree)` agree;
   - the blob set has no duplicates and equals the tree's distinct hashes;
   - the existing `verifySkillTreeBlobs` passes over that bundle's own blobs (hash and UTF-8 size).
3. The native `InMemoryBlobStore.putMany` stores the blobs.
4. The native `CompositeVersionedSkillSource` exposes them.

There is no custom source, store subclass or cache.

| Property                                                                                                                                                    | Result                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The tree digest survives the JSONB round-trip and equals `skill_version.digest` from the real publisher                                                     | PASS                                                                                                                                                        |
| UTF-8 multibyte text, a BOM-prefixed file and a four-segment nested path read back as exact bytes                                                           | PASS                                                                                                                                                        |
| Two versions of one skill share a resource; a second skill shares a file with them. Old and new sources each read their own `SKILL.md` and the shared bytes | PASS                                                                                                                                                        |
| Only the selected names are listed; unselected names and non-tree paths are absent or refused                                                               | PASS                                                                                                                                                        |
| Refused before any source exists: a missing blob, altered bytes, a wrong blob size, a wrong tree size (the digest changes), a duplicated blob               | PASS (5 of 5)                                                                                                                                               |
| Observation: a file containing a lone surrogate (only reachable from an in-memory source, not from files on disk)                                           | JSONB refuses the bundle (`22P02`). The incumbent `text` column accepts it, because node-postgres sends U+FFFD and Mastra hashed the same replacement bytes |

## B2: resource comparison

Both sides use identical selected skills. The incumbent is `skillSourceFor` (tree rows, then the lazy `PostgresBlobStore`). The proposal is the hydration above.

- **Inputs:**
  1. The five `content/storyteller/skills`, prepared through `LocalSkillSource`. Each skill is a single `SKILL.md`.
  2. Eight generated skills at the 256 KiB limit: `SKILL.md` of 64 KiB plus six 32 KiB resources each. The text is seeded pseudo-random ASCII words, so it compresses like prose.
- **Reads:** every file of input 1; `SKILL.md` plus one resource of each skill for input 2.

| Measure                                     | Five content skills: incumbent    | Five content skills: proposed       | Eight max skills: incumbent        | Eight max skills: proposed                                           |
| ------------------------------------------- | --------------------------------- | ----------------------------------- | ---------------------------------- | -------------------------------------------------------------------- |
| Stored size                                 | trees 885 B + blobs 8,875 B       | JSONB 11,188 B (JSON text 11,001 B) | trees 9,304 B + blobs 442,704 B    | JSONB 444,621 B (JSON text 2,149,570 B)                              |
| Bytes received to construct a source        | 1,821                             | 11,897                              | 9,966–9,968                        | 2,150,921                                                            |
| Bytes received for the reads                | 10,359                            | 0                                   | 791,246                            | 0                                                                    |
| Statements: construct + reads               | 1 + 5                             | 1 + 0                               | 1 + 16                             | 1 + 0                                                                |
| Time: construct (proposed includes hashing) | 1.3–1.6 ms, then reads 3.3–4.7 ms | 0.8–1.4 ms                          | 0.7–0.8 ms, then reads 8.8–11.6 ms | 8.0–8.1 ms                                                           |
| 16 retained sources: live heap after GC     | +0.4 MiB                          | +0.2 MiB                            | +0.2 MiB                           | +30.4 MiB (RSS 267–268 MiB)                                          |
| 64 retained sources: live heap after GC     | +0.3 MiB                          | +0.7 MiB                            | +0.8 MiB                           | +94.1 MiB, 131.3 MiB received, built in 406–416 ms (RSS 423–446 MiB) |

- **Baselines:** RSS before each series was about 204 MiB. Building 64 incumbent sources took 92–141 ms.
- **Single source:** with one retained source, the heap barely moves on the incumbent side (+0.0 MiB), while the proposal grows +1.1 MiB for the maximum-size input.
- **Memory ceiling:** the 1.5 GiB RSS ceiling was never reached. All sources were released and collected after each series.

**Limitations:**

- Loopback database: every incumbent read is a separate network round-trip, so a real network makes each incumbent read slower than measured here.
- The fixture pool has 8 connections, so "concurrent" construction ran through at most 8 at once.
- Heap is `heapUsed` after two forced collections, which is approximate. Retained heap stayed below the raw content size, 94 MiB against 128 MiB for 64 sources; this was not investigated.
- The generated content is ASCII, which V8 stores at one byte per character. Non-Latin-1 text would roughly double the heap figures.
- JSONB travels to the client as uncompressed text, while storage is TOAST-compressed.
- Single process, two runs, a WSL2 host. This is not a load or latency qualification.

## B3: native persistent alternative (`@mastra/pg`)

- **Version:** `@mastra/pg` is not an application dependency. Version 1.35.0 was published on 2026-11-03, the same release as core 1.82.0, and declares `@mastra/core >=1.80.0-0 <2.0.0-0`. 1.36.0 requires `>=1.83.0`, so 1.35.0 is the latest compatible release.
- **Inspection:** its published tarball was downloaded only to a scratch directory and read, never installed or executed. Anchors are `dist/` paths of that tarball.

| Question                                                                 | Answer from 1.35.0 source                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Can it use our pool or transaction executor?                             | **Pool: yes.** `resolvePgConfig` (`index.js:2708`) accepts `{ pool: pg.Pool }`, wrapped in its own `PoolAdapter`, as well as `{ client: DbClient }` or connection settings. **Transaction: no.** `DbClient` (`storage/client.d.ts`) is its own interface (`none`, `one`, `oneOrNone`, `many`, `query`, `tx`, `connect`, `$pool`); a Drizzle `Tx` does not implement it. `BlobsPG.putMany` loops over `put`, one autocommitted `INSERT … ON CONFLICT DO NOTHING` per blob (`index.js:5688` onward), so blobs and versions cannot join our publication transaction without an adapter we would write                                                                                     |
| Tables required                                                          | **`BlobsPG`:** `mastra_skill_blobs` (`hash` text PK, `content` text, `size` integer, `mimeType` text, `createdAt` timestamp, plus a `createdAtZ` column it adds). **`SkillsPG`** (`index.js:24256`): `mastra_skills` (text `id`, `status`, `activeVersionId`, `authorId`, `visibility`, …) and `mastra_skill_versions` (text `id`, `skillId`, `versionNumber`, `name`, non-null `description` and `instructions`, jsonb `tree`, `files`, `metadata`, …) with a unique `idx_skill_versions_skill_version (skillId, versionNumber)`. The schemas are `TABLE_SCHEMAS` in core `constants-D348NjAt.js:1267–1269`                                                                           |
| Runtime schema initialization or migration ownership?                    | **Runtime by default.** `init()` runs `PgDB.createTable`, which issues `CREATE TABLE`, then `alterTable` adds missing columns and the `…Z` timestamp columns, plus the default indexes. **Export also available:** a static `getExportDDL(schemaName)` (`index.js:5703`, `:24283`) returns the DDL, so a migration stream could own the tables. They are not in our Drizzle registry, so `check:schema` would not cover them                                                                                                                                                                                                                                                           |
| Can it keep our skill IDs, version digests, exact pins and immutability? | **IDs:** `createVersion` takes the caller's `id` and `versionNumber`, so ids can be reused, but as `text`. `storyteller_profile_revision_skill.skill_version_id` is `uuid` with a foreign key to `skill_version.id`, so that foreign key cannot target `mastra_skill_versions.id` unchanged. **Digests:** no digest column or unique digest constraint, so digest identity and digest replay stay ours. **Pins:** by version id, so preserved if ids are reused. **Immutability:** nothing at the database level; today migration 0002 revokes `UPDATE` and `DELETE` on `skill_version` and `skill_blob` from `game_runtime`, and that would have to be repeated for the Mastra tables |
| Destructive or mutable operations to constrain                           | **`BlobsPG`:** `delete(hash)` and `dangerouslyClearAll` (`index.js:5776`). **`SkillsPG`:** `update` (mutates the skill record and can create versions), `delete(id)` (`:24523`), `deleteVersion` (`:24850`), `deleteVersionsByParentId` (`:24867`) and `dangerouslyClearAll` (`:24336`). All are public methods. Today the incumbent `PostgresBlobStore` refuses `delete` and `dangerouslyClearAll`                                                                                                                                                                                                                                                                                    |
