# STO-D01 E2 | Consolidated candidate: profiles on ordinary PostgreSQL, writing skills as Mastra versioned skills

**Standing:** central design custody under the owner's technology-consolidation commission (2026-12-05).

- **Baseline:** `main` `5917cddfd`. The central map is [TECHNOLOGY-CONSOLIDATION](../TECHNOLOGY-CONSOLIDATION.md).
- **[E1-PROFILES-CANDIDATE](E1-PROFILES-CANDIDATE.md)** stays the source for every product journey (§1), collaboration rule (§4), mutation contract (§5), copy-first story use (§6) and counterpart requirement (§8). Those are carried unchanged.
- **Status (final convergence, owner commission 2026-12-05):** decision rows carry their standing.
  - **Selected:** owner-selected direction.
  - **Selected, qualification-dependent:** needs the named proof or amendment before technical acceptance.
  - **Binding:** already accepted.
  - **Open:** still to decide.

  Ratification candidate: [E2-RATIFICATION-CANDIDATE](../E2-BASELINE-CANDIDATE.md). **Owner-ratified 2026-12-05** at bounded scope (E2-RATIFICATION-CANDIDATE §10–§11), after independent defense. Not qualified or constructed; **SQ** rows remain conditional on their named proof.

## 1. Product responsibilities (unchanged)

**Profiles:**

- Built-in and custom profiles. Edit with exact-revision compare-and-swap. History and restore. Clone. Named sharing. Live public read. Archive.
- **Copy-first use of another user's custom profile.** Exact revisions are captured per mission. The canonical creative controls and precedence come from `docs/product/storyteller/profiles-and-settings.md`.

**Skills:** **rich writing skills** are versioned craft guidance that never grant permissions, money or tools (PC:59). They use the open Agent Skills `SKILL.md` format. **Corpus craft (owner decision 2026-12-05):**

- Built-in craft guidance should cover developing and reconciling a supporting corpus, and distinguishing fact, account and possibility.
- It should cover avoiding duplication and churn, and marking plans and unrevealed material as spoiler-sensitive.
- It must not impose a template or ontology.

See [behavior-and-quality](../../../../../../docs/product/storyteller/behavior-and-quality.md#falsifiable-principles-adopted).

## 2. Decisions

| Mechanism                            | E1                                                            | E2                                                                                                                                                                                                                                                                                                                                                                      | Evidence or reason                                                                                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Profile revision bodies              | Independent profile text over `@offscreen/text-versioning`    | **Immutable revision rows in STO tables** (`storyteller_profile_revision(id, profile_id, revision, body text, body_sha256, presentation, created_at)`). Exact-revision compare-and-swap on save.                                                                                                                                                                        | Owner direction (ordinary immutable bodies). Text Versioning has no other consumer. Profile size limits stay as E1 states; they are not lifted.                                                |
| Skill discovery, catalog and loading | Agents `skills/*` runtime (parse, bundle, source, activation) | **Mastra:** `Workspace({ skillSource })` with **`VersionedSkillSource(tree, blobStore, createdAt)`**; `createSkillTools`; `formatSkillsCatalog`                                                                                                                                                                                                                         | Upstream exports (`@mastra/core/workspace`): a native immutable version tree plus blob store. Discovery, catalog and loading observed in workspace-reuse E1.                                   |
| Skill publication and identity       | `prepareSkillBundle` plus SHA-256 digest (Agents)             | **Mastra `collectSkillForPublish(source, path)`** produces a snapshot, a tree and blobs. STO stores the tree and blobs in PostgreSQL through a small `BlobStore` implementation. **The digest is the version identity** a story or mission captures. An Offscreen strict-profile check (name pattern, size bounds, no executable expectation) runs once at publication. | Replaces the custom artifact source. Preserves accepted Wave IV clauses: digest identity, activation grants no authority, no scripts. **No sandbox is configured**, so no command tool exists. |
| Built-in profiles and skills         | Reviewed in Git; published through a manifest                 | Unchanged                                                                                                                                                                                                                                                                                                                                                               | —                                                                                                                                                                                              |
| Profile access to the writer         | Exact revision read at mission capture                        | Unchanged. The profile text becomes instruction text, and skills are a `/skills` source for the mission workspace (FND E2 §2).                                                                                                                                                                                                                                          | —                                                                                                                                                                                              |

**Package (refines E1 §7):** `packages/domain/storyteller`.

```
src/profiles/             create/save/restore/history/catalogue (revision CAS)
src/sharing.ts            unchanged policy
src/clone-profile.ts
src/profile-use.ts        exact revision capture for Stories/Story Play
src/skills/               publish (collectSkillForPublish + strict check), blob-store.ts (PostgreSQL BlobStore), skill-source.ts (VersionedSkillSource by digest)
src/builtins/
src/db/tables.ts          profile, revision, grant + skill_version (tree jsonb, digest), skill_blob (hash PK, bytes)
```

The `-web` package is unchanged.

## 3. Removed proposed machinery

- **Text Versioning for profiles.**
- **The Agents skills runtime:** 629 physical lines at `b84049e2e`, also listed in FND E2.
- **A custom read-only skills mount:** FND E2 §2 is refined. Mastra's native `skillSource` replaces it.

## 4. Remaining decisions and qualification

| ID        | Item                                                                                                                                                                                                                                                                                           |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| STO-E2-D1 | **Selected, qualification-dependent (STO-E2-Q1):** native Mastra `VersionedSkillSource` and `collectSkillForPublish`, with minimal PostgreSQL persistence (a `BlobStore` plus a version table). Inspect the exact `BlobStore` and `SkillVersionTree` contracts at the pin before construction. |
| STO-E2-D2 | **Selected:** built-in reusable craft skills plus profile-selected skills. Exact versions are captured per mission. No separate skills-management platform.                                                                                                                                    |
| STO-E2-D3 | **Selected:** reclassify the persistent Storyteller profile owner away from SQL-free. The actual `module-graph.mjs` and `eslint.config.mjs` changes belong to authorized construction.                                                                                                         |
| STO-E2-Q1 | Skill version immutability: same digest gives same tree and bytes; publication refuses non-conforming bundles; `skill`/`skill_read` read only the pinned version                                                                                                                               |
| STO-E2-Q2 | Native PostgreSQL profile invariants (E1 §9, carried)                                                                                                                                                                                                                                          |
