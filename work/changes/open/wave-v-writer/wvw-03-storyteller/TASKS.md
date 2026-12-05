# WVW-03 | Tasks (PLANNED)

**Writes:** only `packages/domain/storyteller/**`. T04 additionally writes `eslint.config.mjs` and `scripts/repo-tools/module-graph.mjs` (plus `module-graph.test.mjs` if an assertion names Storyteller). T05 writes the migration-stream files.

## T01 | Package and tables | PLANNER-READY

- **Requires:** the custodian commit.
- **May write:** `package.json` (without dependency blocks), `tsconfig*`, `README.md`, `src/db/tables.ts`, `src/index.ts`.
- **Read:**
  - STO E1 §3 (relations, bounds);
  - STO E2 §2;
  - `.agents/rules/stack-data.md`;
  - Mastra `StorageBlobEntry` and `SkillVersionTree` (`@mastra/core/storage` types).
- **Algorithm:**
  - Define six tables.
  - Revision `UNIQUE(profile_id, revision)`, with `body_sha256` 64 hex.
  - Member role CHECK; `builtin_key` present iff kind is builtin.
- **Test:** table and column list.
- **Negative:** no current-head column (the head is the maximum revision under the root lock).
- **Stop:** a field is not in STO E1 §3 or E2 §2.

## T02 | Profile operations | PLANNER-READY

- **Requires:** T01.
- **May write:** `src/profiles/**`, `src/sharing.ts`, `src/clone-profile.ts`, `src/profile-use.ts`, `test/unit/**`.
- **Read:** STO E1 §4 (collaboration), §5 (mutation contract), §6 (`ProfilePin`, copy-first).
- **Algorithm:**
  - Save: check the receipt, then root `FOR UPDATE`, then the role (owner or editor), then the expected revision equals the head, then append the revision and the receipt.
  - Restore appends the old body as a new revision.
  - Clone: the digest binds the source pin; the operation creates a new root, the first owner and revision 1.
  - `requireSelectableProfileInTransaction`: root `FOR SHARE`; the selector is a member or the profile is a builtin; not archived; the pin exists.
- **Test:** unit tests of the bounds and the digest canonicalization.
- **Negative:** another user's unshared profile gets the identical `not-available` shape.
- **Stop:** an authorization rule is not in STO E1 §4–§6.

## T03 | Skills on PostgreSQL | PLANNER-READY

- **Requires:** T01.
- **May write:** `src/skills/{blob-store,publish,skill-source}.ts`, `test/unit/**`, `test/fixtures/skills/**`.
- **Read:**
  - STO E2 §2 and STO-E2-D1;
  - Mastra `publish.d.ts`, `composite-versioned-skill-source.d.ts` and `storage/domains/blobs/base.d.ts` at 1.82.0;
  - `packages/ai/agents/src/skills/parse.ts` for the strict-profile rules being carried.
- **Algorithm:**
  - `PostgresBlobStore extends BlobStore`. `put` and `putMany` use `ON CONFLICT DO NOTHING`. `delete` and `dangerouslyClearAll` throw, because there is no deletion path.
  - `publishSkill` runs the strict check over the collected files. The digest is the SHA-256 of the canonical tree JSON. Insert the blobs and the version.
  - `skillSourceFor(refs)` loads the versions by digest; a missing digest is an integrity failure.
- **Test:** an offline unit test with `InMemoryBlobStore`. The same input gives the same digest and tree, and a non-conforming bundle is refused.
- **Negative:** a script file or an oversize file is refused.
- **Stop:** Mastra's tree format is not deterministic for identical input.

## T04 | Tooling reclassification | PLANNER-READY

- **Requires:** none.
- **May write:** `eslint.config.mjs` (lines 90 and 439–474 only), `scripts/repo-tools/module-graph.mjs` (line 94 only), `scripts/repo-tools/module-graph.test.mjs` if needed.
- **Read:** those lines.
- **Algorithm:** the three edits in CHANGE.
- **Test:** `pnpm repo:module-graph:test`; `pnpm lint` on the touched configuration.
- **Negative:** web and workflows still cannot import storyteller (`eslint.config.mjs:30–31`, `:58` stay).
- **Stop:** another rule depends on storyteller being SQL-free.

## T05 | Migration and native suite | PLANNER-READY

- **Requires:** T01–T03, and a merge of the target head.
- **May write:** the migration-stream files, `src/db/index.ts`, `test/fixtures/postgres.ts`, `test/integration/**`.
- **Algorithm:** as in WVW-01 T06. STO-Q2 covers the E1 §9 invariants: CAS race, last-owner race, clone replay. STO-Q1 runs native against `PostgresBlobStore`.
- **Stop.**
