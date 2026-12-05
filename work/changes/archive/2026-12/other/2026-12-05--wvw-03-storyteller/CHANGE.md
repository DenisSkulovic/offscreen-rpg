# WVW-03 | Storyteller profiles and Mastra versioned skills

**State: DONE at source scope 2026-12-05 (owner commission).** [Group](../../../../open/wave-v-writer/README.md). Source on `change/wvw-03-storyteller` (1fb64e4dc, a6f3f4b72, c7696e90c). Unit tests 18/0; native STO-Q1/Q2 12/12 on a disposable PostgreSQL 18.7; migration 0002 with a runtime least-privilege tail; db-migrations check:schema and check:history pass. Accepted deviations: CommonJS package; E2 `presentation jsonb`; receipt columns chosen by the implementer; clone replays by receipt before source authorization (STO E1 section 5).

**Outcome.** A new package `packages/domain/storyteller` (`@offscreen/storyteller`).

**Profiles** ([STO E1](../../../../../designs/open/storyteller/E1-PROFILES-CANDIDATE.md) §3–§6, revision bodies per [STO E2](../../../../../designs/open/storyteller/E2-CONSOLIDATED.md) §2):

- tables `storyteller_profile`, `storyteller_profile_member`, `storyteller_profile_revision` and `storyteller_profile_receipt`;
- operations create, save (exact-revision CAS), restore, history, read and list;
- `cloneProfile` (copy-first);
- set and remove member under the last-owner rule;
- archive;
- `requireSelectableProfileInTransaction(tx, selector, ProfilePin)` for Stories. A selector may select only a custom profile on which they hold the **OWNER** role (owned or co-owned), or a platform built-in. Editors, readers and public readers copy first (STO E1 "Select in a story").
- a trusted `readProfileRevision` for capture, which returns the revision's skill version ids.

**Skills:**

- tables `skill_version(id, name, version, digest UNIQUE, tree jsonb, created_at)` and `skill_blob(hash PK, content text, size, mime_type, created_at)`;
- a PostgreSQL `BlobStore` that extends Mastra's abstract class;
- `publishSkill(db, source, path)`: `collectSkillForPublish`, a strict profile check (name pattern, size bounds, no scripts), then insert the blobs and the version;
- `storyteller_profile_revision_skill(profile_revision_id, skill_version_id)`, PK of both: at most 8 per revision, written in the revision's own transaction, immutable (R1-9).
- `skillSourceFor(db, skillVersionIds)` returns Mastra `CompositeVersionedSkillSource` over exactly those versions (PD-7). A mission's skills are exactly those of its captured profile revision.
- The migration package gains `@offscreen/storyteller` in T05.

**Tooling** (STO-D3; sole owner of these files in the group):

- remove `@offscreen/storyteller` from `SQL_FREE_CLOSURE_ROOTS` (`module-graph.mjs:94`);
- lift the db ban at `eslint.config.mjs:439–474`;
- add `document-collections|stories|story-play` to the server-only specifier regex at `eslint.config.mjs:90` (`storyteller` is already listed).

**Held:**

- portraits (object storage);
- the built-in profile and skill publisher and the built-in corpus craft content;
- live public visibility. The `is_public` column is kept for the read rule, but there is no route.

**Safety.**

- Root `FOR UPDATE` on every mutation.
- Receipts are keyed by actor, action and key. The same key with a different digest is refused.
- Activation grants no authority, and no sandbox is configured.
- Profile body bounds are the E1 values (8 KiB, name 120, description 512); they are not lifted.



[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
